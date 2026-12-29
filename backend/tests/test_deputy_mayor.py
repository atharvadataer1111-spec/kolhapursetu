"""Deputy Mayor workspace: access, the shared task records, the recipient workflow, notifications, submissions."""

from datetime import timedelta

from app.modules.mayor.common import today
from tests.conftest import make_client, staff_client
from tests.mayor_helpers import M, W, citizen, complaint, mayor, new_task, official, one
from tests.test_mayor_access_and_tasks import PHOTO, _routes, jpeg

D = "/api/v1/deputy-mayor"
TO_DEPUTY = "office:deputyMayor"


def deputy():
    return official("9876510003", ("deputy_mayor",))


def to_deputy(m, **over) -> dict:
    return new_task(m, recipient=TO_DEPUTY, **over)


def respond(c, ref: str, kind: str, body: str = "Visited the site with the ward engineer today.", files=None, **data):
    return c.post(f"{D}/tasks/{ref}/respond", data={"kind": kind, "body": body, **data}, files=files or [])


def notes(c, base: str = D) -> list[dict]:
    return c.get(f"{base}/notifications").json()["items"]


# ---------- access ----------

def test_every_deputy_route_refuses_everyone_but_the_deputy_mayor_profile():
    routes = _routes(D)
    assert len(routes) >= 25
    anonymous, cit, admin = make_client(), citizen(), staff_client("9876590001", "admin")
    m = mayor()
    officer = official("9876510002", ("commissioner",))
    # w10-d is the person who holds the Deputy Mayor's office: as a Nagarsevak profile that account still has no access.
    sevak = official("9876510004", ("nagarsevak", "w10-d"))
    other = official("9876510006", ("nagarsevak", "w12-a"))
    for method, path in routes:
        assert anonymous.request(method, path).status_code == 401, (method, path)
        for who, code in ((cit, "profile_required"), (admin, "profile_required"), (m, "deputy_only"), (officer, "deputy_only"),
                          (sevak, "deputy_only"), (other, "deputy_only")):
            r = who.request(method, path)
            assert r.status_code == 403 and r.json()["detail"]["code"] == code, (method, path, r.text)


def test_deputy_mayor_cannot_use_mayor_only_routes():
    m, d = mayor(), deputy()
    ref = to_deputy(m)["reference"]
    for method, path, body in (("POST", f"{M}/tasks/{ref}/priority", {"priority": "normal"}), ("POST", f"{M}/tasks/{ref}/cancel", {"remarks": "Not needed now"}),
                               ("POST", f"{M}/tasks/{ref}/complete", {}), ("POST", f"{M}/tasks/{ref}/instruction", {"remarks": "Do it this way"}),
                               ("GET", f"{M}/tasks/{ref}", None), ("POST", f"{M}/tasks", {}), ("GET", f"{M}/notifications", None),
                               ("GET", f"{M}/deputy-submissions", None), ("POST", f"{M}/announcements", {})):
        r = d.request(method, path, json=body)
        assert r.status_code == 403 and r.json()["detail"]["code"] == "mayor_only", (method, path)
    assert one("SELECT priority FROM mayor_platform_tasks") == "normal"
    assert one("SELECT status FROM mayor_platform_tasks") == "awaiting_response"


def test_switching_to_deputy_needs_the_authorisation():
    d = official("9876510003", ("deputy_mayor",), ("nagarsevak", "w12-a"), activate="nagarsevak")
    assert d.get(f"{D}/overview").json()["detail"]["code"] == "deputy_only"
    prof = next(p for p in d.get("/api/v1/profiles").json()["profiles"] if p["type"] == "deputy_mayor")
    assert d.post("/api/v1/profiles/switch", json={"profile_id": prof["id"]}).json()["active"]["type"] == "deputy_mayor"
    o = d.get(f"{D}/overview").json()
    assert o["profile"]["type"] == "deputy_mayor" and o["profile"]["code"] == "deputyMayor" and o["profile"]["is_demo"] is True
    # A citizen cannot switch to that authorisation.
    assert citizen().post("/api/v1/profiles/switch", json={"profile_id": prof["id"]}).status_code == 403


