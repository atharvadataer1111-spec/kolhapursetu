"""Official profiles: who may act in which capacity, and which one a session is using now.

Security model
  - The login account proves who is signed in. It carries no official power by itself, whatever its role.
  - `profile_authorizations` says which official profile(s) that account may use. Rows are written only
    from the command line on the server, one profile at a time, each with a written note.
  - Switching picks one of the account's OWN valid authorisations by id. The browser never sends a
    designation, and an id that belongs to another account is refused like one that does not exist.
  - The choice is stored on the server-side session. Every request re-reads the authorisation, so a
    revocation, a change of office-holder or a deactivated account takes effect immediately.
"""

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings, get_settings
from app.core.errors import api_error
from app.database.session import get_db
from app.modules.mayor.models import OFFICE_OF_PROFILE, MayorAuditLog, ProfileAuthorization, ProfileType, SessionProfile
from app.modules.users.models import AuthSession, User
from app.modules.users.service import user_for_token
from app.modules.wards.models import Office, Representative


@dataclass
class Actor:
    """The authenticated account together with the official profile this session is using."""

    user: User
    session: AuthSession
    auth: ProfileAuthorization

    @property
    def type(self) -> str:
        return self.auth.profile_type


def is_valid(auth: ProfileAuthorization | None, settings: Settings) -> bool:
    """Checked on every request, not only when switching."""
    if auth is None or auth.revoked_at is not None:
        return False
    if auth.is_demo and settings.environment == "production":
        return False  # demonstration access never works on a production system
    if auth.profile_type == ProfileType.DEPARTMENT:
        return auth.department is not None and auth.department.is_active
    rep = auth.representative
    if rep is None or not rep.is_current:
        return False
    if auth.profile_type == ProfileType.NAGARSEVAK:
        return rep.kind == "corporator"
    return auth.office is not None and auth.office.holder_id == auth.representative_id


def _load(q):
    return q.options(joinedload(ProfileAuthorization.representative), joinedload(ProfileAuthorization.office),
                     joinedload(ProfileAuthorization.department))


def sort_code(a: ProfileAuthorization) -> str:
    return a.department.code if a.department is not None else a.representative.code


def valid_authorizations(db: Session, settings: Settings, user: User) -> list[ProfileAuthorization]:
    rows = db.scalars(_load(select(ProfileAuthorization)).where(ProfileAuthorization.user_id == user.id, ProfileAuthorization.revoked_at.is_(None))).all()
    order = {t.value: i for i, t in enumerate(ProfileType)}
    return sorted((a for a in rows if is_valid(a, settings)), key=lambda a: (order[a.profile_type], sort_code(a)))


def _own(db: Session, settings: Settings, user: User, authorization_id: int | None) -> ProfileAuthorization | None:
    if authorization_id is None:
        return None
    a = db.scalar(_load(select(ProfileAuthorization)).where(ProfileAuthorization.id == authorization_id, ProfileAuthorization.user_id == user.id))
    return a if is_valid(a, settings) else None


# ---------- dependencies ----------

def get_session(request: Request, db: Annotated[Session, Depends(get_db)], settings: Annotated[Settings, Depends(get_settings)]) -> tuple[User, AuthSession]:
    token = request.cookies.get(settings.cookie_name)
    found = user_for_token(db, token) if token else None
    if found is None:
        raise api_error(401, "not_authenticated", "Please log in.")
    return found


CurrentSession = Annotated[tuple[User, AuthSession], Depends(get_session)]


def get_actor(current: CurrentSession, db: Annotated[Session, Depends(get_db)], settings: Annotated[Settings, Depends(get_settings)]) -> Actor:
    user, sess = current
    state = db.get(SessionProfile, sess.id)
    auth = _own(db, settings, user, state.authorization_id if state else None)
    if auth is None:
        raise api_error(403, "profile_required", "This area needs an authorised official profile.")
    return Actor(user=user, session=sess, auth=auth)


def get_mayor(actor: Annotated[Actor, Depends(get_actor)]) -> Actor:
    if actor.type != ProfileType.MAYOR:
        raise api_error(403, "mayor_only", "Only the authorised Mayor profile can use the Mayor Command Centre.")
    return actor


def get_recipient(actor: Annotated[Actor, Depends(get_actor)]) -> Actor:
    if actor.type == ProfileType.MAYOR:
        raise api_error(403, "recipient_only", "This workspace is for the officials who receive the Mayor's requests.")
    return actor


