"""Jan Awaaz: issues, unique support, the one-time threshold escalation, recipients, representations,
verification, evidence-based dispatch, privacy and permissions."""

import io
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import pytest
from PIL import Image
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.database.session import get_engine, get_sessionmaker
from app.modules.jan_awaaz.models import (
    CivicDepartment,
    CivicEscalation,
    CivicEscalationRecipient,
    CivicIssue,
    CivicIssueSupport,
    CivicNotification,
    CivicThresholdConfig,
    CivicThresholdEvent,
)
from app.modules.wards.models import Office, Representative
from tests.conftest import make_client, register, staff_client

API = "/api/v1/jan-awaaz"
ADMIN = "/api/v1/admin/jan-awaaz"
ISSUE = {
    "title": "Broken drainage cover outside the school",
    "description": "The drainage cover outside the primary school gate is broken and children walk past the open drain every day.",
    "category": "drainage_sewage",
    "scope": "prabhag",
    "ward": "10",
    "location": "Rajarampuri 3rd lane school gate",
    "community_impact": "Hundreds of school children and parents pass this open drain twice a day.",
    "requested_action": "Replace the broken cover and inspect the drain line along the lane.",
}
CHECKLIST = {"location_checked": True, "prabhag_checked": True, "duplicates_checked": True, "content_checked": True,
             "support_integrity_checked": True}


def jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (64, 48), (245, 130, 32))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"
    gps = exif.get_ifd(0x8825)
    gps[1] = "N"
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif)
    return out.getvalue()


def citizen(mobile: str, ward: int = 10, name: str = "Test Citizen"):
    c = make_client()
    register(c, mobile, name=name, ward=ward)
    return c


def raise_issue(client, files=None, **overrides) -> dict:
    r = client.post(f"{API}/issues", data={**ISSUE, **overrides}, files=files or [])
    assert r.status_code == 201, r.text
    return r.json()


def set_threshold(n: int, scope: str = "prabhag", ward: int | None = 10, category: str | None = None) -> None:
    ward = ward if scope == "prabhag" else None
    with get_sessionmaker()() as db:
        if category is None and ward is None:  # change the seeded platform default itself
            cfg = db.scalar(select(CivicThresholdConfig).where(CivicThresholdConfig.scope == scope, CivicThresholdConfig.category.is_(None),
                                                               CivicThresholdConfig.ward_number.is_(None)))
            cfg.required_supporters = n
        else:
            db.add(CivicThresholdConfig(category=category, scope=scope, ward_number=ward, required_supporters=n,
                                        effective_from=date.today() - timedelta(days=1), reason="test threshold"))
        db.commit()


def supporters(n: int, start: int = 0, ward: int = 10):
    return [citizen(f"98766{start + i:05d}", ward=ward) for i in range(n)]


def issue_row(ref: str) -> CivicIssue:
    with get_sessionmaker()() as db:
        return db.scalar(select(CivicIssue).where(CivicIssue.reference == ref))


def escalated(threshold: int = 2, **overrides):
    """An issue that has just reached a small threshold: (author, ref, supporter clients)."""
    set_threshold(threshold, ward=int(overrides.get("ward", 10)) if overrides.get("scope", "prabhag") == "prabhag" else None,
                  scope=overrides.get("scope", "prabhag"))
    author = citizen("9876600001")
    ref = raise_issue(author, **overrides)["reference"]
    fans = supporters(threshold, start=100)
    for f in fans:
        assert f.post(f"{API}/issues/{ref}/support").status_code == 200
    return author, ref, fans


# ---------- raising issues ----------

def test_raise_issue_with_photo_strips_metadata_and_snapshots_default_threshold():
    c = citizen("9876600010")
    issue = raise_issue(c, files=[("photos", ("drain.jpg", jpeg_with_gps(), "image/jpeg"))])
    assert issue["reference"].startswith("KSJ-")
    assert issue["support_status"] == "submitted" and issue["support_count"] == 0
    assert issue["threshold_required"] == 100  # the seeded platform default for a prabhag issue
    assert issue["verification_status"] == "not_reviewed" and issue["priority"] == "normal" and issue["escalation"] is None
    assert issue["is_mine"] and not issue["can_support"]  # the author cannot support their own issue
    photo = make_client().get(issue["attachments"][0]["url"])
    assert photo.status_code == 200 and photo.headers["content-type"] == "image/jpeg"
    assert "sandbox" in photo.headers["content-security-policy"]
    assert not Image.open(io.BytesIO(photo.content)).getexif()
    assert [h["event"] for h in issue["history"]] == ["created"]