# ---------- one task, two workspaces ----------

def test_mayor_task_appears_in_the_deputy_inbox_with_priority_and_deadline():
    m, d = mayor(), deputy()
    due = (today() + timedelta(days=9)).isoformat()
    sent = to_deputy(m, priority="high", due_date=due, title="Coordinate the ward 10 water review")
    listed = d.get(f"{D}/tasks").json()
    assert [t["reference"] for t in listed["items"]] == [sent["reference"]]
    row = listed["items"][0]
    assert row["priority"] == "high" and row["due_date"] == due and row["status"] == "awaiting_response"
    assert row["instructions"] == "Please check the water line and reply here." and row["acknowledged_at"] is None
    assert listed["counts"]["new"] == 1 and listed["counts"]["high_priority"] == 1 and listed["counts"]["unacknowledged"] == 1
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 1  # the same record, not a copy
    n = notes(d)
    assert [x["category"] for x in n] == ["task_assigned"] and n[0]["params"]["reference"] == sent["reference"]
    assert n[0]["link"] == f"/deputy-mayor/tasks/{sent['reference']}"
    o = d.get(f"{D}/overview").json()
    assert o["counts"]["all"] == 1 and [t["reference"] for t in o["priority_instructions"]] == [sent["reference"]]
    assert [t["reference"] for t in o["upcoming"]] == [sent["reference"]] and o["unread"] == 1
    assert d.get(f"{D}/badges").json()["tasks"] == 1
    # The Mayor's own notification list does not show the Deputy Mayor's notifications.
    assert all(x["category"] != "task_assigned" for x in notes(m, M))


def test_urgent_task_is_announced_as_urgent_and_drafts_stay_invisible():
    m, d = mayor(), deputy()
    draft = to_deputy(m, send=False)["reference"]
    urgent = to_deputy(m, priority="urgent")["reference"]
    assert [t["reference"] for t in d.get(f"{D}/tasks").json()["items"]] == [urgent]
    assert d.get(f"{D}/tasks/{draft}").status_code == 404
    assert [(x["category"], x["priority"]) for x in notes(d)] == [("task_urgent", "urgent")]


def test_tasks_for_other_recipients_are_not_visible():
    m, d = mayor(), deputy()
    other = new_task(m, recipient="office:commissioner")["reference"]
    sevak = new_task(m, recipient="corporator:w10-d")["reference"]  # the same person, but in the Nagarsevak capacity
    assert d.get(f"{D}/tasks").json()["items"] == []
    for ref in (other, sevak):
        assert d.get(f"{D}/tasks/{ref}").status_code == 404
        assert d.post(f"{D}/tasks/{ref}/accept").status_code == 404
        assert respond(d, ref, "progress_update").status_code == 404


