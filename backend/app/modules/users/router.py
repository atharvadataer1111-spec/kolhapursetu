from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.database.session import get_db
from app.modules.users import service
from app.modules.users.dependencies import CurrentUser
from app.modules.users.schemas import OtpRequest, OtpRequestOut, OtpVerify, UserOut, UserUpdate

router = APIRouter(tags=["auth & users"])
DB = Annotated[Session, Depends(get_db)]
Cfg = Annotated[Settings, Depends(get_settings)]


def _set_session_cookie(response: Response, settings: Settings, token: str) -> None:
    response.set_cookie(
        settings.cookie_name, token, max_age=settings.session_ttl_hours * 3600, httponly=True,
        secure=settings.cookie_secure, samesite="strict", path="/api",
    )


@router.post("/auth/otp", response_model=OtpRequestOut, status_code=status.HTTP_201_CREATED)
def request_code(body: OtpRequest, db: DB, settings: Cfg):
    """Start login or registration. No SMS gateway exists: see KS_OTP_DEMO_DISPLAY."""
    ch, code = service.request_otp(db, settings, body)
    return OtpRequestOut(
        challenge_id=ch.id, expires_in=settings.otp_ttl_seconds, resend_in=settings.otp_resend_cooldown_seconds,
        demo_code=code if settings.otp_demo_display else None,
    )


@router.post("/auth/verify", response_model=UserOut)
def verify_code(body: OtpVerify, request: Request, response: Response, db: DB, settings: Cfg):
    user = service.verify_otp(db, settings, body.challenge_id, body.code)
    token = service.create_session(db, settings, user, request.headers.get("user-agent"))
    _set_session_cookie(response, settings, token)
    return user


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: DB, settings: Cfg):
    token = request.cookies.get(settings.cookie_name)
    if token:
        service.revoke_session(db, token)
    response.delete_cookie(settings.cookie_name, path="/api", httponly=True, secure=settings.cookie_secure, samesite="strict")


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@router.patch("/users/me", response_model=UserOut)
def update_me(body: UserUpdate, user: CurrentUser, db: DB):
    if body.name is not None:
        user.name = " ".join(body.name.split())
    if "home_ward" in body.model_fields_set:
        service.ensure_ward(db, body.home_ward)
        user.home_ward_number = body.home_ward
    db.add(user)
    db.commit()
    return user