def get_deputy(actor: Annotated[Actor, Depends(get_actor)]) -> Actor:
    if actor.type != ProfileType.DEPUTY_MAYOR:
        raise api_error(403, "deputy_only", "Only the authorised Deputy Mayor profile can use the Deputy Mayor workspace.")
    return actor


def get_commissioner(actor: Annotated[Actor, Depends(get_actor)]) -> Actor:
    if actor.type != ProfileType.COMMISSIONER:
        raise api_error(403, "commissioner_only", "Only the authorised Commissioner profile can use the Commissioner workspace.")
    return actor


MayorActor = Annotated[Actor, Depends(get_mayor)]
RecipientActor = Annotated[Actor, Depends(get_recipient)]
DeputyActor = Annotated[Actor, Depends(get_deputy)]
CommissionerActor = Annotated[Actor, Depends(get_commissioner)]


# ---------- audit ----------

def audit(db: Session, actor: Actor, action: str, entity: str, ref, *, before: dict | None = None, after: dict | None = None) -> None:
    """Added to the caller's transaction: an action and its audit row are saved together or not at all."""
    db.add(MayorAuditLog(actor_id=actor.user.id, authorization_id=actor.auth.id, profile_type=actor.type, action=action, entity=entity,
                         entity_ref=str(ref), before=before, after=after))


# ---------- reading and switching ----------

def desk_name(department_name: str, lang: str, is_demo: bool) -> str:
    """'Demonstration Department Desk – Water Supply': the department's name without its routing note, never a person."""
    short = re.sub(r"\s*\([^)]*\)\s*$", "", department_name).strip()
    if lang == "mr":
        return f"{'प्रात्यक्षिक ' if is_demo else ''}विभाग डेस्क – {short}"
    return f"{'Demonstration ' if is_demo else ''}Department Desk – {short}"


def _cli_audit(db: Session, a: ProfileAuthorization, action: str, note: str) -> None:
    """Grants and revocations come only from the command line; the row names the account concerned and says so."""
    db.add(MayorAuditLog(actor_id=a.user_id, authorization_id=a.id, profile_type=a.profile_type, action=action, entity="profile",
                         entity_ref=str(a.id), after={"via": "command line", "note": note, "is_demo": a.is_demo,
                                                      "department_id": a.department_id, "representative_id": a.representative_id}))


def profile_out(a: ProfileAuthorization) -> dict:
    if a.profile_type == ProfileType.DEPARTMENT:
        # A desk of the department: no person, so no photograph and no personal name.
        d = a.department
        return {"id": a.id, "type": a.profile_type, "code": d.code, "name_en": desk_name(d.name_en, "en", a.is_demo),
                "name_mr": desk_name(d.name_mr, "mr", a.is_demo), "ward": None, "seat": None,
                "is_demo": a.is_demo, "department": {"code": d.code, "is_verified": d.is_verified}}
    rep, office = a.representative, a.office
    return {
        "id": a.id, "type": a.profile_type,
        # Code understood by the shared representatives data (photograph, designation).
        "code": office.code if office else rep.code,
        "name_en": (office.holder_display_en if office else None) or rep.name_en,
        "name_mr": (office.holder_display_mr if office else None) or rep.name_mr,
        "ward": rep.ward_number, "seat": rep.seat, "is_demo": a.is_demo,
    }


def state_out(db: Session, settings: Settings, user: User, sess: AuthSession) -> dict:
    state = db.get(SessionProfile, sess.id)
    active = _own(db, settings, user, state.authorization_id if state else None)
    previous = _own(db, settings, user, state.previous_authorization_id if state else None)
    if previous is not None and active is not None and previous.id == active.id:
        previous = None
    return {
        "account_name": user.name,
        "profiles": [profile_out(a) for a in valid_authorizations(db, settings, user)],
        "active": profile_out(active) if active else None,
        "previous": profile_out(previous) if previous else None,
    }