def test_full_workflow_between_mayor_and_deputy_on_the_same_record():
    m, d = mayor(), deputy()
    ref = to_deputy(m, priority="important")["reference"]

    ack = d.post(f"{D}/tasks/{ref}/acknowledge").json()
    assert ack["acknowledged_at"] and ack["status"] == "awaiting_response" and ack["events"][-1]["kind"] == "acknowledged"
    assert d.post(f"{D}/tasks/{ref}/acknowledge").json()["detail"]["code"] == "already_acknowledged"
    assert m.get(f"{M}/tasks/{ref}").json()["acknowledged_at"] == ack["acknowledged_at"]

    assert d.post(f"{D}/tasks/{ref}/accept").json()["status"] == "accepted"
    assert d.post(f"{D}/tasks/{ref}/start").json()["status"] == "in_progress"
    assert d.post(f"{D}/tasks/{ref}/start").json()["detail"]["code"] == "invalid_transition"

    r = respond(d, ref, "progress_update", files=PHOTO)
    assert r.status_code == 200 and r.json()["status"] == "in_progress" and len(r.json()["responses"][-1]["files"]) == 1
    photo = r.json()["responses"][-1]["files"][0]["url"]
    assert photo.startswith(f"{D}/tasks/{ref}/files/") and d.get(photo).status_code == 200
    obs = respond(d, ref, "observation", body="The main line leaks at two joints; the side lanes are dry.").json()
    assert obs["status"] == "in_progress" and obs["events"][-1]["details"]["kind"] == "observation"

    assert respond(d, ref, "information_request", body="Should the side lanes be included in this review?").json()["status"] == "info_requested"
    mayor_notes = notes(m, M)
    assert {x["params"]["kind"] for x in mayor_notes if x["category"] == "task_response"} == {"progress_update", "observation", "information_request"}
    assert m.post(f"{M}/tasks/{ref}/request-response", json={"remarks": "Yes, include the side lanes as well."}).json()["status"] == "awaiting_response"
    assert notes(d)[0]["category"] == "task_answer" and notes(d)[0]["params"]["remarks"] == "Yes, include the side lanes as well."

    bad = respond(d, ref, "completion_report", body="All joints were repaired and checked.")
    assert bad.status_code == 422 and bad.json()["detail"]["code"] == "completion_needs_evidence"
    assert respond(d, ref, "completion_report", body="All joints were repaired and checked.", files=PHOTO).json()["status"] == "response_submitted"

    seen = m.get(f"{M}/tasks/{ref}").json()  # the Mayor reads the same task
    assert [x["kind"] for x in seen["responses"]] == ["progress_update", "observation", "information_request", "completion_report"]
    assert all(x["profile"] == "deputy_mayor" for x in seen["responses"])

    assert m.post(f"{M}/tasks/{ref}/request-response", json={"remarks": "Please add the photo of the repaired joint."}).json()["status"] == "awaiting_response"
    assert notes(d)[0]["category"] == "task_returned"
    assert respond(d, ref, "explanation", body="The repaired joint photo is attached here.", files=[("uploads", ("joint.jpg", jpeg(), "image/jpeg"))]).status_code == 200
    assert m.post(f"{M}/tasks/{ref}/complete", json={"remarks": "Thank you, reviewed."}).json()["status"] == "completed"
    assert notes(d)[0]["category"] == "task_reviewed" and notes(d)[0]["params"]["status"] == "completed"
    after = respond(d, ref, "observation", body="One more note after completion.")
    assert after.status_code == 409
    done = d.get(f"{D}/tasks", params={"view": "completed"}).json()
    assert [t["reference"] for t in done["items"]] == [ref]
    # Every step is in the one append-only history, with who did it.
    events = d.get(f"{D}/tasks/{ref}").json()["events"]
    assert {e["actor_profile"] for e in events} == {"mayor", "deputy_mayor"}
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 1


def test_deputy_cannot_change_priority_and_sees_the_mayors_change():
    m, d = mayor(), deputy()
    ref = to_deputy(m)["reference"]
    # The respond form has no priority field: an extra field is ignored, the priority stays.
    respond(d, ref, "progress_update", priority="low")
    assert one("SELECT priority FROM mayor_platform_tasks") == "normal"
    t = m.post(f"{M}/tasks/{ref}/priority", json={"priority": "urgent", "remarks": "Monsoon is close."}).json()
    assert t["priority"] == "urgent" and t["events"][-1]["kind"] == "priority" and t["events"][-1]["details"] == {"from": "normal", "to": "urgent"}
    assert m.post(f"{M}/tasks/{ref}/priority", json={"priority": "urgent"}).status_code == 409
    assert notes(d)[0]["category"] == "task_urgent"
    assert d.get(f"{D}/tasks/{ref}").json()["priority"] == "urgent"


