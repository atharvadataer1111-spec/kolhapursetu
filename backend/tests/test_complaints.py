import io
import re

from PIL import Image
from sqlalchemy import func, select

from app.database.session import get_sessionmaker
from app.modules.complaints.models import Complaint, ComplaintAttachment, ComplaintStatusHistory

from .conftest import VALID, create_complaint, make_client, register, staff_client

REF_RE = re.compile(r"^KS-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$")


def jpeg_with_gps(size=(64, 48)) -> bytes:
    img = Image.new("RGB", size, (245, 130, 32))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # Make
    gps = exif.get_ifd(0x8825)
    gps[1] = "N"
    gps[2] = (16.0, 42.0, 0.0)
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif)
    return out.getvalue()


def png_bytes(size=(20, 20)) -> bytes:
    out = io.BytesIO()
    Image.new("RGBA", size, (255, 255, 255, 128)).save(out, "PNG")
    return out.getvalue()


def citizen(mobile="9876511111", ward=10):
    c = make_client()
    register(c, mobile, ward=ward)
    return c


# ---------- creation and validation ----------

def test_requires_login(client):
    r = client.post("/api/v1/complaints", data=VALID)
    assert r.status_code == 401
    assert client.get("/api/v1/complaints").status_code == 401


def test_create_complaint_basic():
    c = citizen()
    body = create_complaint(c)
    assert REF_RE.fullmatch(body["reference"])
    assert body["status"] == "submitted" and body["is_demo"] is True
    assert body["recipient"]["kind"] == "corporator" and body["recipient"]["code"] == "w10-d"
    assert [h["to_status"] for h in body["history"]] == ["submitted"]
    assert body["history"][0]["changed_by"] == "citizen" and body["history"][0]["from_status"] is None


