"""Phase 2 — Municipal Fund Transparency."""

import shutil
from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.database.session import get_engine, get_sessionmaker
from app.modules.funds import seed
from app.modules.funds.kmc_budget import read_budget_file
from app.modules.funds.models import DataSource, FundAllocation
from tests.conftest import make_client, staff_client

API = "/api/v1/funds"
TOMORROW = (date.today() + timedelta(days=1)).isoformat()
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def sql(stmt: str, **params):
    with get_engine().begin() as conn:
        return conn.execute(text(stmt), params)


def source_id(code: str) -> int:
    with get_sessionmaker()() as db:
        return db.scalar(select(DataSource.id).where(DataSource.code == code))


# ---------- schema and constraints ----------

@pytest.mark.parametrize("code,start,end", [
    ("2025-26", "2025-01-01", "2025-12-31"),  # must start on 1 April
    ("2025-26", "2025-04-01", "2026-04-30"),  # must end 31 March of the next year
    ("2025-27", "2025-04-01", "2026-03-31"),  # code must match dates
    ("25-26", "2025-04-01", "2026-03-31"),
])
def test_financial_year_constraints(code, start, end):
    with pytest.raises(IntegrityError):
        sql("INSERT INTO financial_years (code, start_date, end_date, created_at) VALUES (:c, :s, :e, now())",
            c=code, s=start, e=end)