def test_instruction_and_files_from_the_mayor_reach_the_deputy():
    m, d = mayor(), deputy()
    ref = to_deputy(m)["reference"]
    t = m.post(f"{M}/tasks/{ref}/instruction", json={"remarks": "Also meet the residents' association."}).json()
    assert t["events"][-1]["kind"] == "note"
    assert d.get(f"{D}/tasks/{ref}").json()["events"][-1]["remarks"] == "Also meet the residents' association."
    assert notes(d)[0]["category"] == "task_instruction"
    m.post(f"{M}/tasks/{ref}/files", files=PHOTO)
    assert notes(d)[0]["category"] == "task_instruction" and notes(d)[0]["params"]["files"] == 1
    url = d.get(f"{D}/tasks/{ref}").json()["files"][0]["url"]
    assert url.startswith(f"{D}/tasks/{ref}/files/") and d.get(url).status_code == 200


def test_extension_request_and_the_mayors_decision():
    m, d = mayor(), deputy()
    due = today() + timedelta(days=3)
    ref = to_deputy(m, due_date=due.isoformat())["reference"]
    assert respond(d, ref, "extension_request", body="The contractor needs one more week.").json()["detail"]["code"] == "extension_needs_date"
    early = respond(d, ref, "extension_request", body="The contractor needs one more week.", expected_completion=due.isoformat())
    assert early.json()["detail"]["code"] == "extension_not_later"
    asked = (due + timedelta(days=7)).isoformat()
    r = respond(d, ref, "extension_request", body="The contractor needs one more week.", expected_completion=asked)
    assert r.status_code == 200 and r.json()["status"] == "awaiting_response" and r.json()["due_date"] == due.isoformat()
    assert r.json()["pending_extension"]["requested_date"] == asked
    again = respond(d, ref, "extension_request", body="Asking a second time.", expected_completion=asked)
    assert again.json()["detail"]["code"] == "extension_pending"
    assert m.get(f"{M}/tasks/{ref}").json()["pending_extension"]["reason"] == "The contractor needs one more week."
    ok = m.post(f"{M}/tasks/{ref}/extension", json={"approve": True, "remarks": "Approved for one week."}).json()
    assert ok["due_date"] == asked and ok["pending_extension"] is None and ok["events"][-1]["details"]["decision"] == "approved"
    assert m.post(f"{M}/tasks/{ref}/extension", json={"approve": False, "remarks": "No open request."}).json()["detail"]["code"] == "no_extension_request"
    assert notes(d)[0]["category"] == "extension_decision" and notes(d)[0]["params"]["due"] == asked


def test_deadline_and_notification_reading_stay_in_the_deputy_workspace():
    m, d = mayor(), deputy()
    to_deputy(m, due_date=(today() + timedelta(days=1)).isoformat())
    d.get(f"{D}/notifications")
    cats = [x["category"] for x in notes(d)]
    assert cats.count("task_deadline") == 1 and "task_assigned" in cats  # announced once, however often the page is opened
    mayor_unread = m.get(f"{M}/notifications").json()["unread"]
    mayor_id = m.get(f"{M}/notifications").json()["items"][0]["id"] if mayor_unread else None
    assert d.post(f"{D}/notifications/read-all").json()["updated"] == 2
    assert d.get(f"{D}/notifications").json()["unread"] == 0
    assert m.get(f"{M}/notifications").json()["unread"] == mayor_unread  # the Mayor's stay unread
    if mayor_id:
        assert d.patch(f"{D}/notifications/{mayor_id}/read").json()["updated"] == 0


# ---------- records and submissions ----------