def test_citywide_issue_uses_citywide_threshold_and_has_no_ward():
    c = citizen("9876600011")
    issue = raise_issue(c, scope="citywide", ward="7")
    assert issue["scope"] == "citywide" and issue["ward"] is None and issue["threshold_required"] == 500


def test_threshold_preview_and_most_specific_configuration():
    assert make_client().get(f"{API}/threshold", params={"category": "water_supply", "ward": 3}).json()["required_supporters"] == 100
    set_threshold(40, ward=None, category="water_supply")
    set_threshold(25, ward=3, category="water_supply")
    set_threshold(60, ward=3)
    q = lambda **p: make_client().get(f"{API}/threshold", params=p).json()["required_supporters"]  # noqa: E731
    assert q(category="water_supply", ward=3) == 25  # category + prabhag
    assert q(category="water_supply", ward=4) == 40  # category
    assert q(category="streetlights", ward=3) == 60  # prabhag
    assert q(category="streetlights", ward=4) == 100  # default
    assert q(category="water_supply", scope="citywide") == 500


@pytest.mark.parametrize("field,value", [
    ("title", "short"), ("title", "............................"), ("description", "too short"),
    ("category", "not_a_category"), ("ward", ""), ("ward", "120"), ("community_impact", "x"), ("requested_action", ""),
    ("location", ""),
])
def test_validation(field, value):
    c = citizen("9876600012")
    r = c.post(f"{API}/issues", data={**ISSUE, field: value})
    assert r.status_code == 422, (field, value, r.text)


def test_unknown_ward_server_fields_ignored_and_photo_checks():
    c = citizen("9876600013")
    assert c.post(f"{API}/issues", data={**ISSUE, "ward": "95"}).json()["detail"]["code"] == "ward_unknown"
    issue = raise_issue(c, support_count="999", verification_status="verified", threshold_required="1", author_id="x", priority="high")
    assert issue["support_count"] == 0 and issue["verification_status"] == "not_reviewed" and issue["threshold_required"] == 100
    assert issue["priority"] == "normal"
    r = c.post(f"{API}/issues", data={**ISSUE, "title": "Another title for the photo test"},
               files=[("photos", ("a.jpg", b"<script>alert(1)</script>", "image/jpeg"))])
    assert r.status_code == 422
    r = c.post(f"{API}/issues", data={**ISSUE, "title": "Yet another title for photos"},
               files=[("photos", (f"{i}.jpg", jpeg_with_gps(), "image/jpeg")) for i in range(4)])
    assert r.json()["detail"]["code"] == "too_many_attachments"


def test_raising_needs_citizen_account_rate_limit_and_duplicate_title():
    assert make_client().post(f"{API}/issues", data=ISSUE).status_code == 401
    assert staff_client("9876600020", "admin").post(f"{API}/issues", data=ISSUE).json()["detail"]["code"] == "citizens_only"
    c = citizen("9876600021")
    raise_issue(c)
    assert c.post(f"{API}/issues", data={**ISSUE, "title": "broken drainage cover, outside the school!"}).json()["detail"]["code"] == "duplicate_submission"
    raise_issue(c, title="Second distinct community issue")
    raise_issue(c, title="Third distinct community issue")
    r = c.post(f"{API}/issues", data={**ISSUE, "title": "Fourth distinct community issue"})
    assert r.status_code == 429 and r.json()["detail"]["code"] == "issue_rate_limited"


def test_csrf_header_required_for_support():
    c = citizen("9876600022")
    ref = raise_issue(c)["reference"]
    other = citizen("9876600023")
    assert other.post(f"{API}/issues/{ref}/support", headers={"X-KS-Requested": ""}).status_code == 403


# ---------- support ----------

def test_support_withdraw_idempotent_and_server_counted():
    author = citizen("9876600030")
    ref = raise_issue(author)["reference"]
    url = f"{API}/issues/{ref}/support"
    assert make_client().post(url).status_code == 401
    assert author.post(url).json()["detail"]["code"] == "own_issue"
    assert staff_client("9876600031", "official").post(url).json()["detail"]["code"] == "citizens_only"
    fan = citizen("9876600032")
    r = fan.post(url, json={"support_count": 500})
    assert r.json()["supported"] and r.json()["support_count"] == 1 and r.json()["support_status"] == "gaining_support"
    assert fan.post(url).json()["support_count"] == 1  # repeating changes nothing
    assert fan.delete(url).json() == {**r.json(), "supported": False, "support_count": 0, "support_status": "submitted"}
    assert fan.delete(url).json()["support_count"] == 0
    detail = fan.get(f"{API}/issues/{ref}").json()
    assert "support_started" in [h["event"] for h in detail["history"]]


