from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy import select, update

from app.core.config import Settings
from app.database.session import get_sessionmaker
from app.modules.users.models import AuthSession, OtpChallenge, User

from .conftest import make_client, register


def test_register_then_me_and_cookie_flags(client):
    r = client.post("/api/v1/auth/otp", json={"mobile": "9876500001", "purpose": "register", "name": "Asha  Patil", "home_ward": 10})
    assert r.status_code == 201
    body = r.json()
    assert len(body["demo_code"]) == 6 and body["demo_code"].isdigit()
    v = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": body["demo_code"]})
    assert v.status_code == 200
    cookie = v.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api" in cookie
    me = client.get("/api/v1/auth/me").json()
    assert me["name"] == "Asha Patil" and me["home_ward"] == 10 and me["role"] == "citizen"


def test_code_is_random_and_only_hash_is_stored(client):
    r1 = client.post("/api/v1/auth/otp", json={"mobile": "9876500002", "purpose": "register", "name": "A B", "home_ward": 1}).json()
    r2 = make_client().post("/api/v1/auth/otp", json={"mobile": "9876500003", "purpose": "register", "name": "C D", "home_ward": 1}).json()
    with get_sessionmaker()() as db:
        rows = db.scalars(select(OtpChallenge)).all()
        assert all(len(c.code_hash) == 64 for c in rows)
        assert r1["demo_code"] not in {c.code_hash for c in rows}
    assert r1["challenge_id"] != r2["challenge_id"]


def test_fixed_code_123456_is_not_accepted(client):
    body = client.post("/api/v1/auth/otp", json={"mobile": "9876500004", "purpose": "register", "name": "E F", "home_ward": 2}).json()
    if body["demo_code"] == "123456":
        pytest.skip("random code happened to be 123456")
    r = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": "123456"})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "otp_invalid"


def test_login_unknown_number_and_register_existing(client):
    r = client.post("/api/v1/auth/otp", json={"mobile": "9876500005", "purpose": "login"})
    assert r.status_code == 404 and r.json()["detail"]["code"] == "account_not_found"
    register(client, "9876500006")
    r = make_client().post("/api/v1/auth/otp", json={"mobile": "9876500006", "purpose": "register", "name": "X Y", "home_ward": 3})
    assert r.status_code == 409


def test_validation_of_mobile_and_registration_fields(client):
    assert client.post("/api/v1/auth/otp", json={"mobile": "12345", "purpose": "login"}).status_code == 422
    assert client.post("/api/v1/auth/otp", json={"mobile": "9876500007", "purpose": "register"}).status_code == 422
    r = client.post("/api/v1/auth/otp", json={"mobile": "9876500007", "purpose": "register", "name": "Ok Name", "home_ward": 77})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "ward_unknown"


def test_client_cannot_choose_role(client):
    r = client.post("/api/v1/auth/otp", json={"mobile": "9876500008", "purpose": "register", "name": "Evil", "home_ward": 1, "role": "admin"})
    assert r.status_code == 422  # extra fields forbidden
    register(client, "9876500008")
    assert client.patch("/api/v1/users/me", json={"role": "admin"}).status_code == 422
    assert client.get("/api/v1/auth/me").json()["role"] == "citizen"


def test_wrong_code_attempts_then_lock(client):
    body = client.post("/api/v1/auth/otp", json={"mobile": "9876500009", "purpose": "register", "name": "G H", "home_ward": 4}).json()
    wrong = "000000" if body["demo_code"] != "000000" else "111111"
    for left in (4, 3, 2, 1):
        r = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": wrong})
        assert r.json()["detail"] == {"code": "otp_invalid", "message": "The code is incorrect.", "attempts_left": left}
    r = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": wrong})
    assert r.json()["detail"]["code"] == "otp_locked"
    # Even the right code no longer works.
    r = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": body["demo_code"]})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "otp_locked"


def test_expired_and_reused_codes(client):
    body = client.post("/api/v1/auth/otp", json={"mobile": "9876500010", "purpose": "register", "name": "I J", "home_ward": 5}).json()
    with get_sessionmaker()() as db:
        db.execute(update(OtpChallenge).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    r = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": body["demo_code"]})
    assert r.json()["detail"]["code"] == "otp_expired"

    c = make_client()
    register(c, "9876500011")
    with get_sessionmaker()() as db:
        ch = db.scalars(select(OtpChallenge).where(OtpChallenge.mobile == "9876500011")).one()
        assert ch.consumed_at is not None


def test_resend_cooldown_and_hourly_limit(client):
    register(client, "9876500012")
    c = make_client()
    assert c.post("/api/v1/auth/otp", json={"mobile": "9876500012", "purpose": "login"}).status_code == 429  # within 30 s of the last code
    with get_sessionmaker()() as db:  # pretend the earlier codes are older than the cooldown
        db.execute(update(OtpChallenge).values(created_at=datetime.now(UTC) - timedelta(minutes=10)))
        for _ in range(4):
            db.add(OtpChallenge(mobile="9876500012", purpose="login", code_hash="x" * 64, created_at=datetime.now(UTC) - timedelta(minutes=5),
                                expires_at=datetime.now(UTC)))
        db.commit()
    r = c.post("/api/v1/auth/otp", json={"mobile": "9876500012", "purpose": "login"})
    assert r.status_code == 429 and r.json()["detail"]["code"] == "otp_rate_limited"


def test_logout_revokes_session(client):
    register(client, "9876500013")
    token = client.cookies.get("ks_session")
    assert client.post("/api/v1/auth/logout").status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401
    # The old token is dead even if replayed.
    replay = make_client()
    replay.cookies.set("ks_session", token, path="/api")
    assert replay.get("/api/v1/auth/me").status_code == 401
    with get_sessionmaker()() as db:
        assert db.scalars(select(AuthSession)).one().revoked_at is not None


def test_forged_or_expired_session_rejected(client):
    c = make_client()
    c.cookies.set("ks_session", "forged-token", path="/api")
    assert c.get("/api/v1/auth/me").status_code == 401
    register(client, "9876500014")
    with get_sessionmaker()() as db:
        db.execute(update(AuthSession).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    assert client.get("/api/v1/auth/me").status_code == 401


def test_session_token_not_stored_in_plain_text(client):
    register(client, "9876500015")
    token = client.cookies.get("ks_session")
    with get_sessionmaker()() as db:
        s = db.scalars(select(AuthSession)).one()
        assert s.token_hash != token and len(s.token_hash) == 64


def test_csrf_header_required_for_state_changes():
    from fastapi.testclient import TestClient

    from app.main import app

    bare = TestClient(app)
    r = bare.post("/api/v1/auth/otp", json={"mobile": "9876500016", "purpose": "login"})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "csrf"
    assert bare.get("/api/v1/wards").status_code == 200  # reads are fine


def test_demo_code_hidden_when_display_off(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "otp_demo_display", False)
    r = client.post("/api/v1/auth/otp", json={"mobile": "9876500017", "purpose": "register", "name": "K L", "home_ward": 6})
    assert r.status_code == 201 and r.json()["demo_code"] is None


def test_demo_display_refused_in_production():
    with pytest.raises(ValidationError):
        Settings(environment="production", otp_demo_display=True, database_url="postgresql+psycopg://x@127.0.0.1/x")


def test_update_profile(client):
    register(client, "9876500018")
    r = client.patch("/api/v1/users/me", json={"name": "New  Name", "home_ward": 20})
    assert r.status_code == 200 and r.json()["name"] == "New Name" and r.json()["home_ward"] == 20
    with get_sessionmaker()() as db:
        assert db.scalars(select(User)).one().home_ward_number == 20