def test_complaint_view_keeps_the_mayors_private_notes_and_other_tasks_out():
    m, d, cit = mayor(), deputy(), citizen()
    ref = complaint(cit, files=[("photos", ("p.jpg", jpeg(), "image/jpeg"))])
    assert m.post(f"{M}/complaints/{ref}/priority", json={"priority": "high"}).status_code == 200
    new_task(m, recipient="office:commissioner", related={"kind": "complaint", "ref": ref})
    mine = to_deputy(m, related={"kind": "complaint", "ref": ref})["reference"]
    c = d.get(f"{D}/complaints/{ref}").json()
    assert "actions" not in c and c["review"]["note"] is None and c["priority"] == "high"
    assert [t["reference"] for t in c["tasks"]] == [mine] and c["other_tasks"] == 1
    assert c["attachments"][0]["url"].startswith(f"{D}/complaints/{ref}/attachments/") and d.get(c["attachments"][0]["url"]).status_code == 200
    assert d.get(f"{D}/complaints", params={"view": "linked"}).json()["total"] == 1
    s = d.get(f"{D}/complaints/summary").json()
    assert s["total"] == 1 and s["linked"] == 1 and s["unresolved"] == 1 and s["important"] == 1 and len(s["by_prabhag"]) >= 1
    task = d.get(f"{D}/tasks/{mine}").json()
    assert task["complaint"]["reference"] == ref and "citizen" not in str(task["complaint"]).lower()
    assert d.get(task["complaint"]["photos"][0]["url"]).status_code == 200


def test_submissions_go_to_the_mayor_and_decide_nothing():
    m, d, cit = mayor(), deputy(), citizen()
    ref = complaint(cit)
    body = {"kind": "priority_request", "related": {"kind": "complaint", "ref": ref}, "body": "Residents report this every monsoon; please consider it."}
    x = d.post(f"{D}/submissions", json=body)
    assert x.status_code == 201 and x.json()["status"] == "submitted" and x.json()["related"]["ref"] == ref
    assert d.post(f"{D}/submissions", json={**body, "kind": "feasibility_request"}).status_code == 422
    assert d.post(f"{D}/submissions", json={**body, "related": {"kind": "complaint", "ref": "KS-AAAAA-AAAAA"}}).status_code == 422
    assert d.post(f"{D}/submissions", json={**body, "status": "reviewed"}).status_code == 422
    assert one("SELECT count(*) FROM mayor_complaint_marks") == 0  # asking for priority does not set it
    n = [y for y in notes(m, M) if y["category"] == "deputy_submission"]
    assert len(n) == 1 and n[0]["priority"] == "important" and n[0]["link"] == "/mayor/deputy-submissions"
    listed = m.get(f"{M}/deputy-submissions").json()
    assert listed["pending"] == 1 and listed["items"][0]["body"] == body["body"]
    assert d.get(f"{D}/complaints/{ref}").json()["submissions"][0]["id"] == x.json()["id"]
    rv = m.post(f"{M}/deputy-submissions/{x.json()['id']}/review", json={"reply": "Noted; I will ask the Commissioner."})
    assert rv.json()["status"] == "reviewed" and rv.json()["body"] == body["body"]
    assert m.post(f"{M}/deputy-submissions/{x.json()['id']}/review", json={"reply": "Again."}).status_code == 409
    assert notes(d)[0]["category"] == "task_reviewed" and notes(d)[0]["params"]["submission"] == x.json()["id"]
    assert d.get(f"{D}/submissions").json()["items"][0]["mayor_reply"] == "Noted; I will ask the Commissioner."
    assert citizen("9876520002").get(f"{D}/submissions").status_code == 403


def test_ideas_and_jan_awaaz_are_readable_without_mayor_marks():
    m, d = mayor(), deputy()
    assert d.get(f"{D}/ideas").status_code == 200
    j = d.get(f"{D}/jan-awaaz/issues").json()
    assert "vimp" in j["counts"] and d.get(f"{D}/jan-awaaz/priority").status_code == 200
    assert d.get(f"{D}/ideas/KS-AAAAA-AAAAA").status_code == 404
    # The recipient workspace still works for the Deputy Mayor's profile too, on the same records.
    ref = to_deputy(m)["reference"]
    assert d.get(f"{W}/tasks/{ref}").json()["reference"] == ref