def test_duplicate_support_impossible_at_database_level():
    author = citizen("9876600033")
    ref = raise_issue(author)["reference"]
    fan = citizen("9876600034")
    fan.post(f"{API}/issues/{ref}/support")
    with get_sessionmaker()() as db:
        issue = db.scalar(select(CivicIssue).where(CivicIssue.reference == ref))
        uid = db.scalar(select(CivicIssueSupport.user_id).where(CivicIssueSupport.issue_id == issue.id))
        db.add(CivicIssueSupport(issue_id=issue.id, user_id=uid))
        with pytest.raises(IntegrityError):
            db.commit()


def test_support_rate_limit(monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "jan_awaaz_support_actions_per_hour", 3)
    author = citizen("9876600035")
    ref = raise_issue(author)["reference"]
    fan = citizen("9876600036")
    url = f"{API}/issues/{ref}/support"
    assert fan.post(url).status_code == 200
    assert fan.delete(url).status_code == 200
    assert fan.post(url).status_code == 200
    assert fan.delete(url).status_code == 200  # withdrawal is never blocked
    r = fan.post(url)
    assert r.status_code == 429 and r.json()["detail"]["code"] == "support_rate_limited"


def test_concurrent_supports_count_exactly():
    author = citizen("9876600040")
    ref = raise_issue(author)["reference"]
    fans = supporters(8, start=200)
    barrier = threading.Barrier(16)

    def hit(c):
        barrier.wait()
        return c.post(f"{API}/issues/{ref}/support").status_code

    with ThreadPoolExecutor(16) as pool:
        codes = list(pool.map(hit, fans + fans))
    assert codes == [200] * 16
    with get_sessionmaker()() as db:
        issue = db.scalar(select(CivicIssue).where(CivicIssue.reference == ref))
        rows = db.scalar(select(func.count()).select_from(CivicIssueSupport).where(CivicIssueSupport.issue_id == issue.id))
        assert rows == 8 and issue.support_count == 8


# ---------- threshold and escalation ----------

def test_threshold_one_below_exact_and_exceeded():
    set_threshold(3)
    author = citizen("9876600050")
    ref = raise_issue(author)["reference"]
    fans = supporters(4, start=300)
    for f in fans[:2]:
        f.post(f"{API}/issues/{ref}/support")
    one_below = make_client().get(f"{API}/issues/{ref}").json()
    assert one_below["support_status"] == "gaining_support" and one_below["remaining"] == 1 and one_below["escalation"] is None
    assert one_below["priority"] == "normal"
    exact = fans[2].post(f"{API}/issues/{ref}/support").json()
    assert exact["threshold_reached"] and exact["support_status"] == "threshold_reached" and exact["support_count"] == 3
    d = make_client().get(f"{API}/issues/{ref}").json()
    assert d["priority"] == "high" and d["support_at_threshold"] == 3 and d["verification_status"] == "awaiting_review"
    assert d["stage"] == "awaiting_verification"
    esc = d["escalation"]
    assert esc["dispatch_status"] == "pending_verification" and esc["representation_kind"] == "draft" and esc["representation_version"] == 1
    events = [h["event"] for h in d["history"]]
    assert events.count("threshold_reached") == 1 and events.count("escalation_created") == 1
    fans[3].post(f"{API}/issues/{ref}/support")  # exceeding the threshold creates nothing new
    with get_sessionmaker()() as db:
        issue = db.scalar(select(CivicIssue).where(CivicIssue.reference == ref))
        assert issue.support_count == 4 and issue.support_at_threshold == 3
        assert db.scalar(select(func.count()).select_from(CivicEscalation).where(CivicEscalation.issue_id == issue.id)) == 1
        assert db.scalar(select(func.count()).select_from(CivicThresholdEvent).where(CivicThresholdEvent.issue_id == issue.id)) == 1
        kinds = db.execute(select(CivicNotification.user_id, CivicNotification.kind).where(CivicNotification.issue_id == issue.id,
                                                                                           CivicNotification.kind == "threshold_reached")).all()
        assert len(kinds) == 4  # the author + the three supporters at the moment of escalation, once each


