from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import api_error
from app.core.permissions import Role
from app.core.security import hash_otp, hash_token, new_otp_code, new_session_token, otp_matches
from app.modules.users.models import AuthSession, OtpChallenge, User
from app.modules.users.schemas import OtpRequest
from app.modules.wards.models import Ward


def now() -> datetime:
    return datetime.now(UTC)


def get_user_by_mobile(db: Session, mobile: str) -> User | None:
    return db.scalar(select(User).where(User.mobile == mobile))


def ensure_ward(db: Session, number: int | None) -> None:
    if number is not None and db.get(Ward, number) is None:
        raise api_error(422, "ward_unknown", f"Prabhag {number} does not exist.")


def request_otp(db: Session, settings: Settings, req: OtpRequest) -> tuple[OtpChallenge, str]:
    user = get_user_by_mobile(db, req.mobile)
    if req.purpose == "login" and (user is None or not user.is_active):
        raise api_error(404, "account_not_found", "No account is registered with this mobile number.")
    if req.purpose == "register":
        if user is not None:
            raise api_error(409, "account_exists", "This mobile number is already registered. Please log in.")
        if not req.name or req.home_ward is None:
            raise api_error(422, "registration_incomplete", "Name and prabhag are required to register.")
        ensure_ward(db, req.home_ward)

    t = now()
    last = db.scalar(select(func.max(OtpChallenge.created_at)).where(OtpChallenge.mobile == req.mobile))
    if last is not None and (t - last).total_seconds() < settings.otp_resend_cooldown_seconds:
        wait = int(settings.otp_resend_cooldown_seconds - (t - last).total_seconds()) + 1
        raise api_error(429, "otp_cooldown", "Please wait before requesting another code.", retry_after=wait)
    recent = db.scalar(
        select(func.count()).select_from(OtpChallenge).where(OtpChallenge.mobile == req.mobile, OtpChallenge.created_at > t - timedelta(hours=1))
    )
    if recent >= settings.otp_max_per_hour:
        raise api_error(429, "otp_rate_limited", "Too many codes requested. Try again later.", retry_after=3600)

    code = new_otp_code()
    ch = OtpChallenge(
        mobile=req.mobile, purpose=req.purpose, code_hash="", created_at=t, expires_at=t + timedelta(seconds=settings.otp_ttl_seconds),
        pending_name=req.name if req.purpose == "register" else None,
        pending_ward_number=req.home_ward if req.purpose == "register" else None,
    )
    db.add(ch)
    db.flush()  # assigns the id used to salt the hash
    ch.code_hash = hash_otp(str(ch.id), code)
    db.commit()
    return ch, code


def verify_otp(db: Session, settings: Settings, challenge_id, code: str) -> User:
    ch = db.get(OtpChallenge, challenge_id, with_for_update=True)
    t = now()
    if ch is None or ch.consumed_at is not None or ch.expires_at <= t:
        raise api_error(400, "otp_expired", "This code has expired. Request a new one.")
    if ch.attempts >= settings.otp_max_attempts:
        raise api_error(400, "otp_locked", "Too many wrong attempts. Request a new code.")
    if not otp_matches(str(ch.id), code, ch.code_hash):
        ch.attempts += 1
        db.commit()
        left = settings.otp_max_attempts - ch.attempts
        if left <= 0:
            raise api_error(400, "otp_locked", "Too many wrong attempts. Request a new code.")
        raise api_error(400, "otp_invalid", "The code is incorrect.", attempts_left=left)

    ch.consumed_at = t
    user = get_user_by_mobile(db, ch.mobile)
    if ch.purpose == "register":
        if user is not None:
            raise api_error(409, "account_exists", "This mobile number is already registered. Please log in.")
        user = User(mobile=ch.mobile, name=ch.pending_name or "", home_ward_number=ch.pending_ward_number, role=Role.CITIZEN)
        db.add(user)
    elif user is None or not user.is_active:
        raise api_error(404, "account_not_found", "No account is registered with this mobile number.")
    db.commit()
    return user


def create_session(db: Session, settings: Settings, user: User, user_agent: str | None) -> str:
    token = new_session_token()
    db.add(
        AuthSession(
            user_id=user.id, token_hash=hash_token(token), expires_at=now() + timedelta(hours=settings.session_ttl_hours),
            user_agent=(user_agent or "")[:200] or None,
        )
    )
    db.commit()
    return token


def user_for_token(db: Session, token: str) -> tuple[User, AuthSession] | None:
    s = db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    t = now()
    if s is None or s.revoked_at is not None or s.expires_at <= t:
        return None
    user = db.get(User, s.user_id)
    if user is None or not user.is_active:
        return None
    if s.last_seen_at is None or (t - s.last_seen_at) > timedelta(minutes=5):
        s.last_seen_at = t
        db.commit()
    return user, s


def revoke_session(db: Session, token: str) -> None:
    s = db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    if s is not None and s.revoked_at is None:
        s.revoked_at = now()
        db.commit()
