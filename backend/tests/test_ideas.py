"""Phase 3 — Idea Bank."""

import io
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from PIL import Image
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.database.session import get_engine, get_sessionmaker
from app.modules.ideas import service
from app.modules.ideas.models import Idea, IdeaSupport
from tests.conftest import make_client, register, staff_client

API = "/api/v1/ideas"
IDEA = {
    "title": "Shaded cycle lanes along Rankala lake",
    "description": "Create a continuous, shaded cycle lane around Rankala lake with clear markings and safe crossings for children.",
    "expected_benefit": "Safer cycling, less traffic near the lake and healthier daily commutes.",
    "category": "public_transport",
    "ward": "12",
    "location": "Rankala lake promenade",
}


def jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (64, 48), (245, 130, 32))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"
    gps = exif.get_ifd(0x8825)
    gps[1] = "N"
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif)
    return out.getvalue()


def citizen(mobile: str, ward: int = 10):
    c = make_client()
    register(c, mobile, ward=ward)
    return c


def submit(client, files=None, **overrides) -> dict:
    r = client.post(API, data={**IDEA, **overrides}, files=files or [])
    assert r.status_code == 201, r.text
    return r.json()


# ---------- submission and validation ----------

def test_submit_idea_with_photo_strips_metadata(storage_dir):
    c = citizen("9876520001")
    idea = submit(c, files=[("photos", ("cycle.jpg", jpeg_with_gps(), "image/jpeg"))])
    assert idea["reference"].startswith("KSI-") and idea["status"] == "submitted" and idea["support_count"] == 0
    assert idea["is_mine"] and idea["can_edit"] and not idea["can_support"] and idea["is_demo"]
    assert idea["ward"] == 12 and idea["category"] == "public_transport"
    assert [h["action"] for h in idea["history"]] == ["created"] and idea["history"][0]["changed_by"] == "author"
    photo = make_client().get(idea["attachments"][0]["url"])  # published ideas' photos are public
    assert photo.status_code == 200 and photo.headers["x-content-type-options"] == "nosniff"
    assert not Image.open(io.BytesIO(photo.content)).getexif()  # GPS/EXIF removed
    assert "author" not in idea and "mobile" not in str(idea) and "9876520001" not in photo.text


def test_citywide_idea_and_optional_location():
    c = citizen("9876520002")
    idea = submit(c, ward="", location="")
    assert idea["ward"] is None and idea["location"] is None


@pytest.mark.parametrize("field,value", [
    ("title", "Too short"), ("title", "x" * 121), ("description", "Short text."), ("expected_benefit", "Better."),
    ("category", "potholes"), ("ward", "0"), ("ward", "abc"), ("location", "ab"),
])
def test_validation(field, value):
    c = citizen("9876520003")
    r = c.post(API, data={**IDEA, field: value})
    assert r.status_code == 422, (field, value, r.text)


def test_unknown_ward_and_server_controlled_fields_are_ignored():
    c = citizen("9876520004")
    assert c.post(API, data={**IDEA, "ward": "77"}).json()["detail"]["code"] == "ward_unknown"
    idea = submit(c, status="implemented", support_count="999", author_id="x")
    assert idea["status"] == "submitted" and idea["support_count"] == 0


def test_photo_validation():
    c = citizen("9876520005")
    gif = io.BytesIO()
    Image.new("RGB", (5, 5)).save(gif, "GIF")
    r = c.post(API, data=IDEA, files=[("photos", ("x.png", gif.getvalue(), "image/png"))])
    assert r.status_code == 422 and r.json()["detail"]["code"] == "attachment_type"
    r = c.post(API, data=IDEA, files=[("photos", ("a.jpg", b"<script>alert(1)</script>", "image/jpeg"))])
    assert r.json()["detail"]["code"] == "attachment_type"
    r = c.post(API, data=IDEA, files=[("photos", (f"{i}.jpg", jpeg_with_gps(), "image/jpeg")) for i in range(4)])
    assert r.json()["detail"]["code"] == "too_many_attachments"
    r = c.post(API, data=IDEA, files=[("photos", ("big.jpg", b"\xff\xd8" + b"0" * (1024 * 1024 + 10), "image/jpeg"))])
    assert r.status_code == 413
    assert c.get(API + "/mine").json() == []  # nothing was stored