def test_simultaneous_final_supports_create_one_escalation():
    set_threshold(6)
    author = citizen("9876600051")
    ref = raise_issue(author)["reference"]
    fans = supporters(10, start=400)
    for f in fans[:4]:
        f.post(f"{API}/issues/{ref}/support")
    barrier = threading.Barrier(6)

    def hit(c):
        barrier.wait()
        return c.post(f"{API}/issues/{ref}/support").status_code

    with ThreadPoolExecutor(6) as pool:
        assert list(pool.map(hit, fans[4:])) == [200] * 6
    with get_sessionmaker()() as db:
        issue = db.scalar(select(CivicIssue).where(CivicIssue.reference == ref))
        assert issue.support_count == 10 and issue.support_at_threshold == 6
        assert db.scalar(select(func.count()).select_from(CivicEscalation).where(CivicEscalation.issue_id == issue.id)) == 1
        assert db.scalar(select(func.count()).select_from(CivicThresholdEvent).where(CivicThresholdEvent.issue_id == issue.id)) == 1


def test_withdrawal_after_escalation_keeps_the_record():
    _, ref, fans = escalated(2)
    r = fans[0].delete(f"{API}/issues/{ref}/support").json()
    assert r["support_count"] == 1 and r["threshold_reached"]
    d = make_client().get(f"{API}/issues/{ref}").json()
    assert d["support_status"] == "threshold_reached" and d["priority"] == "high" and d["support_at_threshold"] == 2
    assert d["escalation"] is not None
    admin = staff_client("9876600060", "admin")
    row = next(i for i in admin.get(f"{ADMIN}/issues").json()["items"] if i["reference"] == ref)
    assert row["below_threshold_now"] is True
    fans[0].post(f"{API}/issues/{ref}/support")  # supporting again does not escalate a second time
    with get_sessionmaker()() as db:
        assert db.scalar(select(func.count()).select_from(CivicThresholdEvent)) == 1


def test_milestone_notifications_for_the_author():
    set_threshold(4)
    author = citizen("9876600061")
    ref = raise_issue(author)["reference"]
    for f in supporters(3, start=500):
        f.post(f"{API}/issues/{ref}/support")
    notes = author.get(f"{API}/my-activity").json()["notifications"]
    assert sorted(n["key"] for n in notes if n["kind"] == "support_milestone") == ["25", "50", "75"]


def test_append_only_tables_refuse_update_and_delete():
    _, ref, _ = escalated(1)
    for stmt in ("UPDATE civic_issue_history SET reason = 'x'", "DELETE FROM civic_threshold_events",
                 "UPDATE civic_escalation_recipients SET name_en = 'Someone else'", "DELETE FROM civic_representations",
                 "DELETE FROM civic_support_events"):
        with pytest.raises(DBAPIError, match="append-only"), get_engine().begin() as conn:
            conn.execute(text(stmt))


# ---------- recipients ----------

def test_prabhag_recipients_include_every_current_corporator_and_offices():
    _, ref, _ = escalated(1)
    esc = make_client().get(f"{API}/issues/{ref}").json()["escalation"]
    with get_sessionmaker()() as db:
        ward10 = db.scalars(select(Representative.code).where(Representative.kind == "corporator", Representative.ward_number == 10,
                                                               Representative.is_current.is_(True))).all()
        offices = {o.code: o.holder.code for o in db.scalars(select(Office))}
    corp = [r for r in esc["recipients"] if "prabhag_corporator" in r["reasons"]]
    assert sorted(r["identifier"] if r["recipient_type"] == "corporator" else offices[r["identifier"]] for r in corp) == sorted(ward10)
    assert len(corp) == len(ward10) >= 3
    assert {"mayor", "deputyMayor", "commissioner"} <= {r["identifier"] for r in esc["recipients"] if r["recipient_type"] == "office"}
    # The Deputy Mayor is a corporator of prabhag 10: listed once, with both reasons.
    dm = [r for r in esc["recipients"] if r["identifier"] == "deputyMayor"]
    assert len(dm) == 1 and set(dm[0]["reasons"]) == {"deputy_mayor", "prabhag_corporator"}
    assert offices["deputyMayor"] not in [r["identifier"] for r in esc["recipients"]]
    dept = [r for r in esc["recipients"] if r["recipient_type"] == "department"]
    assert [d["identifier"] for d in dept] == ["drainage_sewerage"] and dept[0]["is_verified"] is False
    assert all(r["is_verified"] for r in esc["recipients"] if r["recipient_type"] != "department")


def test_citywide_recipients_have_no_corporators_and_a_note():
    _, ref, _ = escalated(1, scope="citywide", category="other", title="Citywide footpath accessibility for wheelchairs")
    esc = make_client().get(f"{API}/issues/{ref}").json()["escalation"]
    assert [r["recipient_type"] for r in esc["recipients"]] == ["office", "office", "office"]
    codes = [n["code"] for n in esc["recipient_notes"]]
    assert "citywide_no_prabhag_corporators" in codes and "no_department_for_category" in codes