def test_required_fields_and_limits():
    c = citizen()
    for field in ("title", "description", "category", "ward", "location"):
        data = {k: v for k, v in VALID.items() if k != field}
        assert c.post("/api/v1/complaints", data=data).status_code == 422, field
    bad = [("title", "abc"), ("description", "too short"), ("category", "potholes"), ("ward", "0"), ("ward", "abc"),
           ("location", "x"), ("recipient", "w10-z"), ("recipient", "../etc"), ("title", "x" * 151)]
    for field, value in bad:
        r = c.post("/api/v1/complaints", data={**VALID, field: value})
        assert r.status_code == 422, (field, value, r.text)
    r = c.post("/api/v1/complaints", data={**VALID, "ward": "55", "recipient": "general"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "ward_unknown"
    with get_sessionmaker()() as db:
        assert db.scalar(select(func.count()).select_from(Complaint)) == 0


def test_all_categories_accepted():
    c = citizen()
    for cat in ("roads", "water_supply", "drainage", "garbage_sanitation", "streetlights", "public_health",
                "public_facilities", "traffic_infrastructure", "other"):
        assert create_complaint(c, category=cat, recipient="general")["category"] == cat
    meta = c.get("/api/v1/complaints/meta").json()
    assert len(meta["categories"]) == 9 and meta["statuses"] == ["submitted", "under_review", "in_progress", "resolved", "rejected"]


def test_recipients_offices_and_ward_rule():
    c = citizen()
    mayor = create_complaint(c, recipient="mayor")["recipient"]
    assert mayor["kind"] == "office" and mayor["office_code"] == "mayor" and mayor["name_en"]
    assert create_complaint(c, recipient="commissioner")["recipient"]["office_code"] == "commissioner"
    assert create_complaint(c, recipient="deputyMayor")["recipient"]["office_code"] == "deputyMayor"
    assert create_complaint(c, recipient="general")["recipient"]["kind"] == "general"
    r = c.post("/api/v1/complaints", data={**VALID, "recipient": "w11-a"})  # corporator of another prabhag
    assert r.status_code == 422 and r.json()["detail"]["code"] == "recipient_ward_mismatch"
    r = c.post("/api/v1/complaints", data={**VALID, "recipient": "w99-a", "ward": "10"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "recipient_unknown"


def test_client_supplied_owner_status_and_demo_flag_ignored():
    a = citizen("9876511112")
    b_user = register(make_client(), "9876511113")
    body = create_complaint(a, citizen_id=b_user["id"], status="resolved", is_demo="false", reference="KS-AAAAA-AAAAA")
    assert body["status"] == "submitted" and body["is_demo"] is True and body["reference"] != "KS-AAAAA-AAAAA"
    with get_sessionmaker()() as db:
        row = db.scalars(select(Complaint)).one()
        assert str(row.citizen_id) != b_user["id"]


def test_references_unique():
    c = citizen()
    refs = {create_complaint(c, recipient="general")["reference"] for _ in range(25)}
    assert len(refs) == 25 and all(REF_RE.fullmatch(r) for r in refs)


# ---------- attachments ----------

def test_photo_upload_reencoded_exif_stripped_and_served_safely(storage_dir):
    c = citizen()
    raw = jpeg_with_gps()
    assert b"PhoneMaker" in raw
    body = create_complaint(c, files=[("photos", ("..\\..\\evil<script>.jpg", raw, "image/jpeg")),
                                      ("photos", ("note.png", png_bytes(), "image/png"))])
    atts = body["attachments"]
    assert len(atts) == 2 and body["attachment_count"] == 2
    assert atts[0]["original_name"] == "evilscript.jpg" and atts[0]["content_type"] == "image/jpeg"
    assert (atts[0]["width"], atts[0]["height"]) == (64, 48)
    r = c.get(atts[0]["url"])
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/jpeg"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in r.headers["content-security-policy"]
    assert "no-store" in r.headers["cache-control"]
    assert r.content[:2] == b"\xff\xd8" and b"PhoneMaker" not in r.content
    assert not Image.open(io.BytesIO(r.content)).getexif()
    with get_sessionmaker()() as db:
        names = [a.stored_name for a in db.scalars(select(ComplaintAttachment))]
    assert all(re.fullmatch(r"[0-9a-f]{32}\.(jpg|png)", n) for n in names)
    assert {p.name for p in storage_dir.iterdir()} >= set(names)


def test_rejects_fake_gif_oversize_and_too_many(storage_dir):
    c = citizen()
    before = set(storage_dir.iterdir()) if storage_dir.exists() else set()

    def post(files):
        return c.post("/api/v1/complaints", data=VALID, files=files)

    r = post([("photos", ("x.jpg", b"<?php echo 1; ?>", "image/jpeg"))])
    assert r.status_code == 422 and r.json()["detail"]["code"] == "attachment_type"
    gif = io.BytesIO()
    Image.new("RGB", (5, 5)).save(gif, "GIF")
    r = post([("photos", ("x.png", gif.getvalue(), "image/png"))])
    assert r.status_code == 422 and r.json()["detail"]["code"] == "attachment_type"
    big = b"\xff\xd8" + b"0" * (1024 * 1024 + 10)  # test limit is 1 MiB
    r = post([("photos", ("big.jpg", big, "image/jpeg"))])
    assert r.status_code == 413 and r.json()["detail"]["code"] == "attachment_too_large"
    r = post([("photos", (f"{i}.png", png_bytes(), "image/png")) for i in range(4)])
    assert r.status_code == 422 and r.json()["detail"]["code"] == "too_many_attachments"
    # A good photo plus a bad one: nothing is stored, no complaint created.
    r = post([("photos", ("ok.png", png_bytes(), "image/png")), ("photos", ("bad.jpg", b"nope", "image/jpeg"))])
    assert r.status_code == 422
    after = set(storage_dir.iterdir()) if storage_dir.exists() else set()
    assert after == before
    with get_sessionmaker()() as db:
        assert db.scalar(select(func.count()).select_from(Complaint)) == 0


def test_attachment_access_control():
    a = citizen("9876511114")
    url = create_complaint(a, files=[("photos", ("p.png", png_bytes(), "image/png"))])["attachments"][0]["url"]
    b = citizen("9876511115")
    assert b.get(url).status_code == 404
    anon = make_client()
    assert anon.get(url).status_code == 401
    bogus = url.rsplit("/", 1)[0] + "/00000000-0000-0000-0000-000000000000"
    assert a.get(bogus).status_code == 404


# ---------- access control, My Complaints ----------

def test_citizen_sees_only_own_complaints():
    a = citizen("9876511116")
    b = citizen("9876511117")
    ref_a = create_complaint(a)["reference"]
    create_complaint(b, recipient="general")
    assert b.get(f"/api/v1/complaints/{ref_a}").status_code == 404  # not 403: no enumeration
    assert b.get(f"/api/v1/complaints/{ref_a.lower()}").status_code == 404
    lst = b.get("/api/v1/complaints").json()
    assert lst["total"] == 1 and ref_a not in {i["reference"] for i in lst["items"]}
    assert a.get(f"/api/v1/complaints/{ref_a.lower()}").status_code == 200
    assert b.get("/api/v1/staff/complaints").status_code == 403
    r = b.post(f"/api/v1/staff/complaints/{ref_a}/status", json={"to_status": "resolved"})
    assert r.status_code == 403


def test_my_complaints_filter_search_and_counts():
    c = citizen()
    admin = staff_client("9876519990", "admin")
    refs = [create_complaint(c, recipient="general", title=f"Complaint number {i}")["reference"] for i in range(3)]
    admin.post(f"/api/v1/staff/complaints/{refs[0]}/status", json={"to_status": "under_review"})
    lst = c.get("/api/v1/complaints").json()
    assert lst["total"] == 3 and lst["counts"]["all"] == 3
    assert lst["counts"]["submitted"] == 2 and lst["counts"]["under_review"] == 1
    assert [i["reference"] for i in lst["items"]] == refs[::-1]  # newest first
    only = c.get("/api/v1/complaints", params={"status": "under_review"}).json()
    assert [i["reference"] for i in only["items"]] == [refs[0]]
    part = refs[1].replace("-", "")[2:9].lower()  # partial, lower case, no hyphens
    found = c.get("/api/v1/complaints", params={"q": part}).json()
    assert [i["reference"] for i in found["items"]] == [refs[1]]
    assert c.get("/api/v1/complaints", params={"q": refs[2]}).json()["total"] == 1
    assert c.get("/api/v1/complaints", params={"q": "%"}).json()["total"] in (0, 3)  # no wildcard injection error
    assert c.get("/api/v1/complaints", params={"status": "bogus"}).status_code == 422
    page = c.get("/api/v1/complaints", params={"limit": 2, "offset": 2}).json()
    assert len(page["items"]) == 1 and page["total"] == 3


# ---------- status changes and history ----------

def test_status_transitions_and_history():
    c = citizen()
    admin = staff_client("9876519991", "admin")
    ref = create_complaint(c)["reference"]
    url = f"/api/v1/staff/complaints/{ref}/status"
    r = admin.post(url, json={"to_status": "resolved"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "invalid_transition"
    assert admin.post(url, json={"to_status": "under_review", "remarks": "Checking with the ward office"}).status_code == 200
    assert admin.post(url, json={"to_status": "in_progress"}).status_code == 200
    assert admin.post(url, json={"to_status": "resolved", "remarks": "Fixed"}).status_code == 200
    assert admin.post(url, json={"to_status": "rejected", "remarks": "x"}).status_code == 409  # final
    detail = c.get(f"/api/v1/complaints/{ref}").json()
    assert detail["status"] == "resolved"
    hist = detail["history"]
    assert [(h["from_status"], h["to_status"]) for h in hist] == [
        (None, "submitted"), ("submitted", "under_review"), ("under_review", "in_progress"), ("in_progress", "resolved")]
    assert [h["changed_by"] for h in hist] == ["citizen", "admin", "admin", "admin"]
    assert hist[1]["remarks"] == "Checking with the ward office"
    assert "mobile" not in str(hist) and "9876519991" not in str(detail)
    with get_sessionmaker()() as db:
        assert db.scalar(select(func.count()).select_from(ComplaintStatusHistory)) == 4


def test_reject_requires_remarks_and_bad_payload():
    c = citizen()
    admin = staff_client("9876519992", "admin")
    ref = create_complaint(c)["reference"]
    url = f"/api/v1/staff/complaints/{ref}/status"
    r = admin.post(url, json={"to_status": "rejected", "remarks": "   "})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "remarks_required"
    assert admin.post(url, json={"to_status": "done"}).status_code == 422
    assert admin.post(url, json={"to_status": "under_review", "changed_by": "x"}).status_code == 422
    assert admin.post("/api/v1/staff/complaints/KS-00000-00000/status", json={"to_status": "under_review"}).status_code == 404
    assert admin.post(url, json={"to_status": "rejected", "remarks": "Duplicate of another complaint"}).status_code == 200
    assert c.get(f"/api/v1/complaints/{ref}").json()["history"][-1]["remarks"] == "Duplicate of another complaint"


def test_official_scope_is_their_prabhag():
    c10 = citizen("9876511118", ward=10)
    ref10 = create_complaint(c10)["reference"]
    ref12 = create_complaint(c10, ward="12", recipient="general")["reference"]
    official = staff_client("9876519993", "official", ward=12)
    listed = {i["reference"] for i in official.get("/api/v1/staff/complaints").json()["items"]}
    assert listed == {ref12}
    assert official.post(f"/api/v1/staff/complaints/{ref10}/status", json={"to_status": "under_review"}).status_code == 404
    assert official.post(f"/api/v1/staff/complaints/{ref12}/status", json={"to_status": "under_review"}).status_code == 200
    unassigned = staff_client("9876519994", "official")
    assert unassigned.get("/api/v1/staff/complaints").json()["total"] == 0
    admin = staff_client("9876519995", "admin")
    assert admin.get("/api/v1/staff/complaints").json()["total"] == 2


def test_role_change_takes_effect_on_existing_session():
    from app.cli import main as cli

    c = citizen("9876511119")
    ref = create_complaint(c)["reference"]
    assert c.get("/api/v1/staff/complaints").status_code == 403
    assert cli(["set-role", "--mobile", "9876511119", "--role", "admin"]) == 0
    assert c.get("/api/v1/staff/complaints").status_code == 200  # role read from the DB on each request
    assert cli(["set-role", "--mobile", "9876511119", "--role", "citizen"]) == 0
    assert c.post(f"/api/v1/staff/complaints/{ref}/status", json={"to_status": "under_review"}).status_code == 403


def test_health_and_security_headers(client):
    r = client.get("/api/health")
    assert r.json()["database"] == "ok" and r.json()["demo"] is True
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers.get("x-frame-options") in ("DENY", "SAMEORIGIN")