def test_submission_needs_a_citizen_account_and_is_rate_limited():
    anon = make_client()
    assert anon.post(API, data=IDEA).status_code == 401
    admin = staff_client("9876520006", "admin")
    assert admin.post(API, data=IDEA).json()["detail"]["code"] == "citizens_only"
    c = citizen("9876520007")
    for _ in range(get_settings().ideas_per_day):
        submit(c)
    r = c.post(API, data=IDEA)
    assert r.status_code == 429 and r.json()["detail"]["code"] == "idea_rate_limited"


def test_csrf_header_required():
    c = citizen("9876520008")
    assert c.post(API, data=IDEA, headers={"X-KS-Requested": ""}).status_code == 403


# ---------- feed, search, filters ----------

def test_feed_search_filters_and_sorting():
    a, b, d = citizen("9876520010"), citizen("9876520011"), citizen("9876520012")
    lake = submit(a)
    waste = submit(a, title="Ward-level composting for market waste", category="waste_management", ward="3",
                   description="Set up community composting pits near Laxmipuri market so vegetable waste becomes manure locally.")
    city = submit(b, title="Open data portal for city services", category="digital_governance", ward="",
                  description="Publish service timelines and application status as open data that anyone can download and reuse.")
    for supporter in (b, d):
        assert supporter.post(f"{API}/{waste['reference']}/support").status_code == 200
    assert d.post(f"{API}/{city['reference']}/support").status_code == 200

    anon = make_client()
    feed = anon.get(API).json()
    assert feed["total"] == 3 and [i["reference"] for i in feed["items"]] == [city["reference"], waste["reference"], lake["reference"]]
    assert feed["counts"] == {"all": 3, "public_transport": 1, "waste_management": 1, "digital_governance": 1}
    top = anon.get(API, params={"sort": "supported"}).json()
    assert [i["reference"] for i in top["items"]] == [waste["reference"], city["reference"], lake["reference"]]
    assert [i["support_count"] for i in top["items"]] == [2, 1, 0]
    assert anon.get(API, params={"q": "composting"}).json()["total"] == 1
    assert anon.get(API, params={"q": "anyone can download"}).json()["total"] == 1  # description search
    assert anon.get(API, params={"q": "%"}).json()["total"] == 0
    assert [i["reference"] for i in anon.get(API, params={"category": "digital_governance"}).json()["items"]] == [city["reference"]]
    assert [i["reference"] for i in anon.get(API, params={"ward": 3}).json()["items"]] == [waste["reference"]]
    assert anon.get(API, params={"category": "nope"}).status_code == 422
    card = top["items"][0]
    assert set(card) >= {"title", "summary", "category", "ward", "created_at", "support_count", "status", "photo_url"}
    assert not card["supported_by_me"]
    assert d.get(API, params={"sort": "supported"}).json()["items"][0]["supported_by_me"] is True


# ---------- support ----------

def test_support_and_withdraw_are_idempotent():
    author, fan = citizen("9876520020"), citizen("9876520021")
    ref = submit(author)["reference"]
    url = f"{API}/{ref}/support"
    assert fan.post(url).json() == {"reference": ref, "supported": True, "support_count": 1}
    assert fan.post(url).json()["support_count"] == 1  # second support does nothing
    detail = fan.get(f"{API}/{ref}").json()
    assert detail["supported_by_me"] and detail["support_count"] == 1
    assert fan.delete(url).json() == {"reference": ref, "supported": False, "support_count": 0}
    assert fan.delete(url).json()["support_count"] == 0  # never negative
    assert fan.post(url).json()["support_count"] == 1
    assert author.post(url).json()["detail"]["code"] == "own_idea"
    assert make_client().post(url).status_code == 401
    assert staff_client("9876520022", "official").post(url).json()["detail"]["code"] == "citizens_only"


def test_duplicate_support_is_impossible_at_database_level():
    author, fan = citizen("9876520030"), citizen("9876520031")
    ref = submit(author)["reference"]
    fan.post(f"{API}/{ref}/support")
    with get_sessionmaker()() as db:
        row = db.scalar(select(IdeaSupport))
        db.add(IdeaSupport(idea_id=row.idea_id, user_id=row.user_id))
        with pytest.raises(IntegrityError):
            db.commit()
    with pytest.raises(IntegrityError):
        with get_engine().begin() as conn:
            conn.execute(text("UPDATE ideas SET support_count = -1"))