def test_recipient_snapshot_is_stable_and_inactive_department_excluded():
    with get_sessionmaker()() as db:
        db.scalar(select(CivicDepartment).where(CivicDepartment.code == "drainage_sewerage")).is_active = False
        db.commit()
    _, ref, _ = escalated(1)
    esc = make_client().get(f"{API}/issues/{ref}").json()["escalation"]
    assert not [r for r in esc["recipients"] if r["recipient_type"] == "department"]
    before = [(r["identifier"], r["name_en"]) for r in esc["recipients"]]
    with get_sessionmaker()() as db:  # the directory changes later...
        rep = db.scalar(select(Representative).where(Representative.ward_number == 10, Representative.kind == "corporator").limit(1))
        rep.name_en = "Changed Name"
        db.commit()
        n = db.scalar(select(func.count()).select_from(CivicEscalationRecipient))
    after = [(r["identifier"], r["name_en"]) for r in make_client().get(f"{API}/issues/{ref}").json()["escalation"]["recipients"]]
    assert after == before and "Changed Name" not in str(after) and n == len(before)  # ...the snapshot does not


# ---------- representation ----------

def test_representation_json_and_pdfs_contain_no_personal_details():
    author = citizen("9876600070", name="Private Person Name")
    set_threshold(1)
    ref = raise_issue(author, files=[("photos", ("d.jpg", jpeg_with_gps(), "image/jpeg"))])["reference"]
    citizen("9876600071", name="Another Private Name").post(f"{API}/issues/{ref}/support")
    rep = make_client().get(f"{API}/issues/{ref}/representation").json()
    blob = str(rep)
    for secret in ("9876600070", "9876600071", "Private Person Name", "Another Private Name"):
        assert secret not in blob
    assert rep["kind"] == "draft" and rep["content"]["support_at_threshold"] == 1 and len(rep["content"]["photos"]) == 1
    for lang in ("en", "mr"):
        r = make_client().get(f"{API}/issues/{ref}/representation.pdf", params={"lang": lang})
        assert r.status_code == 200 and r.headers["content-type"] == "application/pdf" and r.content.startswith(b"%PDF")
        assert len(r.content) > 5000
        assert b"9876600070" not in r.content


def test_no_representation_before_threshold():
    c = citizen("9876600072")
    ref = raise_issue(c)["reference"]
    assert make_client().get(f"{API}/issues/{ref}/representation").json()["detail"]["code"] == "no_representation"


# ---------- verification ----------

def test_verification_needs_admin_and_reasons():
    _, ref, fans = escalated(1)
    url = f"{ADMIN}/issues/{ref}"
    assert make_client().post(f"{url}/verify", json=CHECKLIST).status_code == 401
    assert fans[0].post(f"{url}/verify", json=CHECKLIST).status_code == 403
    assert staff_client("9876600080", "official").post(f"{url}/verify", json=CHECKLIST).status_code == 403
    admin = staff_client("9876600081", "admin")
    assert admin.post(f"{url}/reject", json={"reason": "short"}).status_code == 422
    assert admin.post(f"{url}/request-information", json={}).status_code == 422
    r = admin.post(f"{url}/verify", json={**CHECKLIST, "duplicates_checked": False})
    assert r.json()["detail"]["code"] == "checklist_incomplete"
    assert admin.post(f"{url}/start-review", json={}).json()["issue"]["verification_status"] == "under_verification"
    assert admin.post(f"{url}/start-review", json={}).json()["detail"]["code"] == "invalid_transition"


def test_threshold_is_not_verification_and_verify_prepares_final_representation():
    author, ref, _ = escalated(1)
    d = make_client().get(f"{API}/issues/{ref}").json()
    assert d["verification_status"] == "awaiting_review" and d["escalation"]["dispatch_status"] == "pending_verification"
    admin = staff_client("9876600082", "admin")
    r = admin.post(f"{ADMIN}/issues/{ref}/verify", json=CHECKLIST).json()
    assert r["issue"]["verification_status"] == "verified" and r["issue"]["escalation"]["dispatch_status"] == "awaiting_dispatch"
    assert r["issue"]["stage"] == "awaiting_dispatch"
    assert [v["kind"] for v in r["representations"]] == ["draft", "final"]
    assert r["allowed_dispatch_events"] == ["submitted"]
    kinds = {n["kind"] for n in author.get(f"{API}/my-activity").json()["notifications"]}
    assert {"threshold_reached", "verification_completed", "representation_prepared"} <= kinds


