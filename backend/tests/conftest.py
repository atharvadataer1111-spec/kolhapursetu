"""Test setup: separate *_test database, migrations applied from scratch, temporary attachment storage."""

import os
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.core.config import BACKEND_DIR, Settings, get_settings

_base = Settings()  # reads backend/.env
if not _base.test_database_url or not _base.test_database_url.rsplit("/", 1)[-1].endswith("_test"):
    raise RuntimeError("KS_TEST_DATABASE_URL must point to a database whose name ends in _test (it is wiped by the tests).")
_storage = tempfile.mkdtemp(prefix="ks-test-storage-")
os.environ.update(
    KS_ENVIRONMENT="test",
    KS_DATABASE_URL=_base.test_database_url,
    KS_OTP_DEMO_DISPLAY="true",
    KS_STORAGE_DIR=_storage,
    KS_MAX_UPLOAD_BYTES=str(1024 * 1024),
)
get_settings.cache_clear()

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.database.session import get_engine, get_sessionmaker  # noqa: E402
from app.modules.wards.service import sync_reference_data  # noqa: E402

CSRF = {"X-KS-Requested": "1"}


def alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", get_settings().database_url)
    return cfg


@pytest.fixture(scope="session", autouse=True)
def database() -> Iterator[None]:
    cfg = alembic_config()
    command.downgrade(cfg, "base")  # start from an empty schema every run
    command.upgrade(cfg, "head")
    with get_sessionmaker()() as db:
        sync_reference_data(db, get_settings().reference_data_path)
    with get_engine().connect() as conn:  # the migration's seed rows, restored after every test
        for table in CIVIC_SEEDED:
            _civic_seed[table] = [dict(r._mapping) for r in conn.execute(text(f"SELECT * FROM {table} ORDER BY id"))]
    yield
    get_engine().dispose()


@pytest.fixture(autouse=True)
def clean_tables() -> Iterator[None]:
    yield
    with get_engine().begin() as conn:
        conn.execute(text(
            "TRUNCATE " + MAYOR_TABLES + ", idea_supports, idea_status_history, idea_attachments, ideas, "
            "complaint_status_history, complaint_attachments, complaints, user_sessions, otp_challenges, users, "
            + FUNDS_TABLES + ", " + CIVIC_TABLES + ", " + ", ".join(CIVIC_SEEDED) + " RESTART IDENTITY CASCADE"
        ))
        for table, rows in _civic_seed.items():
            for row in rows:
                cols = ", ".join(row)
                conn.execute(text(f"INSERT INTO {table} ({cols}) VALUES ({', '.join(':' + c for c in row)})")
                             .bindparams(*[_bind(c, v) for c, v in row.items()]))
            conn.execute(text(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), (SELECT coalesce(max(id), 1) FROM {table}))"))


def _bind(name: str, value):
    from sqlalchemy import bindparam
    from sqlalchemy.dialects.postgresql import JSONB

    return bindparam(name, value, type_=JSONB) if isinstance(value, (list, dict)) else bindparam(name, value)


FUNDS_TABLES = ("funds_audit_log, project_status_history, project_transactions, project_documents, development_projects, "
                "fund_allocations, budget_lines, financial_years, data_sources")
CIVIC_TABLES = ("civic_notifications, civic_official_responses, civic_dispatch_records, civic_representations, "
                "civic_escalation_recipients, civic_escalations, civic_threshold_events, civic_support_events, civic_issue_supports, "
                "civic_issue_history, civic_issue_attachments, civic_issues, civic_admin_audit")
MAYOR_TABLES = ("deputy_submissions, mayor_notifications, mayor_announcements, mayor_idea_problem_links, mayor_idea_marks, mayor_task_files, mayor_task_responses, "
                "mayor_task_events, mayor_platform_tasks, mayor_problem_group_members, mayor_problem_groups, mayor_complaint_marks, "
                "mayor_action_audit_logs, session_profiles, profile_authorizations")
CIVIC_SEEDED = ("civic_threshold_configs", "civic_departments")
_civic_seed: dict[str, list[dict]] = {}


@pytest.fixture
def funds_data() -> dict:
    """Official KMC budget lines + the labelled demo dataset, loaded fresh for one test."""
    from app.modules.funds import seed

    with get_sessionmaker()() as db:
        official = seed.import_official_budgets(db, get_settings())
        demo = seed.load_demo_dataset(db, get_settings())
    return {"official": official, "demo": demo}


@pytest.fixture
def storage_dir() -> Path:
    return get_settings().attachments_path


def make_client() -> TestClient:
    from app.main import app

    return TestClient(app, headers=CSRF)


@pytest.fixture
def client() -> TestClient:
    return make_client()


def register(client: TestClient, mobile: str, name: str = "Test Citizen", ward: int = 10) -> dict:
    r = client.post("/api/v1/auth/otp", json={"mobile": mobile, "purpose": "register", "name": name, "home_ward": ward})
    assert r.status_code == 201, r.text
    body = r.json()
    v = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": body["demo_code"]})
    assert v.status_code == 200, v.text
    return v.json()


def login(client: TestClient, mobile: str) -> dict:
    r = client.post("/api/v1/auth/otp", json={"mobile": mobile, "purpose": "login"})
    assert r.status_code == 201, r.text
    body = r.json()
    v = client.post("/api/v1/auth/verify", json={"challenge_id": body["challenge_id"], "code": body["demo_code"]})
    assert v.status_code == 200, v.text
    return v.json()


def staff_client(mobile: str, role: str, ward: int | None = None) -> TestClient:
    from app.cli import main as cli

    args = ["create-user", "--mobile", mobile, "--name", f"Demo {role}", "--role", role]
    if ward is not None:
        args += ["--ward", str(ward)]
    assert cli(args) == 0
    c = make_client()
    login(c, mobile)
    return c


VALID = {
    "title": "Pothole near the bus stop",
    "description": "A deep pothole has formed near the bus stop and two-wheelers are slipping.",
    "category": "roads",
    "ward": "10",
    "location": "Rajarampuri 5th lane bus stop",
    "recipient": "w10-d",
}


def create_complaint(client: TestClient, files=None, **overrides) -> dict:
    data = {**VALID, **overrides}
    r = client.post("/api/v1/complaints", data=data, files=files or [])
    assert r.status_code == 201, r.text
    return r.json()
