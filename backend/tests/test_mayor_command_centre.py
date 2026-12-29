"""Mayor Command Centre: figures, complaints, recurring problems, ideas, VIMP alerts, announcements."""

import io
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.mayor.similarity import Described, cluster, same_problem
from tests.conftest import create_complaint, make_client
from tests.mayor_helpers import M, W, age, citizen, complaint, mayor, new_task, official, one, set_status, sql
from tests.test_ideas import submit as submit_idea
from tests.test_jan_awaaz import CHECKLIST, escalated

WATER = {"category": "water_supply", "title": "No water supply in the lane", "description": "Water supply has stopped in our lane and tankers do not come here.",
         "location": "Rajarampuri 5th lane"}


def three_related(c) -> list[str]:
    return [complaint(c, **WATER),
            complaint(c, **{**WATER, "title": "Water supply stopped again", "location": "5th lane, Rajarampuri, near temple"}),
            complaint(c, **{**WATER, "title": "Low pressure water supply", "location": "Rajarampuri 5th lane corner"})]


# ---------- figures ----------

def test_overview_is_counted_from_the_database():
    m, c = mayor(), citizen()
    zero = m.get(f"{M}/dashboard/overview").json()
    assert zero["complaints"] == {"total": 0, "pending": 0, "under_review": 0, "in_progress": 0, "resolved": 0, "overdue": 0}
    assert zero["ideas"] == 0 and zero["jan_awaaz"] == {"total": 0, "threshold_reached": 0, "vimp": 0}
    refs = [complaint(c, title=f"Broken road surface number {i}", location=f"Place {i}") for i in range(5)]
    set_status(refs[0], "under_review")
    set_status(refs[1], "under_review", "in_progress")
    set_status(refs[2], "under_review", "resolved")
    for r in (refs[1], refs[2], refs[3]):
        age(r, 45)  # the resolved one is old, but finished: not overdue
    submit_idea(c)
    new_task(m)
    o = m.get(f"{M}/dashboard/overview").json()
    assert o["complaints"] == {"total": 5, "pending": 2, "under_review": 1, "in_progress": 1, "resolved": 1, "overdue": 2}
    assert o["ideas"] == 1 and o["tasks"] == {"active": 1, "awaiting_response": 1, "overdue": 0, "submitted": 0}
    for k, sqltext in (("total", "SELECT count(*) FROM complaints"), ("resolved", "SELECT count(*) FROM complaints WHERE status = 'resolved'")):
        assert o["complaints"][k] == one(sqltext)
    kinds = {a["kind"] for a in m.get(f"{M}/dashboard/activity").json()}
    assert kinds == {"complaint_submitted", "complaint_resolved", "task_created", "idea_submitted"}


# ---------- complaint filters ----------

def test_complaint_filters_and_views():
    m, c = mayor(), citizen()
    a = complaint(c)
    b = complaint(c, category="water_supply", ward="12", recipient="general", location="Mangalwar peth tank", title="Water tank overflow")
    d = complaint(c, recipient="deputyMayor", title="Streetlight broken", category="streetlights")
    set_status(d, "under_review", "resolved")
    set_status(b, "rejected")

    def refs(**params):
        r = m.get(f"{M}/complaints", params=params)
        assert r.status_code == 200, r.text
        return {i["reference"] for i in r.json()["items"]}

    assert refs() == {a, b, d}
    assert refs(q=a.replace("-", " ").lower()[:8]) == {a} and refs(q="overflow") == {b}
    assert refs(category="streetlights") == {d} and refs(ward=12) == {b} and refs(location="mangalwar") == {b}
    assert refs(responsible="w10-d") == {a} and refs(responsible="general") == {b} and refs(responsible="deputyMayor") == {d}
    assert refs(department="water_supply") == {b} and refs(department="public_works_roads") == {a}
    assert refs(status="submitted") == {a} and refs(view="resolved") == {d} and refs(view="unresolved") == {a} and refs(view="rejected") == {b}
    today_ = (datetime.now(UTC) + timedelta(hours=5, minutes=30)).date()
    assert refs(submitted_from=str(today_), submitted_to=str(today_)) == {a, b, d} and refs(submitted_to=str(today_ - timedelta(days=1))) == set()
    assert refs(resolved_from=str(today_)) == {d}
    age(a, 31)
    assert refs(view="overdue") == {a} and refs(min_days=30) == {a} and refs(min_days=40) == set()
    m.post(f"{M}/complaints/{a}/priority", json={"priority": "high", "monitoring": True})
    assert refs(priority="high") == {a} and refs(view="monitored") == {a} and refs(view="important") == {a} and refs(priority="normal") == {b, d}
    counts = m.get(f"{M}/complaints").json()["counts"]
    assert counts == {"all": 3, "submitted": 1, "under_review": 0, "in_progress": 0, "resolved": 1, "rejected": 1, "overdue": 1}
    assert m.get(f"{M}/complaints", params={"status": "invented"}).status_code == 422
    assert {w["ward"]: w["overdue"] for w in m.get(f"{M}/complaints/by-prabhag").json()} == {10: 1, 12: 0}


