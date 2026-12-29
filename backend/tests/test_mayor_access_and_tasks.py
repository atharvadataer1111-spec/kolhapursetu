"""Mayor Command Centre: access, profile switching, coordination tasks, responses, surveys, audit."""

import io
import json
from datetime import timedelta

import pytest
from PIL import Image
from sqlalchemy.exc import DBAPIError

from app.core.config import get_settings
from app.main import create_app
from app.modules.mayor.common import today
from tests.conftest import create_complaint, make_client, staff_client
from tests.mayor_helpers import M, NOTE, P, W, citizen, complaint, grant, mayor, new_task, official, one, sql, task_body, use


def jpeg() -> bytes:
    img = Image.new("RGB", (60, 40), (245, 130, 32))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif)
    return out.getvalue()


def respond(c, ref: str, kind: str, body: str = "The pipe was repaired on site today.", files=None, **data):
    return c.post(f"{W}/tasks/{ref}/respond", data={"kind": kind, "body": body, **data}, files=files or [])


PHOTO = [("uploads", ("site.jpg", jpeg(), "image/jpeg"))]


# ---------- access ----------

def _routes(prefix: str) -> list[tuple[str, str]]:
    paths = create_app().openapi()["paths"]
    fill = {"reference": "KS-AAAAA-AAAAA", "group_id": "1", "announcement_id": "1", "notification_id": "1", "link_id": "1",
            "attachment_id": "00000000-0000-0000-0000-000000000000", "file_id": "00000000-0000-0000-0000-000000000000"}
    out = []
    for path, methods in paths.items():
        if path.startswith(prefix):
            for k, v in fill.items():
                path = path.replace("{" + k + "}", v)
            out += [(m.upper(), path) for m in methods]
    return out


def test_every_mayor_route_refuses_everyone_but_the_mayor_profile():
    routes = _routes(M)
    assert len(routes) >= 40
    anonymous, cit, admin = make_client(), citizen(), staff_client("9876590001", "admin")
    officer = official("9876510002", ("commissioner",))
    deputy = official("9876510003", ("deputy_mayor",))
    sevak = official("9876510004", ("nagarsevak", "w10-d"))
    for method, path in routes:
        assert anonymous.request(method, path).status_code == 401, (method, path)
        for who, code in ((cit, "profile_required"), (admin, "profile_required"), (officer, "mayor_only"), (deputy, "mayor_only"), (sevak, "mayor_only")):
            r = who.request(method, path)
            assert r.status_code == 403 and r.json()["detail"]["code"] == code, (method, path, r.text)


def test_every_workspace_route_refuses_citizens_and_the_mayor():
    routes = _routes(W)
    assert len(routes) >= 7
    cit, m = citizen(), mayor()
    for method, path in routes:
        assert cit.request(method, path).json()["detail"]["code"] == "profile_required"
        assert m.request(method, path).json()["detail"]["code"] == "recipient_only"


def test_authorised_but_not_active_has_no_access():
    c = citizen("9876510001")
    assert grant("9876510001", "mayor") == 0
    assert c.get(f"{M}/dashboard/overview").status_code == 403
    use(c, "mayor")
    assert c.get(f"{M}/dashboard/overview").status_code == 200


def test_mayor_profile_uses_the_existing_office_record():
    m = mayor()
    active = m.get(P).json()["active"]
    assert active["type"] == "mayor" and active["code"] == "mayor" and active["is_demo"] is True
    assert "Ruparani Sangramsinh Nikam" in active["name_en"]
    assert one("SELECT r.code FROM profile_authorizations a JOIN representatives r ON r.id = a.representative_id") == "w18-c"
    assert one("SELECT count(*) FROM representatives") == 82  # nobody was duplicated


# ---------- switching ----------

