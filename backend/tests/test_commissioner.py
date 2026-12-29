"""Commissioner workspace: access, the leadership inbox (Mayor and Deputy Mayor), departmental tasks linked to them,
the department desk's answers, sender rules, privacy of the records, submissions, funds and reports."""

from datetime import timedelta

from app.cli import main as cli
from app.modules.mayor.common import today
from tests.conftest import make_client, register, staff_client
from tests.mayor_helpers import M, NOTE, W, citizen, complaint, mayor, new_task, official, one, set_status, sql, use
from tests.test_mayor_access_and_tasks import PHOTO, _routes

C = "/api/v1/commissioner"
D = "/api/v1/deputy-mayor"
TO_C = "office:commissioner"
WATER = "department:water_supply"


def commissioner():
    return official("9876510002", ("commissioner",))


def deputy():
    return official("9876510003", ("deputy_mayor",))


def desk(mobile: str = "9876510007", department: str = "water_supply"):
    """A department desk: demonstration access for a department, granted by the CLI like every other profile."""
    c = make_client()
    register(c, mobile, name="Demonstration Access")
    assert cli(["authorize-profile", "--mobile", mobile, "--profile", "department", "--department", department, "--note", NOTE]) == 0
    use(c, "department")
    return c


def dept_task(c, **over) -> dict:
    body = {"request_type": "water_supply_work", "title": "Inspect the Rankala water line", "recipient": WATER,
            "instructions": "Inspect the reported leak and send a report with photos.", "ward": 10, **over}
    r = c.post(f"{C}/tasks", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def deputy_send(d, **over) -> dict:
    body = {"request_type": "platform_task", "title": "Coordinate the ward 10 drainage review", "recipient": TO_C,
            "instructions": "Please coordinate the departments on the drainage review.", **over}
    r = d.post(f"{D}/sent/tasks", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def notes(c, base: str = C) -> list[dict]:
    return c.get(f"{base}/notifications").json()["items"]


def respond(c, base: str, ref: str, kind: str, body: str = "Inspected the site with the ward engineer today.", files=None, **data):
    return c.post(f"{base}/tasks/{ref}/respond", data={"kind": kind, "body": body, **data}, files=files or [])


# ---------- access ----------

def test_every_commissioner_route_refuses_everyone_but_the_commissioner_profile():
    routes = [(m, p.replace("{code}", "water_supply")) for m, p in _routes(C)]
    assert len(routes) >= 45
    anonymous, cit, admin = make_client(), citizen(), staff_client("9876590001", "admin")
    m, d, w = mayor(), deputy(), desk()
    sevak = official("9876510004", ("nagarsevak", "w12-a"))
    for method, path in routes:
        assert anonymous.request(method, path).status_code == 401, (method, path)
        for who, code in ((cit, "profile_required"), (admin, "profile_required"), (m, "commissioner_only"), (d, "commissioner_only"),
                          (sevak, "commissioner_only"), (w, "commissioner_only")):
            r = who.request(method, path)
            assert r.status_code == 403 and r.json()["detail"]["code"] == code, (method, path, r.text)


def test_commissioner_cannot_use_mayor_or_deputy_routes():
    m, c = mayor(), commissioner()
    ref = new_task(m, recipient=TO_C)["reference"]
    for method, path, body in (("POST", f"{M}/tasks/{ref}/priority", {"priority": "urgent"}), ("POST", f"{M}/tasks/{ref}/cancel", {"remarks": "Not needed"}),
                               ("POST", f"{M}/tasks/{ref}/complete", {}), ("GET", f"{M}/tasks/{ref}", None), ("POST", f"{M}/announcements", {}),
                               ("GET", f"{M}/deputy-submissions", None), ("POST", f"{M}/tasks", {})):
        r = c.request(method, path, json=body)
        assert r.status_code == 403 and r.json()["detail"]["code"] == "mayor_only", (method, path)
    for method, path in (("GET", f"{D}/overview"), ("GET", f"{D}/sent/tasks"), ("POST", f"{D}/sent/tasks")):
        assert c.request(method, path, json={}).json()["detail"]["code"] == "deputy_only"
    # The Commissioner's sender routes do not reach the Mayor's task either: it answers as unknown, and nothing changes.
    for method, path, body in (("GET", f"{C}/tasks/{ref}", None), ("POST", f"{C}/tasks/{ref}/priority", {"priority": "urgent"}),
                               ("POST", f"{C}/tasks/{ref}/cancel", {"remarks": "Cancelled by someone else"}),
                               ("POST", f"{C}/tasks/{ref}/escalate", {"remarks": "Raise it please"})):
        assert c.request(method, path, json=body).status_code == 404, (method, path)
    assert one("SELECT priority FROM mayor_platform_tasks") == "normal" and one("SELECT status FROM mayor_platform_tasks") == "awaiting_response"


def test_switching_to_commissioner_needs_the_authorisation():
    c = official("9876510002", ("commissioner",), ("nagarsevak", "w12-a"), activate="nagarsevak")
    assert c.get(f"{C}/overview").json()["detail"]["code"] == "commissioner_only"
    use(c, "commissioner")
    o = c.get(f"{C}/overview").json()
    assert o["profile"]["type"] == "commissioner" and o["profile"]["code"] == "commissioner" and o["profile"]["is_demo"] is True
    prof = next(p for p in c.get("/api/v1/profiles").json()["profiles"] if p["type"] == "commissioner")
    assert citizen().post("/api/v1/profiles/switch", json={"profile_id": prof["id"]}).status_code == 403


# ---------- the leadership inbox: the same records the Mayor and the Deputy Mayor sent ----------

def test_mayor_and_deputy_tasks_reach_the_commissioner_inbox_with_their_sender():
    m, d, c = mayor(), deputy(), commissioner()
    due = (today() + timedelta(days=6)).isoformat()
    from_m = new_task(m, recipient=TO_C, priority="high", due_date=due, title="Review the water supply complaints")["reference"]
    from_d = deputy_send(d, priority="important")["reference"]
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 2  # the records themselves, not copies
    listed = c.get(f"{C}/leadership/tasks").json()
    rows = {t["reference"]: t for t in listed["items"]}
    assert set(rows) == {from_m, from_d}
    assert rows[from_m]["sender"]["profile"] == "mayor" and rows[from_m]["priority"] == "high" and rows[from_m]["due_date"] == due
    assert rows[from_d]["sender"]["profile"] == "deputy_mayor" and rows[from_d]["sender"]["code"] == "deputyMayor"
    assert listed["counts"]["from_mayor"] == 1 and listed["counts"]["from_deputy"] == 1 and listed["counts"]["unacknowledged"] == 2
    assert [t["reference"] for t in c.get(f"{C}/leadership/tasks", params={"sender": "deputy_mayor"}).json()["items"]] == [from_d]
    n = {x["params"]["reference"]: x for x in notes(c)}
    assert n[from_m]["link"] == f"/commissioner/leadership/{from_m}" and n[from_d]["link"] == f"/commissioner/leadership/{from_d}"
    # The Mayor's own lists show only the Mayor's tasks; the Deputy Mayor's sent list only the Deputy Mayor's.
    assert [t["reference"] for t in m.get(f"{M}/tasks").json()["items"]] == [from_m]
    assert m.get(f"{M}/tasks/{from_d}").status_code == 404
    assert [t["reference"] for t in d.get(f"{D}/sent/tasks").json()["items"]] == [from_d]
    assert d.get(f"{D}/sent/tasks/{from_m}").status_code == 404


def test_deputy_mayor_may_address_only_the_commissioner():
    d = deputy()
    for over, code in (({"recipient": "corporator:w10-d"}, "recipient_not_allowed"), ({"recipient": WATER}, "recipient_not_allowed"),
                       ({"recipient": "office:deputyMayor"}, "recipient_not_allowed"), ({"request_type": "water_supply_work"}, "request_type_not_allowed")):
        body = {"request_type": "platform_task", "title": "Coordinate the review", "recipient": TO_C,
                "instructions": "Please coordinate the departments on this.", **over}
        r = d.post(f"{D}/sent/tasks", json=body)
        assert r.status_code == 422 and r.json()["detail"]["code"] == code, (over, r.text)
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 0
    assert d.get(f"{D}/sent/tasks/prefill", params={"request_type": "platform_task"}).json()["recipient"] == TO_C
    assert d.get(f"{D}/sent/tasks/prefill", params={"request_type": "ward_survey_request"}).json()["detail"]["code"] == "request_type_not_allowed"
    # The form's list of recipients holds only the Commissioner's office, and only the Deputy Mayor profile reads it.
    assert [r["id"] for r in d.get(f"{D}/sent/recipients").json()] == [TO_C]
    for who in (mayor(), commissioner(), citizen()):
        assert who.get(f"{D}/sent/recipients").status_code == 403


def test_commissioner_may_address_only_departments_with_commissioner_task_types():
    c = commissioner()
    for over, code in (({"recipient": "office:deputyMayor"}, "recipient_not_allowed"), ({"recipient": "corporator:w10-d"}, "recipient_not_allowed"),
                       ({"request_type": "explanation_request"}, "request_type_not_allowed"), ({"request_type": "platform_task"}, "request_type_not_allowed")):
        body = {"request_type": "field_inspection", "title": "Inspect the drain", "recipient": "department:drainage_sewerage",
                "instructions": "Inspect the blocked drain and report.", **over}
        r = c.post(f"{C}/tasks", json=body)
        assert r.status_code == 422 and r.json()["detail"]["code"] == code, (over, r.text)
    assert c.post(f"{C}/tasks", json={"request_type": "field_inspection", "title": "Inspect the drain", "recipient": "office:mayor",
                                      "instructions": "Inspect the blocked drain and report."}).status_code == 422
    recips = c.get(f"{C}/recipients").json()
    assert recips and all(r["type"] == "department" for r in recips) and len(recips) == 12
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 0


# ---------- the full chain: Mayor -> Commissioner -> department -> Commissioner -> Mayor ----------

def test_leadership_task_delegated_to_a_department_keeps_its_history():
    m, c, w = mayor(), commissioner(), desk()
    due = (today() + timedelta(days=8)).isoformat()
    parent = new_task(m, recipient=TO_C, priority="high", due_date=due, title="Water supply complaints in Prabhag 10")["reference"]
    assert c.post(f"{C}/leadership/tasks/{parent}/acknowledge").json()["acknowledged_at"] is not None
    assert c.post(f"{C}/leadership/tasks/{parent}/accept").json()["status"] == "accepted"
    assert c.post(f"{C}/leadership/tasks/{parent}/start").json()["status"] == "in_progress"

    body = {"request_type": "water_supply_work", "title": "Inspect the Prabhag 10 water line", "recipient": WATER,
            "instructions": "Inspect the water line named in the Mayor's task and report.", "ward": 10, "priority": "high"}
    child = c.post(f"{C}/leadership/tasks/{parent}/delegate", json=body)
    assert child.status_code == 201, child.text
    child = child.json()
    cref = child["reference"]
    assert child["sender"]["profile"] == "commissioner" and child["parent"]["reference"] == parent and child["status"] == "awaiting_response"
    # The leadership task: sender, priority and due date exactly as the Mayor sent them; the link is recorded in its history.
    p = c.get(f"{C}/leadership/tasks/{parent}").json()
    assert p["sender"]["profile"] == "mayor" and p["priority"] == "high" and p["due_date"] == due and p["status"] == "in_progress"
    assert [e["kind"] for e in p["events"]][-1] == "delegated" and p["events"][-1]["details"]["child"] == cref
    assert [x["reference"] for x in p["children"]] == [cref]
    # The Mayor sees the linked task's progress, but cannot open it.
    mp = m.get(f"{M}/tasks/{parent}").json()
    assert [x["reference"] for x in mp["children"]] == [cref]
    assert m.get(f"{M}/tasks/{cref}").status_code == 404 and cref not in [t["reference"] for t in m.get(f"{M}/tasks").json()["items"]]

    # The department desk receives it in its workspace.
    assert [t["reference"] for t in w.get(f"{W}/tasks").json()["items"]] == [cref]
    assert w.get(f"{W}/tasks/{parent}").status_code == 404  # the leadership task is not the department's
    assert w.post(f"{W}/tasks/{cref}/accept").json()["status"] == "accepted"
    assert respond(w, W, cref, "completion_report").json()["detail"]["code"] == "completion_needs_evidence"
    r = respond(w, W, cref, "completion_report", body="Repaired the joint; photos of the work attached.", files=PHOTO)
    assert r.status_code == 200 and r.json()["status"] == "response_submitted", r.text
    n = [x for x in notes(c) if x["category"] == "task_response"]
    assert n and n[0]["link"] == f"/commissioner/tasks/{cref}"
    assert all(x["category"] != "task_response" or x["params"].get("reference") != cref for x in notes(m, M))  # not the Mayor's notification

    # The Commissioner reviews: returns it once for clarification, then completes it.
    sent = c.get(f"{C}/tasks/{cref}").json()
    assert sent["responses"][0]["kind"] == "completion_report" and sent["responses"][0]["files"]
    f = sent["responses"][0]["files"][0]
    assert f["url"].startswith(f"/api/v1/commissioner/tasks/{cref}/files/")
    assert c.get(f["url"]).status_code == 200
    assert m.get(f"{M}/tasks/{cref}/files/{f['id']}").status_code == 404  # no other workspace reaches the file
    assert c.post(f"{C}/tasks/{cref}/request-response", json={"remarks": "Please add the meter reading."}).json()["status"] == "awaiting_response"
    assert respond(w, W, cref, "completion_report", body="Meter reading after the repair: normal pressure.", files=PHOTO).status_code == 200
    done = c.post(f"{C}/tasks/{cref}/complete", json={"remarks": "Verified on the platform."}).json()
    assert done["status"] == "completed", done
    kinds = [e["kind"] for e in done["events"]]
    assert kinds[:3] == ["created", "status", "status"] and "response" in kinds and kinds[-1] == "status"
    # The Commissioner reports back to the Mayor on the leadership task.
    out = c.post(f"{C}/leadership/tasks/{parent}/respond", data={"kind": "completion_report", "body": "The department repaired the line; report attached."},
                 files=PHOTO)
    assert out.status_code == 200 and out.json()["status"] == "response_submitted", out.text
    mn = [x for x in notes(m, M) if x["category"] == "task_response"]
    assert mn and mn[0]["link"] == f"/mayor/tasks/{parent}"
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 2
    assert one("SELECT count(*) FROM mayor_task_events WHERE task_id = (SELECT id FROM mayor_platform_tasks WHERE reference = :r)", r=parent) >= 6


def test_delegation_needs_an_open_task_addressed_to_the_commissioner():
    m, c = mayor(), commissioner()
    other = new_task(m, recipient="office:deputyMayor")["reference"]
    body = {"request_type": "field_inspection", "title": "Inspect the site", "recipient": WATER, "instructions": "Inspect and report back please."}
    assert c.post(f"{C}/leadership/tasks/{other}/delegate", json=body).status_code == 404
    mine = new_task(m, recipient=TO_C)["reference"]
    assert c.post(f"{C}/leadership/tasks/{mine}/delegate", json={**body, "send": False}).status_code == 422
    m.post(f"{M}/tasks/{mine}/cancel", json={"remarks": "No longer needed"})
    assert c.post(f"{C}/leadership/tasks/{mine}/delegate", json=body).json()["detail"]["code"] == "task_not_active"
    assert one("SELECT count(*) FROM mayor_platform_tasks") == 2


def test_extension_and_escalation_of_departmental_tasks():
    c, w = commissioner(), desk()
    due = (today() + timedelta(days=3)).isoformat()
    ref = dept_task(c, due_date=due)["reference"]
    assert c.post(f"{C}/tasks/{ref}/escalate", json={"remarks": "Raise it please"}).json()["detail"]["code"] == "not_overdue"
    sql("UPDATE mayor_platform_tasks SET due_date = :d WHERE reference = :r", d=today() - timedelta(days=2), r=ref)
    up = c.post(f"{C}/tasks/{ref}/escalate", json={"remarks": "Overdue for two days"}).json()
    assert up["priority"] == "important" and up["events"][-1]["kind"] == "escalated" and up["due_date"] == (today() - timedelta(days=2)).isoformat()
    n = [x for x in w.get(f"{W}/tasks").json()["items"] if x["reference"] == ref]
    assert n and n[0]["priority"] == "important"
    # A department cannot change the priority, and cannot reach the sender's routes.
    assert w.post(f"{C}/tasks/{ref}/priority", json={"priority": "normal"}).json()["detail"]["code"] == "commissioner_only"
    home = c.get(f"{C}/overview").json()
    assert home["workload"]["overdue_department"] == 1
    assert any(a["reason"] == "overdue_department" and a["reference"] == ref for a in home["attention"])


def test_commissioner_cannot_send_unless_authorised_and_desks_never_see_other_departments():
    c, w = commissioner(), desk()
    roads = dept_task(c, recipient="department:public_works_roads", request_type="road_repair", title="Repair the pothole at Mahadwar Road")["reference"]
    assert w.get(f"{W}/tasks/{roads}").status_code == 404 and w.get(f"{W}/tasks").json()["items"] == []
    # Revoking the Commissioner's authorisation closes the workspace at the next request.
    sql("UPDATE profile_authorizations SET revoked_at = now() WHERE profile_type = 'commissioner'")
    assert c.get(f"{C}/overview").status_code == 403


def test_demonstration_desk_is_labelled_audited_limited_and_revocable():
    w = desk()
    me = w.get("/api/v1/profiles").json()
    assert [p["type"] for p in me["profiles"]] == ["department"]  # nothing else: no Mayor, Deputy or Commissioner profile
    p = me["active"]
    assert p["name_en"] == "Demonstration Department Desk – Water Supply" and p["name_mr"] == "प्रात्यक्षिक विभाग डेस्क – पाणीपुरवठा"
    assert p["is_demo"] is True and p["department"] == {"code": "water_supply", "is_verified": False}
    # The grant is in the audit log, written by the command line.
    row = one("SELECT action || ' ' || (after->>'via') FROM mayor_action_audit_logs WHERE action = 'profile_authorised' AND profile_type = 'department'")
    assert row == "profile_authorised command line"
    # Only its own task inbox: no complaint lists, no other workspace.
    for path in (f"{C}/overview", f"{C}/complaints", f"{M}/tasks", f"{D}/overview", f"{M}/complaints"):
        assert w.get(path).status_code == 403, path
    assert w.get(f"{W}/tasks").status_code == 200
    # Revoking it (the documented command) closes the desk at the next request, and is audited too.
    assert cli(["revoke-profile", "--id", str(p["id"]), "--note", "Demonstration finished, desk withdrawn"]) == 0
    assert w.get(f"{W}/tasks").status_code == 403
    assert one("SELECT count(*) FROM mayor_action_audit_logs WHERE action = 'profile_revoked' AND entity_ref = :r", r=str(p["id"])) == 1


# ---------- departments ----------

def test_departments_are_counted_from_real_tasks_and_labelled_proposed():
    m, c = mayor(), commissioner()
    desk()
    mine = dept_task(c)["reference"]
    theirs = new_task(m, recipient=WATER, title="Mayor's own request to water supply")["reference"]
    rows = {d["code"]: d for d in c.get(f"{C}/departments").json()}
    assert len(rows) == 12 and all(d["is_verified"] is False for d in rows.values())
    w = rows["water_supply"]
    assert w["counts"]["assigned"] == 2 and w["counts"]["new"] == 2 and w["desks"] == 1
    assert rows["public_health"]["counts"]["assigned"] == 0 and rows["public_health"]["desks"] == 0
    detail = c.get(f"{C}/departments/water_supply").json()
    open_rows = {t["reference"]: t["openable"] for t in detail["tasks"]["active"]}
    assert open_rows == {mine: True, theirs: False}
    assert c.get(f"{C}/departments/not_a_department").status_code == 404


# ---------- complaints and civic records: read, with the Mayor's private notes left out ----------

def test_complaint_detail_hides_the_mayors_notes_and_citizen_contact():
    m, c = mayor(), commissioner()
    cit = citizen()
    ref, done = complaint(cit), complaint(cit, title="Streetlight not working near the bus stop")
    set_status(done, "under_review", "resolved")
    r = m.post(f"{M}/complaints/{done}/review", json={"review_status": "reviewed", "note": "Private note of the Mayor"})
    assert r.status_code == 200, r.text
    assert m.post(f"{M}/complaints/{ref}/priority", json={"priority": "high"}).status_code == 200
    listed = c.get(f"{C}/complaints").json()
    assert {x["reference"] for x in listed["items"]} == {ref, done}
    d = c.get(f"{C}/complaints/{done}").json()
    assert d["review"]["note"] is None and d["review"]["status"] == "reviewed" and "actions" not in d
    assert d["resolution"] is not None and d["resolution"]["evidence"] == []
    for x in (d, c.get(f"{C}/complaints/{ref}").json()):
        text = str(x)
        assert "Private note of the Mayor" not in text and "9876520001" not in text
        for a in x["attachments"]:
            assert a["url"].startswith(f"/api/v1/commissioner/complaints/{x['reference']}/attachments/")
    home = c.get(f"{C}/overview").json()
    assert home["complaints"]["total"] == 2 and home["complaints"]["high_priority"] == 1 and home["complaints"]["resolved"] == 1
    assert any(a["kind"] == "complaint" and a["reference"] == ref for a in home["attention"])
    # Nothing on the complaint changed.
    assert one("SELECT status FROM complaints WHERE reference = :r", r=ref) == "submitted"
    # Acting on it is a departmental task linked to the complaint.
    pre = c.get(f"{C}/tasks/prefill", params={"request_type": "complaint_investigation", "kind": "complaint", "ref": ref}).json()
    assert pre["recipient"].startswith("department:")
    t = dept_task(c, request_type="complaint_investigation", recipient=pre["recipient"], related={"kind": "complaint", "ref": ref})
    assert c.get(f"{C}/complaints/{ref}").json()["tasks"][0]["reference"] == t["reference"]
    assert m.get(f"{M}/complaints/{ref}").json()["tasks"] == []  # the Mayor's view lists the Mayor's own tasks


def test_ideas_and_jan_awaaz_load_and_vimp_is_the_real_count():
    c = commissioner()
    for path in ("ideas", "jan-awaaz/issues", "jan-awaaz/priority", "complaints/recurring", "complaints/by-prabhag"):
        assert c.get(f"{C}/{path}").status_code == 200, path
    o = c.get(f"{C}/overview").json()
    assert o["jan_awaaz"]["vimp"] == one("SELECT count(*) FROM civic_issues WHERE threshold_reached_at IS NOT NULL") == 0
    assert c.get(f"{C}/badges").json()["vimp"] == 0


# ---------- submissions to the Mayor ----------

def test_commissioner_submissions_go_to_the_mayor_and_replies_come_back():
    m, c, d = mayor(), commissioner(), deputy()
    r = c.post(f"{C}/submissions", json={"kind": "department_summary", "related": {"kind": "department", "ref": "water_supply"},
                                        "body": "Water supply desk answered every task this week."})
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    assert r.json()["sender"] == "commissioner" and r.json()["related"]["kind"] == "department"
    bad = c.post(f"{C}/submissions", json={"kind": "verification_flag", "related": {"kind": "department", "ref": "water_supply"},
                                          "body": "This should be refused by the server."})
    assert bad.status_code == 422
    listed = m.get(f"{M}/deputy-submissions").json()["items"]
    assert [(x["id"], x["sender"]) for x in listed] == [(sid, "commissioner")]
    assert d.get(f"{D}/submissions").json()["items"] == []  # the Deputy Mayor sees only their own
    assert m.post(f"{M}/deputy-submissions/{sid}/review", json={"reply": "Thank you, noted."}).status_code == 200
    n = [x for x in notes(c) if x["category"] == "task_reviewed"]
    assert n and n[0]["link"] == "/commissioner/submissions"
    assert c.get(f"{C}/submissions").json()["items"][0]["mayor_reply"] == "Thank you, noted."


# ---------- funds and reports ----------

def test_funds_monitor_shows_only_recorded_figures(funds_data):
    c = commissioner()
    official_ = c.get(f"{C}/funds").json()
    assert official_["is_demo"] is False and official_["dataset"] == "official"
    demo = c.get(f"{C}/funds", params={"dataset": "demo"}).json()
    assert demo["is_demo"] is True
    for p in official_["projects"] + demo["projects"]:
        rel, exp = p["totals"]["released"], p["totals"]["expenditure"]
        if rel is None or exp is None:
            assert p["utilisation_percent"] is None, p
    assert c.get(f"{C}/funds", params={"dataset": "invented"}).status_code == 422


def test_reports_count_this_portals_records_with_filters():
    c = commissioner()
    desk()
    dept_task(c)
    dept_task(c, recipient="department:drainage_sewerage", request_type="drainage_work", title="Clear the drain at Shivaji Peth", ward=12)
    rep = c.get(f"{C}/reports").json()
    assert rep["is_demo"] is True and {d["code"]: d["assigned"] for d in rep["departments"]} == {"water_supply": 1, "drainage_sewerage": 1}
    only = c.get(f"{C}/reports", params={"department": "drainage_sewerage", "ward": 12}).json()
    assert [d["code"] for d in only["departments"]] == ["drainage_sewerage"]
    assert c.get(f"{C}/reports", params={"start": today().isoformat(), "end": (today() - timedelta(days=1)).isoformat()}).status_code == 422
    assert c.get(f"{C}/reports", params={"department": "unknown_dept"}).status_code == 404
    assert c.get(f"{C}/audit").json()["total"] >= 2