def test_info_required_cycle_by_author_only():
    author, ref, fans = escalated(1)
    admin = staff_client("9876600083", "admin")
    admin.post(f"{ADMIN}/issues/{ref}/request-information", json={"reason": "Please add the nearest landmark and lane number."})
    assert make_client().get(f"{API}/issues/{ref}").json()["stage"] == "info_required"
    body = {"information": "The drain is opposite the Rajarampuri post office, lane 3."}
    assert fans[0].post(f"{API}/issues/{ref}/information", json=body).status_code == 403
    r = author.post(f"{API}/issues/{ref}/information", json=body).json()
    assert r["verification_status"] == "awaiting_review" and not r["can_provide_info"]
    assert author.post(f"{API}/issues/{ref}/information", json=body).json()["detail"]["code"] == "no_information_requested"


def test_below_threshold_issue_cannot_be_verified_but_can_be_moderated():
    c = citizen("9876600084")
    ref = raise_issue(c)["reference"]
    admin = staff_client("9876600085", "admin")
    assert admin.post(f"{ADMIN}/issues/{ref}/verify", json=CHECKLIST).json()["detail"]["code"] == "not_eligible"
    r = admin.post(f"{ADMIN}/issues/{ref}/reject", json={"reason": "Contains a private dispute, not a civic issue."}).json()
    assert r["issue"]["verification_status"] == "rejected" and not r["issue"]["is_published"]
    assert make_client().get(f"{API}/issues/{ref}").status_code == 404  # hidden from the public
    assert c.get(f"{API}/issues/{ref}").json()["stage"] == "rejected"  # still visible to the author
    assert ref not in str(make_client().get(f"{API}/issues").json())


def test_mark_duplicate_links_the_original_and_closes():
    author, ref, fans = escalated(2)
    other = raise_issue(fans[0], title="Open drain near the school gate again")["reference"]
    admin = staff_client("9876600086", "admin")
    assert admin.post(f"{ADMIN}/issues/{ref}/mark-duplicate", json={"original_reference": ref, "reason": "Same issue as itself."}).status_code == 422
    r = admin.post(f"{ADMIN}/issues/{other}/mark-duplicate", json={"original_reference": ref, "reason": "Same drain as the earlier issue."}).json()
    assert r["issue"]["verification_status"] == "duplicate" and r["issue"]["duplicate_of"] == ref
    assert other not in [i["reference"] for i in make_client().get(f"{API}/issues").json()["items"]]
    assert fans[1].post(f"{API}/issues/{other}/support").json()["detail"]["code"] == "support_closed"


def test_issue_threshold_change_needs_reason_and_can_escalate():
    author = citizen("9876600087")
    ref = raise_issue(author)["reference"]
    for f in supporters(2, start=600):
        f.post(f"{API}/issues/{ref}/support")
    admin = staff_client("9876600088", "admin")
    assert admin.post(f"{ADMIN}/issues/{ref}/threshold", json={"required_supporters": 2}).status_code == 422
    r = admin.post(f"{ADMIN}/issues/{ref}/threshold", json={"required_supporters": 2, "reason": "Small lane: 2 households only."}).json()
    assert r["issue"]["support_status"] == "threshold_reached" and r["issue"]["threshold_required"] == 2
    with get_sessionmaker()() as db:
        assert db.scalar(select(CivicThresholdEvent.trigger)) == "threshold_change"
    again = admin.post(f"{ADMIN}/issues/{ref}/threshold", json={"required_supporters": 5, "reason": "Trying to change it afterwards."})
    assert again.json()["detail"]["code"] == "threshold_already_reached"


# ---------- dispatch ----------

def verified(threshold: int = 1):
    author, ref, fans = escalated(threshold)
    admin = staff_client("9876600090", "admin")
    admin.post(f"{ADMIN}/issues/{ref}/verify", json=CHECKLIST)
    return author, ref, fans, admin


def dispatch(admin, ref, kind="submitted", **extra):
    body = {"kind": kind, "method": "in_person", "occurred_on": date.today().isoformat(), "reference": "KMC inward no. 1234",
            "evidence_note": "Stamped acknowledgement copy kept in the office file.", **extra}
    return admin.post(f"{ADMIN}/issues/{ref}/dispatch-records", json=body)