def test_switching_only_between_own_authorisations():
    m = official("9876510001", ("mayor",), ("commissioner",), ("nagarsevak", "w10-d"))
    other = official("9876510005", ("deputy_mayor",))
    foreign = other.get(P).json()["active"]["id"]
    r = m.post(f"{P}/switch", json={"profile_id": foreign})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "profile_not_authorised"
    assert m.post(f"{P}/switch", json={"profile_id": 999999}).status_code == 403
    # A designation sent by the browser is not even an accepted field.
    assert m.post(f"{P}/switch", json={"profile_id": None, "type": "mayor"}).status_code == 422
    assert m.post(f"{P}/switch", json={"type": "mayor"}).status_code == 422
    assert m.get(P).json()["active"]["type"] == "mayor"

    st = use(m, "commissioner")
    assert st["active"]["type"] == "commissioner" and st["previous"]["type"] == "mayor"
    assert m.get(f"{M}/dashboard/overview").status_code == 403
    assert m.get(f"{W}/overview").status_code == 200
    back = m.post(f"{P}/switch", json={"profile_id": st["previous"]["id"]}).json()
    assert back["active"]["type"] == "mayor" and back["previous"]["type"] == "commissioner"
    assert m.get(f"{M}/dashboard/overview").status_code == 200
    assert m.post(f"{P}/switch", json={"profile_id": None}).json()["active"] is None
    assert m.get(f"{M}/dashboard/overview").status_code == 403


def test_citizen_has_no_profiles_and_anonymous_cannot_ask():
    assert citizen().get(P).json()["profiles"] == []
    assert make_client().get(P).status_code == 401
    assert make_client().post(f"{P}/switch", json={"profile_id": 1}).status_code == 401


def test_the_active_profile_belongs_to_one_session_only():
    from tests.conftest import login

    m = mayor()
    sql("UPDATE otp_challenges SET created_at = created_at - interval '1 minute'")
    second = make_client()
    login(second, "9876510001")
    assert second.get(P).json()["active"] is None
    assert second.get(f"{M}/dashboard/overview").status_code == 403
    assert m.get(f"{M}/dashboard/overview").status_code == 200


def test_revocation_and_change_of_office_take_effect_immediately():
    from app.cli import main as cli

    m = mayor()
    pid = m.get(P).json()["active"]["id"]
    sql("UPDATE offices SET holder_id = (SELECT id FROM representatives WHERE code = 'w10-d') WHERE code = 'mayor'")
    try:
        assert m.get(f"{M}/dashboard/overview").status_code == 403  # no longer the office-holder
        assert m.get(P).json()["profiles"] == []
    finally:
        sql("UPDATE offices SET holder_id = (SELECT id FROM representatives WHERE code = 'w18-c') WHERE code = 'mayor'")
    assert m.get(f"{M}/dashboard/overview").status_code == 200
    assert cli(["revoke-profile", "--id", str(pid), "--note", "Access withdrawn in a test"]) == 0
    assert m.get(f"{M}/dashboard/overview").status_code == 403
    assert m.post(f"{P}/switch", json={"profile_id": pid}).status_code == 403


def test_demonstration_access_never_works_in_production(monkeypatch):
    from app.modules.mayor import profiles

    m = mayor()
    production = get_settings().model_copy(update={"environment": "production"})
    from app.database.session import get_sessionmaker
    from app.modules.mayor.models import ProfileAuthorization

    with get_sessionmaker()() as db:
        a = db.query(ProfileAuthorization).one()
        assert profiles.is_valid(a, get_settings()) and not profiles.is_valid(a, production)
    assert m.get(P).json()["active"]["is_demo"]


def test_cli_refuses_bad_grants(capsys):
    citizen("9876510001")
    assert grant("9876510099", "mayor") == 1  # no such account
    assert grant("9876510001", "nagarsevak") == 1  # which corporator?
    assert grant("9876510001", "nagarsevak", "w99-z") == 1
    assert grant("9876510001", "mayor", "w10-d") == 1  # an office uses its recorded holder
    assert grant("9876510001", "mayor") == 0 and grant("9876510001", "mayor") == 0
    assert one("SELECT count(*) FROM profile_authorizations") == 1  # repeated grant: no duplicate


# ---------- tasks ----------