def test_concurrent_supports_count_exactly():
    author = citizen("9876520040")
    ref = submit(author)["reference"]
    fans = [citizen(f"98765205{i:02d}") for i in range(8)]
    barrier = threading.Barrier(16)

    def hit(c):
        barrier.wait()
        return c.post(f"{API}/{ref}/support").status_code

    # Each of 8 citizens fires 2 simultaneous supports: 16 requests, 8 supporters.
    with ThreadPoolExecutor(16) as pool:
        codes = list(pool.map(hit, fans + fans))
    assert codes == [200] * 16
    with get_sessionmaker()() as db:
        idea = db.scalar(select(Idea).where(Idea.reference == ref))
        rows = db.scalar(select(func.count()).select_from(IdeaSupport).where(IdeaSupport.idea_id == idea.id))
        assert rows == 8 and idea.support_count == 8

    barrier2 = threading.Barrier(16)

    def toggle(args):
        c, add = args
        barrier2.wait()
        return (c.post if add else c.delete)(f"{API}/{ref}/support").status_code

    with ThreadPoolExecutor(16) as pool:
        list(pool.map(toggle, [(c, False) for c in fans] + [(c, i % 2 == 0) for i, c in enumerate(fans)]))
    with get_sessionmaker()() as db:
        idea = db.scalar(select(Idea).where(Idea.reference == ref))
        rows = db.scalar(select(func.count()).select_from(IdeaSupport).where(IdeaSupport.idea_id == idea.id))
        assert idea.support_count == rows  # whatever the interleaving, the count equals the rows


# ---------- editing ----------