def test_dispatch_stays_awaiting_until_evidence_is_recorded():
    author, ref, _, admin = verified()
    d = make_client().get(f"{API}/issues/{ref}").json()
    assert d["escalation"]["dispatch_status"] == "awaiting_dispatch" and d["escalation"]["dispatch_records"] == []
    # no false delivery: cannot confirm delivery or record a resolution before a submission
    assert dispatch(admin, ref, "delivery_confirmed").json()["detail"]["code"] == "invalid_transition"
    resp = {"kind": "resolved", "received_on": date.today().isoformat(), "from_office": "Ward office", "official_reference": "Letter 12",
            "summary": "Work completed on the drain."}
    assert admin.post(f"{ADMIN}/issues/{ref}/responses", json=resp).json()["detail"]["code"] == "invalid_transition"
    assert dispatch(admin, ref, evidence_note="").status_code == 422
    assert dispatch(admin, ref, occurred_on=(date.today() + timedelta(days=1)).isoformat()).json()["detail"]["code"] == "date_in_future"
    r = dispatch(admin, ref).json()
    assert r["issue"]["escalation"]["dispatch_status"] == "submitted" and r["dispatch_records"][0]["evidence_note"]
    assert dispatch(admin, ref).json()["detail"]["code"] == "invalid_transition"  # no duplicate submission record
    assert dispatch(admin, ref, "delivery_confirmed").json()["issue"]["escalation"]["dispatch_status"] == "delivery_confirmed"
    r = admin.post(f"{ADMIN}/issues/{ref}/responses", json=resp).json()
    assert r["issue"]["stage"] == "resolved"
    pub = make_client().get(f"{API}/issues/{ref}").json()
    assert "evidence_note" not in str(pub["escalation"]["dispatch_records"])  # internal evidence stays with administrators
    assert {"dispatch_status_changed", "official_response"} <= {n["kind"] for n in author.get(f"{API}/my-activity").json()["notifications"]}


def test_dispatch_requires_verification_and_resubmission_is_a_new_attempt():
    _, ref, _ = escalated(1)
    admin = staff_client("9876600091", "admin")
    assert dispatch(admin, ref).json()["detail"]["code"] == "not_verified"
    admin.post(f"{ADMIN}/issues/{ref}/verify", json=CHECKLIST)
    dispatch(admin, ref)
    assert dispatch(admin, ref, "unable_to_deliver").json()["issue"]["escalation"]["dispatch_status"] == "unable_to_deliver"
    r = dispatch(admin, ref).json()
    assert r["issue"]["escalation"]["attempt"] == 2 and r["issue"]["escalation"]["dispatch_status"] == "submitted"
    with get_engine().connect() as conn:  # duplicate record for the same attempt is impossible
        with pytest.raises(IntegrityError):
            conn.execute(text("INSERT INTO civic_dispatch_records (escalation_id, attempt, kind, method, occurred_on, reference, evidence_note) "
                              "SELECT escalation_id, attempt, kind, method, occurred_on, reference, evidence_note FROM civic_dispatch_records LIMIT 1"))


def test_recipients_csv_admin_only():
    _, ref, fans = escalated(1)
    assert fans[0].get(f"{ADMIN}/issues/{ref}/recipients.csv").status_code == 403
    r = staff_client("9876600092", "admin").get(f"{ADMIN}/issues/{ref}/recipients.csv")
    assert r.status_code == 200 and r.content.startswith("\ufeff".encode()) and b"deputyMayor" in r.content


# ---------- privacy and access ----------

def test_public_views_never_show_author_or_supporter_details():
    author = citizen("9876600100", name="Secret Author")
    ref = raise_issue(author)["reference"]
    citizen("9876600101", name="Secret Supporter").post(f"{API}/issues/{ref}/support")
    for url in (f"{API}/issues/{ref}", f"{API}/issues", f"{API}/overview", f"{API}/issues/{ref}/history"):
        body = make_client().get(url).text
        for secret in ("Secret Author", "Secret Supporter", "9876600100", "9876600101", "author_id"):
            assert secret not in body, (url, secret)


def test_hidden_issue_attachments_are_not_reachable():
    author = citizen("9876600102")
    issue = raise_issue(author, files=[("photos", ("d.jpg", jpeg_with_gps(), "image/jpeg"))])
    url = issue["attachments"][0]["url"].removeprefix("/api/v1")
    admin = staff_client("9876600103", "admin")
    admin.post(f"{ADMIN}/issues/{issue['reference']}/reject", json={"reason": "Not a civic issue; private matter."})
    assert make_client().get(f"/api/v1{url}").status_code == 404
    assert citizen("9876600104").get(f"/api/v1{url}").status_code == 404
    assert author.get(f"/api/v1{url}").status_code == 200
    import uuid
    wrong = url.rsplit("/", 1)[0] + "/" + str(uuid.uuid4())
    assert author.get(f"/api/v1{wrong}").status_code == 404


def test_admin_endpoints_refuse_citizens_and_officials():
    c = citizen("9876600105")
    o = staff_client("9876600106", "official")
    for client in (c, o):
        for path in ("/overview", "/issues", "/thresholds", "/departments", "/audit", "/representations"):
            assert client.get(f"{ADMIN}{path}").status_code == 403, path


