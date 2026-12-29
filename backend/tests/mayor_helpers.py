"""Shared set-up for the Mayor Command Centre tests. Access is granted exactly as in real use: by the CLI."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import text

from app.cli import main as cli
from app.database.session import get_engine
from tests.conftest import create_complaint, make_client, register

M = "/api/v1/mayor"
W = "/api/v1/workspace"
P = "/api/v1/profiles"
NOTE = "Approved for automated tests"
MAYOR_MOBILE = "9876510001"


def grant(mobile: str, profile: str, representative: str | None = None) -> int:
    args = ["authorize-profile", "--mobile", mobile, "--profile", profile, "--note", NOTE]
    return cli(args + (["--representative", representative] if representative else []))


def official(mobile: str, *profiles: tuple, activate: str | None = None):
    """An account authorised for the given profiles, with `activate` in use (default: the first)."""
    c = make_client()
    register(c, mobile, name="Demonstration Access")
    for p in profiles:
        assert grant(mobile, *p) == 0
    use(c, activate or profiles[0][0])
    return c


def use(c, profile_type: str) -> dict:
    found = next(p for p in c.get(P).json()["profiles"] if p["type"] == profile_type)
    r = c.post(f"{P}/switch", json={"profile_id": found["id"]})
    assert r.status_code == 200, r.text
    return r.json()


def mayor():
    return official(MAYOR_MOBILE, ("mayor",))


def citizen(mobile: str = "9876520001", ward: int = 10):
    c = make_client()
    register(c, mobile, ward=ward)
    return c


def sql(statement: str, **params) -> None:
    with get_engine().begin() as conn:
        conn.execute(text(statement), params)


def one(statement: str, **params):
    with get_engine().connect() as conn:
        return conn.execute(text(statement), params).scalar()


def age(reference: str, days: int) -> None:
    sql("UPDATE complaints SET created_at = :t WHERE reference = :r", t=datetime.now(UTC) - timedelta(days=days), r=reference)


def set_status(reference: str, *statuses: str) -> None:
    """Through the real admin API, so the history is genuine."""
    from tests.conftest import staff_client

    admin = staff_client("9876590001", "admin") if one("SELECT count(*) FROM users WHERE mobile = '9876590001'") == 0 else set_status.admin
    set_status.admin = admin
    for s in statuses:
        r = admin.post(f"/api/v1/staff/complaints/{reference}/status", json={"to_status": s, "remarks": f"Recorded as {s} in a test"})
        assert r.status_code == 200, r.text


def complaint(c, **over) -> str:
    return create_complaint(c, **over)["reference"]


def task_body(**over) -> dict:
    return {"request_type": "platform_task", "title": "Check the water line", "instructions": "Please check the water line and reply here.",
            "recipient": "corporator:w10-d", "ward": 10, **over}


def new_task(m, **over) -> dict:
    r = m.post(f"{M}/tasks", json=task_body(**over))
    assert r.status_code == 201, r.text
    return r.json()