def test_author_can_edit_only_while_submitted():
    author, other = citizen("9876520050"), citizen("9876520051")
    ref = submit(author)["reference"]
    r = author.patch(f"{API}/{ref}", json={"title": "Shaded cycle lanes around Rankala lake", "ward": None})
    assert r.status_code == 200 and r.json()["title"] == "Shaded cycle lanes around Rankala lake" and r.json()["ward"] is None
    assert r.json()["history"][-1]["action"] == "edited"
    assert other.patch(f"{API}/{ref}", json={"title": "Something else entirely"}).status_code == 403
    assert author.patch(f"{API}/{ref}", json={"status": "implemented"}).status_code == 422
    assert author.patch(f"{API}/{ref}", json={"support_count": 50}).status_code == 422
    admin = staff_client("9876520052", "admin")
    admin.post(f"/api/v1/admin/ideas/{ref}/status", json={"to_status": "under_review"})
    r = author.patch(f"{API}/{ref}", json={"title": "Edited after review began"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "idea_locked"


# ---------- status lifecycle and administration ----------

def test_status_changes_need_admin_and_follow_the_lifecycle():
    author = citizen("9876520060")
    ref = submit(author)["reference"]
    url = f"/api/v1/admin/ideas/{ref}/status"
    assert author.post(url, json={"to_status": "under_review"}).status_code == 403
    assert staff_client("9876520061", "official").post(url, json={"to_status": "under_review"}).status_code == 403
    assert make_client().post(url, json={"to_status": "under_review"}).status_code == 401
    admin = staff_client("9876520062", "admin")
    assert admin.post(url, json={"to_status": "accepted", "official_reference": "x"}).json()["detail"]["code"] == "invalid_transition"
    for s in ("under_review", "shortlisted", "forwarded"):
        assert admin.post(url, json={"to_status": s, "remarks": f"Moved to {s}"}).status_code == 200
    r = admin.post(url, json={"to_status": "accepted"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "official_reference_required"
    r = admin.post(url, json={"to_status": "accepted", "official_reference": "KMC General Body resolution no. 123 (test)"})
    assert r.status_code == 200
    for s in ("in_progress", "implemented"):
        assert admin.post(url, json={"to_status": s, "official_reference": f"KMC work order (test) {s}"}).status_code == 200
    assert admin.post(url, json={"to_status": "not_accepted", "remarks": "x"}).status_code == 409  # final
    hist = make_client().get(f"{API}/{ref}").json()["history"]
    assert [h["to_status"] for h in hist] == ["submitted", "under_review", "shortlisted", "forwarded", "accepted", "in_progress", "implemented"]
    assert [h["from_status"] for h in hist][1:3] == ["submitted", "under_review"]
    assert all(h["changed_by"] == "admin" for h in hist[1:]) and hist[1]["remarks"] == "Moved to under_review"
    assert hist[4]["official_reference"].startswith("KMC General Body") and all(h["changed_at"] for h in hist)


def test_decision_status_without_reference_rejected_by_database():
    author = citizen("9876520065")
    ref = submit(author)["reference"]
    with pytest.raises(IntegrityError):
        with get_engine().begin() as conn:
            conn.execute(text("INSERT INTO idea_status_history (idea_id, action, from_status, to_status) "
                              "SELECT id, 'status', 'forwarded', 'accepted' FROM ideas WHERE reference = :r"), {"r": ref})


def test_not_accepted_needs_a_reason():
    author = citizen("9876520066")
    ref = submit(author)["reference"]
    admin = staff_client("9876520067", "admin")
    url = f"/api/v1/admin/ideas/{ref}/status"
    assert admin.post(url, json={"to_status": "not_accepted"}).json()["detail"]["code"] == "remarks_required"
    assert admin.post(url, json={"to_status": "not_accepted", "remarks": "Duplicate of an existing idea."}).status_code == 200


def test_moderation_hides_idea_from_public_but_not_from_author():
    author, fan = citizen("9876520070"), citizen("9876520071")
    ref = submit(author)["reference"]
    fan.post(f"{API}/{ref}/support")
    admin = staff_client("9876520072", "admin")
    url = f"/api/v1/admin/ideas/{ref}/visibility"
    assert admin.post(url, json={"published": False}).status_code == 422  # reason required
    assert author.post(url, json={"published": False, "remarks": "Hide it"}).status_code == 403
    r = admin.post(url, json={"published": False, "remarks": "Contains a phone number; please resubmit."})
    assert r.status_code == 200 and r.json()["history"][-1]["action"] == "unpublished"
    anon = make_client()
    assert anon.get(f"{API}/{ref}").status_code == 404 and anon.get(API).json()["total"] == 0
    assert fan.get(f"{API}/{ref}").status_code == 404 and fan.get(f"{API}/supported").json() == []
    assert fan.post(f"{API}/{ref}/support").status_code == 404
    mine = author.get(f"{API}/mine").json()
    assert mine[0]["reference"] == ref and mine[0]["is_published"] is False
    assert author.get(f"{API}/{ref}").json()["can_edit"] is False
    assert admin.get("/api/v1/admin/ideas", params={"published": False}).json()["total"] == 1
    assert admin.post(url, json={"published": True, "remarks": "Phone number removed by moderator."}).status_code == 200
    assert anon.get(f"{API}/{ref}").status_code == 200


# ---------- dashboard ----------

def test_dashboard_lists_my_ideas_and_my_supports():
    a, b = citizen("9876520080"), citizen("9876520081")
    mine = submit(a)["reference"]
    theirs = submit(b, title="Heritage walk signboards in old city")["reference"]
    a.post(f"{API}/{theirs}/support")
    assert [i["reference"] for i in a.get(f"{API}/mine").json()] == [mine]
    sup = a.get(f"{API}/supported").json()
    assert [i["reference"] for i in sup] == [theirs] and sup[0]["supported_by_me"] and sup[0]["status"] == "submitted"
    assert make_client().get(f"{API}/mine").status_code == 401


def test_ideas_are_separate_from_complaints():
    a = citizen("9876520090")
    submit(a)
    assert a.get("/api/v1/complaints").json()["total"] == 0
    with get_engine().connect() as conn:
        tables = {r[0] for r in conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))}
    assert {"ideas", "idea_supports", "idea_attachments", "idea_status_history"} <= tables
    assert not any("awaaz" in t for t in tables)


def test_summary_helper_shortens_long_descriptions():
    text_ = "word " * 100
    s = service._summary_text(text_)
    assert len(s) <= service.SUMMARY_CHARS and s.endswith("…")