def switch(db: Session, settings: Settings, user: User, sess: AuthSession, authorization_id: int | None) -> dict:
    """authorization_id None = leave the official profile and use the ordinary citizen account."""
    target = None
    if authorization_id is not None:
        target = _own(db, settings, user, authorization_id)
        if target is None:
            raise api_error(403, "profile_not_authorised", "This account is not authorised for that profile.")
    state = db.get(SessionProfile, sess.id, with_for_update=True)
    current_id = state.authorization_id if state else None
    if target is not None and current_id == target.id:
        return state_out(db, settings, user, sess)
    if state is None:
        state = SessionProfile(session_id=sess.id)
        db.add(state)
    if current_id is not None:
        state.previous_authorization_id = current_id
    state.authorization_id = target.id if target else None
    state.switched_at = datetime.now(UTC)
    db.add(MayorAuditLog(actor_id=user.id, authorization_id=target.id if target else current_id, profile_type=target.profile_type if target else None,
                         action="profile_switched" if target else "profile_left", entity="profile", entity_ref=str(target.id if target else current_id),
                         before={"authorization_id": current_id}, after={"authorization_id": target.id if target else None}))
    db.commit()
    return state_out(db, settings, user, sess)


# ---------- command line only ----------

def grant(db: Session, user: User, profile: ProfileType, representative_code: str | None, note: str, official_reference: str | None = None,
          department_code: str | None = None) -> ProfileAuthorization:
    """Raises ValueError with a readable reason. Uses the existing office / representative / department records only."""
    from app.modules.jan_awaaz.models import CivicDepartment

    if len(note.strip()) < 10:
        raise ValueError("A note of at least 10 characters is required (who approved this access, and why).")
    if (profile == ProfileType.DEPARTMENT) != bool(department_code):
        raise ValueError("--department is required for the department profile, and only for it.")
    if profile == ProfileType.DEPARTMENT:
        if representative_code:
            raise ValueError("A department desk names no person: leave out --representative.")
        dept = db.scalar(select(CivicDepartment).where(CivicDepartment.code == department_code, CivicDepartment.is_active.is_(True)))
        if dept is None:
            raise ValueError("--department must be the code of an active department, e.g. water_supply.")
        exists = db.scalar(select(ProfileAuthorization).where(
            ProfileAuthorization.user_id == user.id, ProfileAuthorization.profile_type == profile.value,
            ProfileAuthorization.department_id == dept.id, ProfileAuthorization.revoked_at.is_(None)))
        if exists is not None:
            return exists
        a = ProfileAuthorization(user_id=user.id, profile_type=profile.value, office_code=None, representative_id=None, department_id=dept.id,
                                 is_demo=official_reference is None, official_reference=official_reference, note=note.strip())
        db.add(a)
        db.flush()
        _cli_audit(db, a, "profile_authorised", note.strip())
        db.commit()
        return a
    if profile == ProfileType.NAGARSEVAK:
        rep = db.scalar(select(Representative).where(Representative.code == (representative_code or "")))
        if rep is None or rep.kind != "corporator" or not rep.is_current:
            raise ValueError("--representative must be the code of a current corporator, e.g. w10-d.")
        office = None
    else:
        if representative_code:
            raise ValueError("--representative is only for the nagarsevak profile; an office profile uses the recorded office-holder.")
        office = db.get(Office, OFFICE_OF_PROFILE[profile])
        if office is None or office.holder is None or not office.holder.is_current:
            raise ValueError("This office has no current holder on record.")
        rep = office.holder
    exists = db.scalar(select(ProfileAuthorization).where(
        ProfileAuthorization.user_id == user.id, ProfileAuthorization.profile_type == profile.value,
        ProfileAuthorization.representative_id == rep.id, ProfileAuthorization.revoked_at.is_(None)))
    if exists is not None:
        return exists
    a = ProfileAuthorization(user_id=user.id, profile_type=profile.value, office_code=office.code if office else None, representative_id=rep.id,
                             is_demo=official_reference is None, official_reference=official_reference, note=note.strip())
    db.add(a)
    db.flush()
    _cli_audit(db, a, "profile_authorised", note.strip())
    db.commit()
    return a


def revoke(db: Session, authorization_id: int, note: str) -> None:
    a = db.get(ProfileAuthorization, authorization_id)
    if a is None or a.revoked_at is not None:
        raise ValueError("No active authorisation with this id.")
    if len(note.strip()) < 10:
        raise ValueError("A note of at least 10 characters is required.")
    a.revoked_at = datetime.now(UTC)
    a.revoke_note = note.strip()
    _cli_audit(db, a, "profile_revoked", note.strip())
    db.commit()
