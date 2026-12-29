"""Roles and authorisation rules.

The role always comes from the users table via the authenticated session; a role or user id
sent by the client is never trusted. Roles are assigned by an administrator (CLI only).
"""

from enum import StrEnum
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.modules.complaints.models import Complaint
    from app.modules.users.models import User


class Role(StrEnum):
    CITIZEN = "citizen"
    # Future municipal accounts. Preliminary scope: complaints in their assigned prabhag
    # (users.home_ward_number). Will be replaced by explicit assignments with official integration.
    OFFICIAL = "official"
    ADMIN = "admin"


ROLES = tuple(r.value for r in Role)
STAFF_ROLES = frozenset({Role.OFFICIAL, Role.ADMIN})


def is_staff(user: "User") -> bool:
    return user.role in STAFF_ROLES


def can_view_complaint(user: "User", complaint: "Complaint") -> bool:
    if complaint.citizen_id == user.id:
        return True
    return can_manage_complaint(user, complaint)


def can_manage_complaint(user: "User", complaint: "Complaint") -> bool:
    """May change status / see complaints of others. Citizens never can."""
    if user.role == Role.ADMIN:
        return True
    if user.role == Role.OFFICIAL:
        return user.home_ward_number is not None and complaint.ward_number == user.home_ward_number
    return False