def test_demo_and_official_records_cannot_be_mixed_in_the_database(funds_data):
    demo_src = source_id(seed.DEMO_SOURCE_CODE)
    with get_sessionmaker()() as db:
        fy_id = db.execute(text("SELECT id FROM financial_years WHERE code='2025-26'")).scalar()
        # an "official" row pointing at the demo source violates the composite FK (source_id, is_demo)
        db.add(FundAllocation(financial_year_id=fy_id, ward_number=1, category="roads", measure="budgeted",
                              amount=Decimal("1.00"), is_demo=False, source_id=demo_src, verification_status="unverified"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_demo_records_can_never_be_verified_in_the_database(funds_data):
    with pytest.raises(IntegrityError):
        sql("UPDATE fund_allocations SET verification_status='verified', last_verified_on=CURRENT_DATE "
            "WHERE id = (SELECT min(id) FROM fund_allocations WHERE is_demo)")


def test_verified_needs_a_verification_date_and_amounts_cannot_be_negative(funds_data):
    with pytest.raises(IntegrityError):
        sql("UPDATE budget_lines SET last_verified_on=NULL WHERE id = (SELECT min(id) FROM budget_lines)")
    with pytest.raises(IntegrityError):
        sql("UPDATE fund_allocations SET amount=-1 WHERE id = (SELECT min(id) FROM fund_allocations)")
    with pytest.raises(IntegrityError):
        sql("UPDATE project_transactions SET amount=0 WHERE id = (SELECT min(id) FROM project_transactions)")


def test_completed_status_history_needs_evidence_in_the_database(funds_data):
    with pytest.raises(IntegrityError):
        sql("UPDATE project_status_history SET evidence_document_id=NULL WHERE to_status='completed'")


# ---------- official import ----------

def test_official_budgets_import_with_expected_counts_and_totals(funds_data):
    assert funds_data["official"] == {"2025-26": 1030, "2026-27": 1078}
    c = make_client()
    a = c.get(f"{API}/budget/2025-26").json()
    b = c.get(f"{API}/budget/2026-27").json()
    assert a["line_count"] == 1030 and b["line_count"] == 1078
    assert Decimal(a["receipts_total"]) == Decimal("13347653452")
    assert Decimal(a["expenditure_total"]) == Decimal("13339312305")
    assert Decimal(b["receipts_total"]) == Decimal("15429814758")
    assert Decimal(b["opening_balance_total"]) == Decimal("3391697758")
    assert a["source"]["file_sha256"] == "543472fed73e7a21665142db14b5f66bf26b094f6b5e09fb4e46a4f05d768cd5"
    assert a["source"]["url"].startswith("https://web.kolhapurcorporation.gov.in/")
    assert a["source"]["is_demo"] is False


def test_import_is_idempotent(funds_data):
    with get_sessionmaker()() as db:
        assert seed.import_official_budgets(db, get_settings()) == {"2025-26": 1030, "2026-27": 1078}
        assert seed.load_demo_dataset(db, get_settings()) == funds_data["demo"]
    assert sql("SELECT count(*) FROM budget_lines").scalar() == 2108
    assert sql("SELECT count(*) FROM development_projects").scalar() == 40


def test_import_refuses_a_file_with_a_different_checksum(tmp_path):
    for spec in seed.OFFICIAL_BUDGETS:
        (tmp_path / spec.file_name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(get_settings().funds_sources_path / spec.file_name, tmp_path / spec.file_name)
    with open(tmp_path / seed.OFFICIAL_BUDGETS[0].file_name, "ab") as f:
        f.write(b"tampered")
    settings = get_settings().model_copy(update={"funds_sources_path": tmp_path})
    with get_sessionmaker()() as db, pytest.raises(ValueError, match="checksum"):
        seed.import_official_budgets(db, settings)


def test_parser_rejects_a_file_for_another_year():
    path = get_settings().funds_sources_path / "kmc" / "KMC_Budget_2025-26.xlsx"
    with pytest.raises(ValueError):
        read_budget_file(path, "2026-27")


def test_unpublished_measures_are_reported_as_unavailable(funds_data):
    body = make_client().get(f"{API}/budget/2026-27").json()
    m = {x["measure"]: x for x in body["measures"]}
    assert m["budgeted"]["available"] is True
    for k in ("approved", "released", "expenditure"):
        assert m[k]["available"] is False and m[k]["total"] is None


def test_budget_lines_search_filters_and_stays_within_one_year(funds_data):
    c = make_client()
    r = c.get(f"{API}/budget/2025-26/lines", params={"q": "रस्ता", "side": "expenditure", "limit": 100}).json()
    assert r["total"] > 0
    assert all("रस्ता" in x["head_name_mr"] and x["side"] == "expenditure" for x in r["items"])
    everything = c.get(f"{API}/budget/2025-26/lines", params={"limit": 100}).json()
    assert everything["total"] == 1030
    # search text is matched literally (no SQL wildcards)
    assert c.get(f"{API}/budget/2025-26/lines", params={"q": "%"}).json()["total"] == 0
    assert c.get(f"{API}/budget/2031-32/lines").status_code == 404
    assert c.get(f"{API}/budget/2025/lines").status_code == 422


# ---------- prabhags ----------

def test_official_ward_figures_are_absent_not_zero(funds_data):
    body = make_client().get(f"{API}/wards", params={"fy": "2025-26"}).json()
    assert len(body["wards"]) == 20
    for w in body["wards"]:
        assert w["totals"] == {"budgeted": None, "approved": None, "released": None, "expenditure": None}


def test_demo_ward_totals_match_their_categories_and_years_are_separate(funds_data):
    c = make_client()
    d = c.get(f"{API}/wards/12", params={"fy": "2025-26", "dataset": "demo"}).json()
    assert d["dataset"] == "demo" and all(s["is_demo"] for s in d["sources"])
    for m in ("budgeted", "approved", "released", "expenditure"):
        assert Decimal(d["totals"][m]) == sum(Decimal(x["totals"][m]) for x in d["categories"])
    years = {y["financial_year"]: y["totals"] for y in d["years"]}
    assert set(years) == {"2025-26", "2026-27"}
    assert years["2026-27"]["released"] is None and years["2026-27"]["expenditure"] is None
    later = c.get(f"{API}/wards/12", params={"fy": "2026-27", "dataset": "demo"}).json()
    assert later["totals"]["budgeted"] == years["2026-27"]["budgeted"] != d["totals"]["budgeted"]
    assert c.get(f"{API}/wards/21", params={"fy": "2025-26"}).status_code == 404
    assert c.get(f"{API}/wards/1", params={"fy": "2025-26", "dataset": "real"}).status_code == 422


# ---------- projects ----------

def test_project_directory_filters_and_search(funds_data):
    c = make_client()
    assert c.get(f"{API}/projects").json()["total"] == 0  # no official projects were published
    demo = c.get(f"{API}/projects", params={"dataset": "demo", "limit": 50}).json()
    assert demo["total"] == 40 and all(p["is_demo"] and p["verification_status"] == "unverified" for p in demo["items"])
    assert sum(demo["status_counts"].values()) == 40
    w5 = c.get(f"{API}/projects", params={"dataset": "demo", "ward": 5}).json()
    assert w5["total"] == 2 and {p["ward"] for p in w5["items"]} == {5}
    q = c.get(f"{API}/projects", params={"dataset": "demo", "q": "DEMO-P07"}).json()
    assert {p["code"] for p in q["items"]} == {"DEMO-P07-1", "DEMO-P07-2"}
    mr = c.get(f"{API}/projects", params={"dataset": "demo", "q": "नमुना"}).json()
    assert mr["total"] == 40
    cat = demo["items"][0]["category"]
    by_cat = c.get(f"{API}/projects", params={"dataset": "demo", "category": cat, "limit": 50}).json()
    assert by_cat["total"] >= 1 and all(p["category"] == cat for p in by_cat["items"])
    done = c.get(f"{API}/projects", params={"dataset": "demo", "status": "completed"}).json()
    assert done["status_counts"] == demo["status_counts"]  # counts ignore the status filter
    assert all(p["status"] == "completed" for p in done["items"])
    assert c.get(f"{API}/projects", params={"category": "parks"}).status_code == 422


def test_demo_project_detail_is_labelled_and_completion_has_evidence(funds_data):
    c = make_client()
    done = c.get(f"{API}/projects", params={"dataset": "demo", "status": "completed", "limit": 50}).json()["items"]
    assert done
    for item in done:
        d = c.get(f"{API}/projects/{item['code']}").json()
        assert d["is_demo"] and d["description_en"].startswith("DEMO DATA")
        assert d["completion_date"] and d["history"][-1]["to_status"] == "completed"
        evidence = d["history"][-1]["evidence_document_id"]
        doc = next(x for x in d["documents"] if x["id"] == evidence)
        assert "DEMO DATA" in doc["title_en"]
        f = c.get(doc["file_url"])
        assert f.status_code == 200 and f.headers["content-type"] == "image/png"
        assert f.headers["x-content-type-options"] == "nosniff" and "sandbox" in f.headers["content-security-policy"]
    first = c.get(f"{API}/projects/{done[0]['code']}").json()
    assert [s["code"] for s in first["sources"]] == [seed.DEMO_SOURCE_CODE]
    assert c.get(f"{API}/projects/DEMO-P99-9").status_code == 404


# ---------- administration ----------

@pytest.fixture
def admin():
    return staff_client("9876500301", "admin")


def official_source(admin, code="kmc-test-work-order") -> int:
    r = admin.post(f"{API}/admin/sources", json={
        "code": code, "title_en": "KMC work order (test)", "publisher": "Kolhapur Municipal Corporation", "is_demo": False,
        "url": "https://web.kolhapurcorporation.gov.in/example", "retrieved_on": date.today().isoformat()})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def new_project(admin, src: int, code="KMC-T-1", **extra) -> dict:
    r = admin.post(f"{API}/admin/projects", json={
        "code": code, "name_en": "Test road work", "name_mr": "चाचणी रस्ता काम", "description_en": "A test project record.",
        "description_mr": "चाचणी नोंद.", "category": "roads", "ward": 3, "location": "Test lane", "financial_year": "2025-26",
        "source_id": src, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def test_admin_endpoints_need_admin_role(funds_data):
    anon = make_client()
    assert anon.get(f"{API}/admin/audit").status_code == 401
    for role, mobile in (("citizen", "9876500311"), ("official", "9876500312")):
        c = staff_client(mobile, role)
        assert c.get(f"{API}/admin/audit").status_code == 403
        r = c.post(f"{API}/admin/years", json={"code": "2027-28"})
        assert r.status_code == 403 and r.json()["detail"]["code"] == "forbidden"
    a = staff_client("9876500313", "admin")
    assert a.post(f"{API}/admin/years", json={"code": "2027-28"}).status_code == 201
    assert a.post(f"{API}/admin/years", json={"code": "2027-28"}).status_code == 409
    assert a.post(f"{API}/admin/years", json={"code": "2027-29"}).status_code == 422


def test_admin_role_cannot_be_claimed_by_the_browser(funds_data):
    c = staff_client("9876500314", "citizen")
    r = c.post(f"{API}/admin/years", json={"code": "2027-28"}, headers={"X-Role": "admin"}, cookies={"role": "admin"})
    assert r.status_code == 403


def test_admin_is_disabled_in_production(funds_data, admin):
    from app.core.config import Settings
    from app.main import app

    prod = get_settings().model_copy(update={"environment": "production", "otp_demo_display": False})
    assert isinstance(prod, Settings) and not prod.funds_admin_enabled
    app.dependency_overrides[get_settings] = lambda: prod
    try:
        assert admin.get(f"{API}/admin/audit").status_code == 404
        assert admin.post(f"{API}/admin/years", json={"code": "2027-28"}).status_code == 404
        assert admin.get(f"{API}/years").status_code == 200  # reading stays public
    finally:
        app.dependency_overrides.clear()


def test_admin_writes_need_the_csrf_header(funds_data, admin):
    r = admin.post(f"{API}/admin/years", json={"code": "2027-28"}, headers={"X-KS-Requested": ""})
    assert r.status_code == 403


def test_source_validation(funds_data, admin):
    base = {"code": "kmc-x", "title_en": "Something", "publisher": "KMC", "is_demo": False}
    assert admin.post(f"{API}/admin/sources", json=base).status_code == 422  # official needs a URL or document
    assert admin.post(f"{API}/admin/sources", json={**base, "url": "http://insecure.example"}).status_code == 422
    assert admin.post(f"{API}/admin/sources", json={**base, "url": "https://x.example", "published_on": TOMORROW}).status_code == 422
    assert admin.post(f"{API}/admin/sources", json={**base, "url": "https://x.example", "role": "admin"}).status_code == 422


def test_allocation_validation_and_edit_resets_verification(funds_data, admin):
    src = official_source(admin)
    body = {"financial_year": "2025-26", "ward": 4, "category": "roads", "measure": "approved", "amount": "1250000.50", "source_id": src}
    for bad in ({"amount": "-1"}, {"amount": "1.005"}, {"amount": "1e20"}, {"ward": 77}, {"measure": "spent"},
                {"financial_year": "2040-41"}, {"record_date": TOMORROW}):
        assert admin.post(f"{API}/admin/allocations", json={**body, **bad}).status_code in (404, 422), bad
    r = admin.post(f"{API}/admin/allocations", json=body)
    assert r.status_code == 201 and r.json()["verification_status"] == "unverified" and r.json()["is_demo"] is False
    aid = r.json()["id"]
    assert admin.post(f"{API}/admin/allocations", json=body).status_code == 409
    v = admin.post(f"{API}/admin/verify", json={"entity": "allocation", "id": str(aid), "status": "verified"})
    assert v.status_code == 200 and v.json()["verification_status"] == "verified"
    w = make_client().get(f"{API}/wards/4", params={"fy": "2025-26"}).json()
    assert Decimal(w["totals"]["approved"]) == Decimal("1250000.50") and w["totals"]["budgeted"] is None
    u = admin.patch(f"{API}/admin/allocations/{aid}", json={"amount": "1300000"})
    assert u.status_code == 200 and u.json()["verification_status"] == "unverified"


def test_demo_records_cannot_be_verified_via_the_api(funds_data, admin):
    aid = sql("SELECT min(id) FROM fund_allocations WHERE is_demo").scalar()
    r = admin.post(f"{API}/admin/verify", json={"entity": "allocation", "id": str(aid), "status": "verified"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "demo_cannot_be_verified"
    r = admin.post(f"{API}/admin/verify", json={"entity": "project", "id": "DEMO-P01-1", "status": "verified"})
    assert r.status_code == 422


def test_transactions_validate_dataset_amount_and_date(funds_data, admin):
    src = official_source(admin)
    new_project(admin, src)
    tx = {"kind": "approved", "amount": "500000", "transaction_date": "2025-06-01", "source_id": src}
    for bad in ({"amount": "0"}, {"amount": "-5"}, {"amount": "10.123"}, {"transaction_date": TOMORROW},
                {"transaction_date": "1999-12-31"}, {"kind": "paid"}):
        assert admin.post(f"{API}/admin/projects/KMC-T-1/transactions", json={**tx, **bad}).status_code == 422, bad
    demo_src = source_id(seed.DEMO_SOURCE_CODE)
    r = admin.post(f"{API}/admin/projects/KMC-T-1/transactions", json={**tx, "source_id": demo_src})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "dataset_mismatch"
    r = admin.post(f"{API}/admin/projects/DEMO-P01-1/transactions", json=tx)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "dataset_mismatch"
    r = admin.post(f"{API}/admin/projects/KMC-T-1/transactions", json=tx)
    assert r.status_code == 201 and r.json()["totals"]["approved"] == "500000.00"


def test_remaining_amount_only_when_records_support_it(funds_data, admin):
    src = official_source(admin)
    new_project(admin, src)
    url = f"{API}/admin/projects/KMC-T-1/transactions"
    d = admin.post(url, json={"kind": "approved", "amount": "1000000", "transaction_date": "2025-06-01", "source_id": src}).json()
    assert d["remaining"] == {"approved_not_spent": None, "released_not_spent": None, "reason": "not_computable"}
    d = admin.post(url, json={"kind": "expenditure", "amount": "400000", "transaction_date": "2025-09-01", "source_id": src}).json()
    assert d["remaining"]["approved_not_spent"] == "600000.00" and d["remaining"]["released_not_spent"] is None
    # mixing a verified and an unverified figure gives no difference
    tid = d["transactions"][0]["id"]
    admin.post(f"{API}/admin/verify", json={"entity": "transaction", "id": str(tid), "status": "verified"})
    d = make_client().get(f"{API}/projects/KMC-T-1").json()
    assert d["remaining"]["approved_not_spent"] is None
    admin.post(f"{API}/admin/verify", json={"entity": "transaction", "id": str(tid), "status": "unverified"})
    # spending more than approved means the records are incomplete: no negative "remaining"
    d = admin.post(url, json={"kind": "expenditure", "amount": "700000", "transaction_date": "2025-10-01", "source_id": src}).json()
    assert d["remaining"]["approved_not_spent"] is None


def test_documents_upload_validation(funds_data, admin):
    src = official_source(admin)
    new_project(admin, src)
    url = f"{API}/admin/projects/KMC-T-1/documents"
    form = {"kind": "work_order", "title_en": "Work order", "source_id": str(src)}
    assert admin.post(url, data=form).json()["detail"]["code"] == "document_missing"
    assert admin.post(url, data={**form, "url": "http://example.org/a.pdf"}).status_code == 422
    r = admin.post(url, data=form, files={"file": ("x.pdf", b"not a pdf", "application/pdf")})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "document_type"
    r = admin.post(url, data=form, files={"file": ("big.pdf", PDF + b"0" * (get_settings().max_document_bytes + 1), "application/pdf")})
    assert r.status_code in (413, 422)
    r = admin.post(url, data={**form, "record_date": TOMORROW}, files={"file": ("w.pdf", PDF, "application/pdf")})
    assert r.status_code == 422
    r = admin.post(url, data=form, files={"file": ("../../w o.pdf", PDF, "application/pdf")})
    assert r.status_code == 201, r.text
    doc = r.json()
    f = make_client().get(doc["file_url"])
    assert f.status_code == 200 and f.content == PDF
    assert f.headers["content-disposition"].startswith("attachment") and ".." not in f.headers["content-disposition"]
    link = admin.post(url, data={**form, "url": "https://web.kolhapurcorporation.gov.in/x.pdf"}).json()
    assert link["url"].startswith("https://") and link["file_url"] is None


def test_completion_needs_evidence_and_respects_transitions(funds_data, admin):
    src = official_source(admin)
    new_project(admin, src)
    status = f"{API}/admin/projects/KMC-T-1/status"
    r = admin.post(status, json={"to_status": "completed"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "invalid_transition"
    for s in ("approved", "in_progress"):
        assert admin.post(status, json={"to_status": s}).status_code == 200
    assert admin.post(status, json={"to_status": "completed", "completion_date": "2026-01-10"}).json()["detail"]["code"] == "evidence_required"
    photo = admin.post(f"{API}/admin/projects/KMC-T-1/documents", data={"kind": "tender", "title_en": "Tender", "source_id": str(src),
                                                                         "url": "https://example.org/t"}).json()
    r = admin.post(status, json={"to_status": "completed", "evidence_document_id": photo["id"], "completion_date": "2026-01-10"})
    assert r.json()["detail"]["code"] == "evidence_invalid"
    other = make_client().get(f"{API}/projects/DEMO-P01-2").json()["documents"][0]["id"]  # another project's document
    r = admin.post(status, json={"to_status": "completed", "evidence_document_id": other, "completion_date": "2026-01-10"})
    assert r.json()["detail"]["code"] == "evidence_invalid"
    ev = admin.post(f"{API}/admin/projects/KMC-T-1/documents", data={"kind": "completion_evidence", "title_en": "Completion certificate",
                                                                      "source_id": str(src), "url": "https://example.org/c"}).json()
    r = admin.post(status, json={"to_status": "completed", "evidence_document_id": ev["id"]})
    assert r.json()["detail"]["code"] == "completion_date_required"
    r = admin.post(status, json={"to_status": "completed", "evidence_document_id": ev["id"], "completion_date": TOMORROW})
    assert r.status_code == 422
    r = admin.post(status, json={"to_status": "completed", "evidence_document_id": ev["id"], "completion_date": "2026-01-10"})
    assert r.status_code == 200 and r.json()["status"] == "completed" and r.json()["completion_date"] == "2026-01-10"
    assert admin.post(status, json={"to_status": "in_progress"}).status_code == 409  # completed is final


def test_every_admin_change_is_audited(funds_data, admin):
    src = official_source(admin)
    new_project(admin, src)
    admin.patch(f"{API}/admin/projects/KMC-T-1", json={"progress_percent": 40, "progress_reported_on": "2026-01-01"})
    admin.post(f"{API}/admin/projects/KMC-T-1/status", json={"to_status": "approved"})
    admin.post(f"{API}/admin/verify", json={"entity": "project", "id": "KMC-T-1", "status": "verified"})
    log = admin.get(f"{API}/admin/audit").json()
    actions = [(x["entity"], x["action"]) for x in log]
    for expected in [("data_source", "create"), ("project", "create"), ("project", "update"), ("project", "status"), ("project", "verify")]:
        assert expected in actions
    upd = next(x for x in log if x["action"] == "update")
    assert upd["changes"]["before"]["progress_percent"] is None and upd["changes"]["after"]["progress_percent"] == 40
    assert admin.patch(f"{API}/admin/projects/KMC-T-1", json={"status": "completed"}).status_code == 422  # not editable directly
    assert admin.patch(f"{API}/admin/projects/KMC-T-1", json={"progress_percent": 140}).status_code == 422
