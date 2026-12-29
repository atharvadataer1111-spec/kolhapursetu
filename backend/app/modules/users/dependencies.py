from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import api_error
from app.core.permissions import STAFF_ROLES, Role
from app.database.session import get_db
from app.modules.users.models import User
from app.modules.users.service import user_for_token


def get_optional_user(request: Request, db: Annotated[Session, Depends(get_db)], settings: Annotated[Settings, Depends(get_settings)]) -> User | None:
    token = request.cookies.get(settings.cookie_name)
    if not token:
        return None
    found = user_for_token(db, token)
    return found[0] if found else None


def get_current_user(user: Annotated[User | None, Depends(get_optional_user)]) -> User:
    if user is None:
        raise api_error(401, "not_authenticated", "Please log in.")
    return user


def get_staff_user(user: Annotated[User, Depends(get_current_user)]) -> User:
    if user.role not in STAFF_ROLES:
        raise api_error(403, "forbidden", "This action is not permitted for your account.")
    return user


def get_admin_user(user: Annotated[User, Depends(get_current_user)]) -> User:
    """Role read from the database for this session; never from the request."""
    if user.role != Role.ADMIN:
        raise api_error(403, "forbidden", "This action is not permitted for your account.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
StaffUser = Annotated[User, Depends(get_staff_user)]
AdminUser = Annotated[User, Depends(get_admin_user)]