def test_priority_is_audited_and_never_changes_the_status():
    m, c = mayor(), citizen()
    ref = complaint(c)
    d = m.post(f"{M}/complaints/{ref}/priority", json={"priority": "urgent"}).json()
    assert d["priority"] == "urgent" and d["status"] == "submitted" and len(d["history"]) == 1
    assert d["actions"][0]["before"] == {"priority": "normal", "monitoring": False} and d["actions"][0]["after"]["priority"] == "urgent"
    m.post(f"{M}/complaints/{ref}/priority", json={"priority": "normal"})
    m.post(f"{M}/complaints/{ref}/priority", json={"priority": "urgent"})
    assert m.get(f"{M}/notifications", params={"category": "urgent_complaint"}).json()["total"] == 1
    assert m.post(f"{M}/complaints/{ref}/priority", json={"priority": "extreme"}).status_code == 422
    mine = c.get(f"/api/v1/complaints/{ref}").json()
    assert "priority" not in mine and mine["status"] == "submitted"  # the citizen's own view is unchanged


def test_resolution_review_shows_missing_evidence_and_keeps_the_status():
    m, c = mayor(), citizen()
    ref = complaint(c)
    r = m.post(f"{M}/complaints/{ref}/review", json={"review_status": "under_review", "note": "Please check again"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "not_finished"
    set_status(ref, "under_review", "resolved")
    d = m.get(f"{M}/complaints/{ref}").json()
    assert d["resolution"]["has_evidence"] is False and d["resolution"]["evidence"] == [] and d["resolution"]["recorded_by"] == "admin"
    history = d["history"]
    d = m.post(f"{M}/complaints/{ref}/review", json={"review_status": "clarification_requested", "note": "Which work was done?"}).json()
    assert d["review"]["status"] == "clarification_requested" and d["status"] == "resolved" and d["history"] == history
    assert m.get(f"{M}/complaints", params={"review": "clarification_requested"}).json()["total"] == 1


# ---------- recurring problems ----------

def d(title, desc, loc):
    return Described.of(title, desc, loc)


@pytest.mark.parametrize("a,b,same", [
    (("Pothole", "Deep pothole on road", "Rajarampuri 5th lane"), ("Road broken", "Vehicles slip", "5th lane Rajarampuri"), True),
    # One shared word in the text is not a relation, nor is the same area in another lane.
    (("Pothole near school", "Deep hole", "Tarabai park"), ("Pothole near market", "Broken surface", "Laxmipuri"), False),
    (("Pothole", "Deep pothole on road", "Rajarampuri 5th lane"), ("Pothole", "Deep pothole on road", "Rajarampuri 2nd lane"), False),
    (("पाणी येत नाही", "पाणीपुरवठा बंद", "राजारामपुरी ५ वी गल्ली"), ("Water stopped", "No supply", "राजारामपुरी 5 वी गल्ली"), True),
    (("Water", "x", "Main road"), ("Water", "x", "Main road opposite"), False),  # generic address words identify nothing
])
def test_same_problem_rules(a, b, same):
    assert same_problem(d(*a), d(*b)) is same


def test_loose_chains_do_not_grow_into_one_group():
    items = [(1, d("a", "", "Alpha Beta")), (2, d("b", "", "Beta Alpha Gamma")), (3, d("c", "", "Gamma Delta Epsilon")), (4, d("d", "", "Delta Epsilon Zeta"))]
    assert cluster(items) == [[1, 2], [3, 4]]


def test_recurring_problem_from_real_complaints():
    m, c = mayor(), citizen()
    refs = three_related(c)
    complaint(c, **{**WATER, "location": "Rajarampuri 11th lane"})  # another lane
    complaint(c, category="roads", location="Rajarampuri 5th lane")  # another category
    complaint(c, **{**WATER, "ward": "12", "recipient": "general"})  # another prabhag
    set_status(refs[0], "under_review", "in_progress")
    set_status(refs[1], "under_review", "resolved")
    items = m.get(f"{M}/complaints/recurring").json()["items"]
    assert len(items) == 1
    g = items[0]
    assert (g["category"], g["ward"], g["total"], g["pending"], g["in_progress"], g["resolved"]) == ("water_supply", 10, 3, 1, 1, 1)
    assert g["review_status"] == "suggested" and g["trend"] == {"last_30_days": 3, "previous_30_days": 0, "direction": "rising"}
    full = m.get(f"{M}/complaints/recurring/{g['id']}").json()
    assert {x["reference"] for x in full["complaints"]} == set(refs)
    assert m.get(f"{M}/complaints/{refs[0]}").json()["group"]["id"] == g["id"]
    # A new matching complaint joins the same group; nothing is announced twice.
    complaint(c, **WATER)
    again = m.get(f"{M}/complaints/recurring").json()["items"]
    assert [(x["id"], x["total"]) for x in again] == [(g["id"], 4)]
    assert m.get(f"{M}/notifications", params={"category": "recurring_problem"}).json()["total"] == 1
    volumes = m.get(f"{M}/complaints/recurring", params={"by": "prabhag"}).json()["items"]
    assert [(v["category"], v["ward"], v["total"]) for v in volumes] == [("water_supply", 10, 5)]
    assert m.get(f"{M}/complaints/recurring", params={"by": "category"}).json()["items"][0]["total"] == 6


def test_group_review_is_remembered():
    m, c = mayor(), citizen()
    refs = [*three_related(c), complaint(c, **WATER)]
    gid = m.get(f"{M}/complaints/recurring").json()["items"][0]["id"]
    url = f"{M}/complaints/recurring/{gid}"
    g = m.patch(url, json={"review_status": "confirmed", "priority": "high", "exclude": [refs[3]]}).json()
    assert g["total"] == 3 and g["priority"] == "high" and [x["reference"] for x in g["excluded"]] == [refs[3]]
    assert m.get(f"{M}/complaints/recurring").json()["items"][0]["total"] == 3  # not put back automatically
    assert m.patch(url, json={"include": [refs[3]]}).json()["total"] == 4
    assert m.patch(url, json={"exclude": ["KS-00000-00000"]}).status_code == 422 and m.patch(url, json={}).status_code == 422
    m.patch(url, json={"review_status": "dismissed"})
    assert m.get(f"{M}/complaints/recurring").json()["items"] == []
    assert len(m.get(f"{M}/complaints/recurring", params={"dismissed": True}).json()["items"]) == 1
    assert one("SELECT count(*) FROM complaints WHERE status <> 'submitted'") == 0


def test_simultaneous_refreshes_create_one_group_and_one_notification():
    m, c = mayor(), citizen()
    three_related(c)
    with ThreadPoolExecutor(6) as ex:
        assert {r.status_code for r in ex.map(lambda _: m.get(f"{M}/badges"), range(12))} == {200}
    assert one("SELECT count(*) FROM mayor_problem_groups") == 1
    assert one("SELECT count(*) FROM mayor_notifications WHERE category = 'recurring_problem'") == 1


# ---------- ideas ----------

def test_idea_problem_mapping_is_suggested_then_confirmed():
    m, c = mayor(), citizen()
    refs = three_related(c)
    gid = m.get(f"{M}/complaints/recurring").json()["items"][0]["id"]
    idea = submit_idea(c, title="Rainwater storage for water supply", description="Store rainwater so that the water supply in each lane continues in summer without tankers.",
                       category="water_conservation", ward="10", location="Rajarampuri")["reference"]
    other = submit_idea(c, title="Evening classes for young readers", description="Open the municipal library in the evening and hold reading classes for school children.",
                        category="education", ward="10", location="Library hall")["reference"]
    found = m.get(f"{M}/ideas/matches", params={"kind": "group", "ref": gid}).json()["ideas"]
    assert [x["idea"]["reference"] for x in found] == [idea]  # same prabhag alone is not a match
    assert {"category", "words", "prabhag", "location"} == {r["code"] for r in found[0]["reasons"]}
    full = m.get(f"{M}/ideas/{idea}").json()
    assert full["links"] == [] and full["suggestions"][0]["problem"]["ref"] == str(gid) and full["author_display"] is None
    assert m.get(f"{M}/ideas/{other}").json()["suggestions"] == []
    assert one("SELECT count(*) FROM mayor_idea_problem_links") == 0  # suggestions confirm nothing
    linked = m.post(f"{M}/ideas/{idea}/link-problem", json={"problem": {"kind": "group", "ref": str(gid)}, "note": "Could reduce the shortage"}).json()
    assert linked["links"][0]["problem"]["ref"] == str(gid) and linked["status"] == "submitted"
    assert m.post(f"{M}/ideas/{idea}/link-problem", json={"problem": {"kind": "group", "ref": str(gid)}}).status_code == 409
    assert m.post(f"{M}/ideas/{idea}/link-problem", json={"problem": {"kind": "complaint", "ref": refs[0]}}).status_code == 200
    assert m.get(f"{M}/complaints/{refs[0]}").json()["ideas"][0]["reference"] == idea
    assert m.get(f"{M}/complaints/recurring/{gid}").json()["ideas"][0]["reference"] == idea
    assert m.delete(f"{M}/ideas/{idea}/links/{linked['links'][0]['id']}").json()["link_count"] == 1
    assert m.post(f"{M}/ideas/{idea}/link-problem", json={"problem": {"kind": "complaint", "ref": "KS-NONE0-NONE0"}}).status_code == 422
    assert m.get(f"{M}/notifications", params={"category": "new_idea"}).json()["total"] == 2


def test_consideration_and_assessment_do_not_approve_the_idea():
    m, c = mayor(), citizen()
    ref = submit_idea(c)["reference"]
    assert m.post(f"{M}/ideas/{ref}/consideration", json={"for_consideration": True, "note": "Discuss"}).json()["for_consideration"] is True
    t = m.post(f"{M}/ideas/{ref}/request-assessment", json={}).json()
    assert t["request_type"] == "feasibility_assessment" and t["recipient"]["code"] == "commissioner"
    assert m.get(f"{M}/ideas", params={"considered": True}).json()["total"] == 1
    public = c.get(f"/api/v1/ideas/{ref}").json()
    assert public["status"] == "submitted" and len(public["history"]) == 1


# ---------- Jan Awaaz and VIMP ----------

def test_vimp_alert_from_the_real_threshold_event():
    m = mayor()
    _, ref, _ = escalated(threshold=2)
    alerts = m.get(f"{M}/dashboard/priority-items").json()["vimp"]
    assert [(a["reference"], a["support_count"], a["threshold_required"], a["ward"]) for a in alerts] == [(ref, 2, 2, 10)]
    badge = m.get(f"{M}/badges").json()
    assert badge["vimp"] == 1 and badge["jan_awaaz"] == 1
    notes = m.get(f"{M}/notifications", params={"category": "vimp_issue"}).json()
    assert notes["total"] == 1 and notes["items"][0]["priority"] == "urgent" and notes["items"][0]["params"]["supporters"] == 2
    # Opening and reading do not dismiss it; more requests do not duplicate it.
    m.patch(f"{M}/notifications/{notes['items'][0]['id']}/read")
    m.get(f"{M}/jan-awaaz/issues/{ref}")
    for _ in range(3):
        badge = m.get(f"{M}/badges").json()
    assert badge["jan_awaaz"] == 0 and badge["vimp"] == 1
    assert len(m.get(f"{M}/jan-awaaz/priority").json()) == 1
    assert one("SELECT count(*) FROM mayor_notifications WHERE category = 'vimp_issue'") == 1


def test_vimp_ends_only_when_a_submission_is_recorded():
    from tests.conftest import staff_client

    m = mayor()
    _, ref, _ = escalated(threshold=2)
    admin = staff_client("9876590001", "admin")
    url = f"/api/v1/admin/jan-awaaz/issues/{ref}"
    assert admin.post(f"{url}/verify", json=CHECKLIST).status_code == 200
    o = m.get(f"{M}/jan-awaaz/issues").json()["counts"]
    assert (o["total"], o["vimp"], o["verified"], o["awaiting_dispatch"], o["submitted"], o["delivery_confirmed"]) == (1, 1, 1, 1, 0, 0)
    today_ = (datetime.now(UTC)).date().isoformat()
    r = admin.post(f"{url}/dispatch-records", json={"kind": "submitted", "method": "in_person", "occurred_on": today_, "reference": "Inward 12", "evidence_note": "Stamped copy kept on file"})
    assert r.status_code == 200, r.text
    after = m.get(f"{M}/jan-awaaz/issues").json()
    assert after["counts"]["vimp"] == 0 and after["counts"]["submitted"] == 1 and after["counts"]["acknowledged"] == 0
    assert after["items"][0]["dispatch_status"] == "submitted" and after["items"][0]["vimp"] is False


def test_rejected_issue_is_no_longer_reached_urgent_or_recent():
    from tests.conftest import staff_client

    m = mayor()
    _, ref, _ = escalated(threshold=2)
    assert m.get(f"{M}/badges").json()["jan_awaaz"] == 1
    admin = staff_client("9876590001", "admin")
    r = admin.post(f"/api/v1/admin/jan-awaaz/issues/{ref}/reject", json={"reason": "Test entry, not a real civic problem"})
    assert r.status_code == 200, r.text
    badge = m.get(f"{M}/badges").json()
    assert badge["vimp"] == 0 and badge["jan_awaaz"] == 0
    assert m.get(f"{M}/dashboard/overview").json()["jan_awaaz"] == {"total": 1, "threshold_reached": 0, "vimp": 0}
    assert all(a["kind"] != "issue_escalated" for a in m.get(f"{M}/dashboard/activity").json())
    assert m.get(f"{M}/notifications", params={"category": "vimp_issue"}).json()["total"] == 1  # the history is kept


def test_below_threshold_is_not_vimp_and_mayor_actions_do_not_touch_the_issue():
    from tests.test_jan_awaaz import raise_issue

    m, c = mayor(), citizen()
    ref = raise_issue(c)["reference"]
    assert m.get(f"{M}/badges").json()["vimp"] == 0 and m.get(f"{M}/jan-awaaz/priority").json() == []
    before = one("SELECT row_to_json(i)::text FROM civic_issues i")
    t = m.post(f"{M}/jan-awaaz/issues/{ref}/request-explanation", json={}).json()
    assert t["related"]["ref"] == ref and t["recipient"]["code"] == "commissioner"
    s = m.post(f"{M}/jan-awaaz/issues/{ref}/create-task", json={"request_type": "ward_survey_request"}).json()
    assert s["recipient"]["type"] == "corporator" and s["recipient"]["ward"] == 10 and s["survey"]["questions"]
    assert len(m.get(f"{M}/jan-awaaz/issues/{ref}").json()["tasks"]) == 2
    assert one("SELECT row_to_json(i)::text FROM civic_issues i") == before


# ---------- announcements ----------

def notice(**over) -> dict:
    return {"title": "Water supply interruption", "message": "Supply will be interrupted on Tuesday morning.", "type": "service_update", "priority": "urgent",
            "audience": "everyone", **over}


def test_announcement_lifecycle_and_expiry():
    m, sevak = mayor(), official("9876510004", ("nagarsevak", "w10-d"))
    a = m.post(f"{M}/announcements", json=notice()).json()
    assert a["state"] == "draft" and a["is_demo"] is True and m.get(f"{M}/dashboard/priority-items").json()["announcements"] == []
    assert sevak.get(f"{W}/overview").json()["announcements"] == []
    a = m.post(f"{M}/announcements/{a['id']}/publish").json()
    assert a["state"] == "active" and m.post(f"{M}/announcements/{a['id']}/publish").status_code == 409
    assert [x["title"] for x in sevak.get(f"{W}/overview").json()["announcements"]] == ["Water supply interruption"]
    assert m.patch(f"{M}/announcements/{a['id']}", json={"message": "Supply will be interrupted on Wednesday."}).json()["message"].endswith("Wednesday.")
    important = m.post(f"{M}/announcements", json=notice(title="Ward meeting", priority="important")).json()["id"]
    m.post(f"{M}/announcements/{important}/publish")
    assert [x["priority"] for x in m.get(f"{M}/dashboard/priority-items").json()["announcements"]] == ["urgent", "important"]
    # Expiry happens by the clock, without anyone doing anything.
    sql("UPDATE mayor_announcements SET publish_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE id = :i", i=a["id"])
    assert next(x for x in m.get(f"{M}/announcements").json() if x["id"] == a["id"])["state"] == "expired"
    assert [x["id"] for x in m.get(f"{M}/dashboard/priority-items").json()["announcements"]] == [important]
    assert m.patch(f"{M}/announcements/{a['id']}", json={"title": "Changed later"}).status_code == 409
    assert m.post(f"{M}/announcements/{important}/expire").json()["state"] == "expired"
    assert m.post(f"{M}/announcements/{important}/archive").json()["state"] == "archived"
    assert one("SELECT count(*) FROM mayor_announcements") == 2  # history is kept
    assert one("SELECT count(*) FROM mayor_action_audit_logs WHERE entity = 'announcement'") == 7


def test_announcement_scope_schedule_and_validation():
    m = mayor()
    ten, eleven = official("9876510004", ("nagarsevak", "w10-d")), official("9876510006", ("nagarsevak", "w11-a"))
    a = m.post(f"{M}/announcements", json=notice(audience="nagarsevaks", wards=[11, 11, 12])).json()
    assert a["wards"] == [11, 12]
    m.post(f"{M}/announcements/{a['id']}/publish")
    assert ten.get(f"{W}/overview").json()["announcements"] == [] and len(eleven.get(f"{W}/overview").json()["announcements"]) == 1
    soon = (datetime.now(UTC) + timedelta(hours=3)).isoformat()
    later = m.post(f"{M}/announcements", json=notice(publish_at=soon)).json()["id"]
    assert m.post(f"{M}/announcements/{later}/publish").json()["state"] == "scheduled"
    past = (datetime.now(UTC) - timedelta(hours=3)).isoformat()
    assert m.post(f"{M}/announcements", json=notice(expires_at=past)).json()["detail"]["code"] == "expiry_before_publication"
    assert m.post(f"{M}/announcements", json=notice(wards=[77])).json()["detail"]["code"] == "ward_unknown"
    assert m.post(f"{M}/announcements", json=notice(audience="officers", citizen_display=True)).json()["detail"]["code"] == "citizen_audience"
    assert m.post(f"{M}/announcements", json=notice(author="someone")).status_code == 422


def test_citizens_see_only_explicitly_authorised_announcements():
    m, public = mayor(), make_client()
    hidden = m.post(f"{M}/announcements", json=notice()).json()["id"]
    shown = m.post(f"{M}/announcements", json=notice(title="Public notice for citizens", citizen_display=True)).json()["id"]
    pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
    for i in (hidden, shown):
        assert m.post(f"{M}/announcements/{i}/attachment", files=[("uploads", ("notice.pdf", io.BytesIO(pdf), "application/pdf"))]).status_code == 200
    assert public.get("/api/v1/announcements").json() == []  # drafts are never public
    for i in (hidden, shown):
        m.post(f"{M}/announcements/{i}/publish")
    rows = public.get("/api/v1/announcements").json()
    assert [r["id"] for r in rows] == [shown] and rows[0]["is_demo"] is True and "citizen_display" not in rows[0]
    assert public.get(rows[0]["attachment"]["url"]).status_code == 200
    assert public.get(f"/api/v1/announcements/{hidden}/attachment").status_code == 404


# ---------- notifications ----------

def test_notifications_are_unique_filterable_and_kept_after_reading():
    m, c = mayor(), citizen()
    ref = create_complaint(c)["reference"]
    age(ref, 40)
    submit_idea(c)
    for _ in range(3):
        n = m.get(f"{M}/notifications").json()
    assert n["total"] == 2 and n["unread"] == 2 and {i["category"] for i in n["items"]} == {"overdue_complaint", "new_idea"}
    first = n["items"][0]["id"]
    assert m.patch(f"{M}/notifications/{first}/read").json()["updated"] == 1 and m.patch(f"{M}/notifications/{first}/read").json()["updated"] == 0
    assert m.get(f"{M}/notifications", params={"unread": True}).json()["total"] == 1
    m.post(f"{M}/notifications/read-all")
    n = m.get(f"{M}/notifications").json()
    assert n["total"] == 2 and n["unread"] == 0 and all(i["read"] for i in n["items"])