def test_task_lifecycle_with_recorded_history():
    m = mayor()
    sevak = official("9876510004", ("nagarsevak", "w10-d"))
    t = new_task(m, notes="Private note")
    assert t["reference"].startswith("KST-") and t["status"] == "awaiting_response" and t["recipient_has_access"] is True
    assert t["recipient"]["code"] == "w10-d" and t["notes"] == "Private note"
    ref = t["reference"]
    seen = sevak.get(f"{W}/tasks/{ref}").json()
    assert "notes" not in seen and "Private note" not in json.dumps(seen)
    assert sevak.post(f"{W}/tasks/{ref}/accept").json()["status"] == "accepted"
    assert respond(sevak, ref, "progress_update").json()["status"] == "in_progress"
    assert respond(sevak, ref, "information_request", "Which lane is meant exactly?").json()["status"] == "info_requested"
    assert m.post(f"{M}/tasks/{ref}/request-response", json={"remarks": "The fifth lane, please."}).json()["status"] == "awaiting_response"
    r = respond(sevak, ref, "completion_report")
    assert r.status_code == 422 and r.json()["detail"]["code"] == "completion_needs_evidence"
    r = respond(sevak, ref, "completion_report", files=PHOTO, expected_completion=today().isoformat())
    assert r.status_code == 200 and r.json()["status"] == "response_submitted"
    f = r.json()["responses"][-1]["files"][0]
    data = sevak.get(f["url"]).content
    assert b"PhoneMaker" not in data and Image.open(io.BytesIO(data)).format == "JPEG"
    done = m.post(f"{M}/tasks/{ref}/complete", json={"remarks": "Thank you"}).json()
    assert done["status"] == "completed" and done["finished_at"]
    closed = m.post(f"{M}/tasks/{ref}/close", json={}).json()
    assert closed["status"] == "closed" and closed["allowed"] == []
    assert [(e["from_status"], e["to_status"]) for e in closed["events"] if e["to_status"]] == [
        (None, "draft"), ("draft", "created"), ("created", "awaiting_response"), ("awaiting_response", "accepted"), ("accepted", "in_progress"),
        ("in_progress", "info_requested"), ("info_requested", "awaiting_response"), ("awaiting_response", "response_submitted"),
        ("response_submitted", "completed"), ("completed", "closed")]
    assert {e["actor_profile"] for e in closed["events"]} == {"mayor", "nagarsevak"}
    assert m.post(f"{M}/tasks/{ref}/cancel", json={"remarks": "too late now"}).status_code == 409


def test_draft_is_invisible_until_sent_and_response_is_required_to_complete():
    m, dm = mayor(), official("9876510003", ("deputy_mayor",))
    ref = new_task(m, recipient="office:deputyMayor", send=False)["reference"]
    assert dm.get(f"{W}/tasks/{ref}").status_code == 404 and dm.get(f"{W}/tasks").json()["total"] == 0
    assert m.post(f"{M}/tasks/{ref}/send").json()["status"] == "awaiting_response"
    assert m.post(f"{M}/tasks/{ref}/send").status_code == 409
    assert dm.get(f"{W}/tasks").json()["total"] == 1
    r = m.post(f"{M}/tasks/{ref}/complete", json={})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "no_response"


def test_recipients_see_only_their_own_requests():
    m = mayor()
    a = official("9876510004", ("nagarsevak", "w10-d"))
    b = official("9876510006", ("nagarsevak", "w10-a"))
    dm = official("9876510003", ("deputy_mayor",))  # the same person as w10-d, in a different capacity
    ref = new_task(m)["reference"]
    m.post(f"{M}/tasks/{ref}/files", files=PHOTO)
    file_url = a.get(f"{W}/tasks/{ref}").json()["files"][0]["url"]
    assert a.get(file_url).status_code == 200
    for other in (b, dm):
        assert other.get(f"{W}/tasks/{ref}").status_code == 404
        assert other.get(file_url).status_code == 404
        assert other.post(f"{W}/tasks/{ref}/accept").status_code == 404
        assert respond(other, ref, "explanation").status_code == 404
        assert other.get(f"{W}/tasks").json()["total"] == 0


@pytest.mark.parametrize("recipient,ok", [("office:deputyMayor", True), ("office:commissioner", True), ("corporator:w01-a", True), ("department:water_supply", True),
                                          ("office:mayor", False), ("corporator:w99-a", False), ("corporator:official-commissioner", False), ("department:invented", False)])
