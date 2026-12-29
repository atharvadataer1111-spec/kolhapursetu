from alembic import command
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import func, inspect, select

from app.core.config import get_settings
from app.database.session import get_engine, get_sessionmaker
from app.modules.wards.models import Office, Representative, Ward
from app.modules.wards.service import sync_reference_data

from .conftest import alembic_config

EXPECTED_TABLES = {
    "users", "user_sessions", "otp_challenges", "wards", "representatives", "offices",
    "complaints", "complaint_attachments", "complaint_status_history",
}


def test_database_is_at_head():
    cfg = alembic_config()
    head = ScriptDirectory.from_config(cfg).get_current_head()
    with get_engine().connect() as conn:
        assert MigrationContext.configure(conn).get_current_revision() == head


def test_schema_tables_foreign_keys_and_indexes():
    insp = inspect(get_engine())
    assert EXPECTED_TABLES <= set(insp.get_table_names())
    fks = {(fk["constrained_columns"][0], fk["referred_table"]) for fk in insp.get_foreign_keys("complaints")}
    assert {("citizen_id", "users"), ("ward_number", "wards"), ("recipient_representative_id", "representatives"), ("recipient_office_code", "offices")} <= fks
    idx = {i["name"] for i in insp.get_indexes("complaints")}
    assert {"ix_complaints_citizen_created", "ix_complaints_ward_status", "ix_complaints_status"} <= idx
    uniques = {tuple(u["column_names"]) for u in insp.get_unique_constraints("complaints")}
    assert ("reference",) in uniques
    hist_fks = {fk["referred_table"] for fk in insp.get_foreign_keys("complaint_status_history")}
    assert hist_fks == {"complaints", "users"}


def test_migration_downgrade_upgrade_round_trip():
    cfg = alembic_config()
    command.downgrade(cfg, "base")
    assert not (EXPECTED_TABLES & set(inspect(get_engine()).get_table_names()))
    command.upgrade(cfg, "head")
    with get_sessionmaker()() as db:
        sync_reference_data(db, get_settings().reference_data_path)
    assert EXPECTED_TABLES <= set(inspect(get_engine()).get_table_names())


def test_reference_data_counts_and_no_duplicates():
    with get_sessionmaker()() as db:
        before = db.scalar(select(func.count()).select_from(Representative))
        sync_reference_data(db, get_settings().reference_data_path)  # idempotent
        after = db.scalar(select(func.count()).select_from(Representative))
        assert before == after == 82  # 81 corporators + the Commissioner (Mayor/Deputy are offices, not extra people)
        assert db.scalar(select(func.count()).select_from(Ward)) == 20
        assert db.scalar(select(func.count()).where(Representative.kind == "corporator")) == 81
        assert db.scalar(select(func.count()).select_from(Office)) == 3
        assert db.scalar(select(func.count()).where(Representative.ward_number == 20)) == 5


def test_offices_point_to_existing_people():
    with get_sessionmaker()() as db:
        offices = {o.code: o for o in db.scalars(select(Office))}
        assert offices["mayor"].holder.code == "w18-c"
        assert offices["deputyMayor"].holder.code == "w10-d"
        assert offices["commissioner"].holder.kind == "official"
        assert offices["commissioner"].holder_display_en == "Dr. Rajendra Bharud (IAS)"
        assert offices["commissioner"].title_en.startswith("Municipal Commissioner")


def test_reference_api_is_public(client):
    assert len(client.get("/api/v1/wards").json()) == 20
    reps = client.get("/api/v1/representatives", params={"ward": 10}).json()
    assert [r["code"] for r in reps] == ["w10-a", "w10-b", "w10-c", "w10-d"]
    assert {o["code"] for o in client.get("/api/v1/offices").json()} == {"mayor", "deputyMayor", "commissioner"}