# ---------- configuration ----------

def test_threshold_configuration_is_audited_and_affects_new_issues_only():
    c = citizen("9876600110")
    old = raise_issue(c)["reference"]
    admin = staff_client("9876600111", "admin")
    assert admin.post(f"{ADMIN}/thresholds", json={"scope": "prabhag", "ward": 10, "required_supporters": 7}).status_code == 422
    r = admin.post(f"{ADMIN}/thresholds", json={"scope": "prabhag", "ward": 10, "required_supporters": 7, "reason": "Pilot for prabhag 10."})
    assert r.status_code == 201
    dup = admin.post(f"{ADMIN}/thresholds", json={"scope": "prabhag", "ward": 10, "required_supporters": 8, "reason": "Pilot for prabhag 10."})
    assert dup.json()["detail"]["code"] == "threshold_exists"
    new = raise_issue(c, title="Second issue for the new threshold")
    assert new["threshold_required"] == 7 and issue_row(old).threshold_required == 100
    p = admin.patch(f"{ADMIN}/thresholds/{r.json()['id']}", json={"is_active": False, "reason": "Pilot ended after review."})
    assert p.json()["is_active"] is False
    audit = admin.get(f"{ADMIN}/audit").json()
    assert [a["action"] for a in audit[:2]] == ["update", "create"] and audit[0]["before"]["is_active"] is True


def test_department_verification_needs_official_source():
    admin = staff_client("9876600112", "admin")
    depts = admin.get(f"{ADMIN}/departments").json()
    assert len(depts) == 12 and not any(d["is_verified"] for d in depts)
    did = depts[0]["id"]
    assert admin.patch(f"{ADMIN}/departments/{did}", json={"is_verified": True, "reason": "Checked on KMC site."}).json()["detail"]["code"] == "source_required"
    assert admin.patch(f"{ADMIN}/departments/{did}", json={"source_url": "http://insecure.example", "reason": "Checked on KMC site."}).status_code == 422
    ok = admin.patch(f"{ADMIN}/departments/{did}", json={"is_verified": True, "source_url": "https://www.kolhapurcorporation.gov.in/",
                                                          "reason": "Checked on the KMC website."})
    assert ok.status_code == 200 and ok.json()["is_verified"]


# ---------- browsing ----------

def test_feed_filters_sorts_overview_and_my_activity():
    set_threshold(2)
    a = citizen("9876600120")
    r1 = raise_issue(a)["reference"]
    r2 = raise_issue(a, title="Streetlights not working on the main road", category="streetlights", ward="11")["reference"]
    fans = supporters(2, start=700)
    for f in fans:
        f.post(f"{API}/issues/{r1}/support")
    fans[0].post(f"{API}/issues/{r2}/support")
    pub = make_client()
    assert [i["reference"] for i in pub.get(f"{API}/issues", params={"sort": "supported"}).json()["items"]] == [r1, r2]
    assert [i["reference"] for i in pub.get(f"{API}/issues", params={"status": "threshold_reached"}).json()["items"]] == [r1]
    assert [i["reference"] for i in pub.get(f"{API}/issues", params={"ward": "11"}).json()["items"]] == [r2]
    assert [i["reference"] for i in pub.get(f"{API}/issues", params={"category": "streetlights"}).json()["items"]] == [r2]
    assert pub.get(f"{API}/issues", params={"q": "streetlights"}).json()["total"] == 1
    assert pub.get(f"{API}/issues", params={"q": r1.replace("-", "")}).json()["items"][0]["reference"] == r1
    assert pub.get(f"{API}/issues", params={"ward": "x"}).status_code == 422
    stats = pub.get(f"{API}/overview").json()["stats"]
    assert stats["total_issues"] == 2 and stats["unique_supporters"] == 2 and stats["threshold_reached"] == 1 and stats["verified"] == 0
    act = fans[0].get(f"{API}/my-activity").json()
    assert {i["reference"] for i in act["supported"]} == {r1, r2} and act["raised"] == []
    unread = act["unread"]
    assert unread >= 1
    assert fans[0].post(f"{API}/notifications/read", json={"all": True}).json()["updated"] == unread
    assert fans[0].get(f"{API}/my-activity").json()["unread"] == 0


def test_jan_awaaz_is_separate_from_complaints_and_ideas():
    c = citizen("9876600130")
    raise_issue(c)
    assert c.get("/api/v1/ideas/mine").json() == []
    with get_engine().connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM complaints")).scalar() == 0
        assert conn.execute(text("SELECT count(*) FROM ideas")).scalar() == 0