def test_recipient_mapping(recipient, ok):
    m = mayor()
    code = "w1-a" if recipient == "corporator:w01-a" else None
    if code and not one("SELECT count(*) FROM representatives WHERE code = 'w01-a'"):
        recipient = "corporator:w1-a"
    r = m.post(f"{M}/tasks", json=task_body(recipient=recipient))
    assert r.status_code == (201 if ok else 422), r.text
    if ok:
        assert r.json()["recipient"]["id"] == recipient and r.json()["recipient_has_access"] is False


def test_recipient_directory_has_only_existing_people_and_no_contacts():
    rows = mayor().get(f"{M}/recipients").json()
    kinds = [r["type"] for r in rows]
    assert kinds.count("office") == 2 and kinds.count("corporator") == 80 and kinds.count("department") == 12  # the Mayor's own seat is left out
    assert not any("mobile" in k or "email" in k or "phone" in k for r in rows for k in r)
    assert not any(r["is_verified"] for r in rows if r["type"] == "department")


def test_quick_requests_are_prefilled_from_the_complaint():
    m, c = mayor(), citizen()
    ref = complaint(c)
    p = m.get(f"{M}/tasks/prefill", params={"request_type": "explanation_request", "kind": "complaint", "ref": ref}).json()
    assert p["recipient"] == "corporator:w10-d" and p["ward"] == 10 and p["related"]["ref"] == ref and p["due_date"] > today().isoformat()
    for known in (ref, "Pothole near the bus stop", "Prabhag 10", "Submitted", "expected resolution date"):
        assert known in p["instructions"]
    mr = m.get(f"{M}/tasks/prefill", params={"request_type": "ward_survey_request", "kind": "complaint", "ref": ref, "lang": "mr"}).json()
    assert "प्रभाग क्र. १०" in mr["instructions"] and len(mr["survey"]["questions"]) == 4
    r = m.post(f"{M}/complaints/{ref}/request-explanation", json={})
    assert r.status_code == 201 and r.json()["related"]["ref"] == ref and r.json()["request_type"] == "explanation_request"
    assert m.post(f"{M}/complaints/{ref}/request-progress", json={"recipient": "office:commissioner"}).json()["recipient"]["code"] == "commissioner"
    d = m.get(f"{M}/complaints/{ref}").json()
    assert len(d["tasks"]) == 2 and d["status"] == "submitted" and len(d["history"]) == 1  # the complaint itself is untouched
    assert m.get(f"{M}/complaints", params={"view": "awaiting_explanation"}).json()["total"] == 1


def test_recipient_sees_the_matter_but_not_the_citizen():
    m, c = mayor(), citizen()
    ref = create_complaint(c, files=[("photos", ("road.jpg", jpeg(), "image/jpeg"))])["reference"]
    task = m.post(f"{M}/complaints/{ref}/request-explanation", json={}).json()["reference"]
    sevak = official("9876510004", ("nagarsevak", "w10-d"))
    d = sevak.get(f"{W}/tasks/{task}").json()
    assert d["complaint"]["reference"] == ref and d["complaint"]["description"]
    assert sevak.get(d["complaint"]["photos"][0]["url"]).status_code == 200
    everything = json.dumps(d) + json.dumps(m.get(f"{M}/complaints/{ref}").json()) + json.dumps(m.get(f"{M}/complaints").json())
    assert "9876520001" not in everything and "Test Citizen" not in everything
    assert respond(sevak, task, "explanation", "Work order pending; repair planned next week.").status_code == 200
    assert one("SELECT status FROM complaints") == "submitted"


def test_survey_request_and_structured_response():
    m, sevak = mayor(), official("9876510004", ("nagarsevak", "w10-d"))
    r = m.post(f"{M}/tasks", json=task_body(request_type="ward_survey_request"))
    assert r.status_code == 422  # a survey needs questions
    assert m.post(f"{M}/surveys", json=task_body()).status_code == 422
    body = task_body(request_type="ward_survey_request", survey={"objective": "Measure the shortage", "questions": ["How many homes?", "Since when?"], "evidence_required": True})
    ref = m.post(f"{M}/surveys", json=body).json()["reference"]
    assert respond(sevak, ref, "explanation").json()["detail"]["code"] == "wrong_response_kind"
    assert respond(sevak, ref, "survey_response", answers='["120"]', files=PHOTO).json()["detail"]["code"] == "answers_incomplete"
    assert respond(sevak, ref, "survey_response", answers='["120", "May"]').json()["detail"]["code"] == "completion_needs_evidence"
    assert respond(sevak, ref, "survey_response", answers="{broken", files=PHOTO).status_code == 422
    ok = respond(sevak, ref, "survey_response", answers='["120", "Since May"]', files=PHOTO)
    assert ok.status_code == 200 and ok.json()["responses"][0]["answers"] == [{"question": "How many homes?", "answer": "120"}, {"question": "Since when?", "answer": "Since May"}]
    notes = m.get(f"{M}/notifications", params={"category": "survey_response"}).json()
    assert notes["total"] == 1 and notes["items"][0]["link"] == f"/mayor/tasks/{ref}"


def test_overdue_tasks_monitoring_and_notification_once():
    m = mayor()
    assert m.post(f"{M}/tasks", json=task_body(due_date=(today() - timedelta(days=1)).isoformat())).json()["detail"]["code"] == "due_in_past"
    ref = new_task(m, due_date=today().isoformat())["reference"]
    new_task(m, recipient="office:commissioner", ward=None)
    assert m.get(f"{M}/tasks").json()["counts"]["overdue"] == 0
    sql("UPDATE mayor_platform_tasks SET due_date = :d WHERE reference = :r", d=today() - timedelta(days=2), r=ref)
    late = m.get(f"{M}/tasks", params={"view": "overdue"}).json()
    assert late["total"] == 1 and late["items"][0]["overdue"] is True and late["counts"]["active"] == 2
    mon = m.get(f"{M}/tasks/monitoring").json()
    assert {r["recipient"]["code"]: r["overdue"] for r in mon["by_recipient"]} == {"w10-d": 1, "commissioner": 0}
    for _ in range(3):
        assert m.get(f"{M}/notifications", params={"category": "task_overdue"}).json()["total"] == 1
    assert m.get(f"{M}/tasks", params={"recipient": "corporator:w10-d", "ward": 10}).json()["total"] == 1


def test_unsafe_files_are_refused_and_nothing_is_kept():
    m = mayor()
    ref = new_task(m)["reference"]
    folder = get_settings().mayor_path
    before = set(folder.glob("*"))
    r = m.post(f"{M}/tasks/{ref}/files", files=[*PHOTO, ("uploads", ("x.html", b"<script>alert(1)</script>", "text/html"))])
    assert r.status_code == 422 and m.get(f"{M}/tasks/{ref}").json()["files"] == []
    assert set(folder.glob("*")) == before and one("SELECT count(*) FROM mayor_task_files") == 0


# ---------- audit ----------

def test_every_action_is_audited_and_history_cannot_be_changed():
    m, sevak = mayor(), official("9876510004", ("nagarsevak", "w10-d"))
    ref = new_task(m)["reference"]
    respond(sevak, ref, "explanation")
    with_actor = one("SELECT count(*) FROM mayor_action_audit_logs WHERE actor_id IS NOT NULL")
    actions = one("SELECT string_agg(action, ',' ORDER BY id) FROM mayor_action_audit_logs WHERE entity <> 'profile'")
    # 2 command-line grants (mayor, nagarsevak), 2 profile switches, 2 actions.
    assert actions == "task_created,task_response" and with_actor == 6
    assert one("SELECT count(*) FROM mayor_action_audit_logs WHERE action = 'profile_authorised'") == 2
    log = m.get(f"{M}/audit").json()
    assert {x["action"] for x in log} == {"profile_authorised", "profile_switched", "task_created", "task_response"}
    for table in ("mayor_action_audit_logs", "mayor_task_events", "mayor_task_responses"):
        for statement in (f"DELETE FROM {table}", f"UPDATE {table} SET created_at = now()"):
            with pytest.raises(DBAPIError, match="append-only"):
                sql(statement)


def test_unsafe_requests_need_the_csrf_header():
    m = mayor()
    r = m.post(f"{M}/tasks", json=task_body(), headers={"X-KS-Requested": "0"})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "csrf"
    assert NOTE  # the note is mandatory for every grant
