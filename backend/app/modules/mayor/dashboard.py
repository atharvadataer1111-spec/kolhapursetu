"""Mayor Home: figures, priority attention, recent activity. Every number is counted from the database."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.modules.complaints import service as complaint_service
from app.modules.complaints.models import Complaint, ComplaintStatus, ComplaintStatusHistory
from app.modules.ideas.models import Idea
from app.modules.jan_awaaz.models import CLOSED_VERIFICATION, CivicIssue, CivicThresholdEvent
from app.modules.mayor import announcements, civic, complaints, notifications, tasks
from app.modules.mayor.common import PRIORITY_RANK
from app.modules.mayor.models import ComplaintMark, MayorAuditLog, PlatformTask, TaskResponse


def overview(db: Session, settings: Settings) -> dict:
    c = complaints.counts(db, settings)
    t = tasks.view_counts(db)
    j = civic.overview(db)
    return {
        "complaints": {"total": c["all"], "pending": c["submitted"], "under_review": c["under_review"], "in_progress": c["in_progress"],
                       "resolved": c["resolved"], "overdue": c["overdue"]},
        "ideas": db.scalar(select(func.count()).select_from(Idea).where(Idea.is_published.is_(True))),
        "jan_awaaz": {"total": j["total"], "threshold_reached": j["threshold_reached"], "vimp": j["vimp"]},
        "tasks": {"active": t["active"], "awaiting_response": t["pending"], "overdue": t["overdue"], "submitted": t["submitted"]},
        "overdue_days": settings.complaint_overdue_days,
        # All records of this portal are prototype data held by Kolhapur Setu, not KMC statistics.
        "is_demo": True,
    }


def badges(db: Session, settings: Settings) -> dict:
    """Unread notifications by tab. `vimp` counts ACTIVE alerts: it does not fall when they are read."""
    u = notifications.unread(db)
    return {
        "complaints": u["urgent_complaint"] + u["overdue_complaint"] + u["recurring_problem"],
        "tasks": u["task_response"] + u["survey_response"] + u["task_overdue"], "ideas": u["new_idea"] + u["relevant_idea"],
        "jan_awaaz": u["vimp_issue"], "vimp": civic.overview(db)["vimp"], "notifications": sum(u.values()),
    }


def _response_out(r: TaskResponse, t: PlatformTask) -> dict:
    return {"id": r.id, "kind": r.kind, "body": r.body[:240], "created_at": r.created_at, "task": tasks.row_out(t), "is_demo": r.authorization.is_demo}


def _latest_responses(db: Session, limit: int) -> list[dict]:
    rows = db.execute(tasks.loaded(select(TaskResponse, PlatformTask).join(PlatformTask, PlatformTask.id == TaskResponse.task_id))
                      .where(PlatformTask.sender_profile == "mayor").order_by(TaskResponse.id.desc()).limit(limit)).unique().all()
    return [_response_out(r, t) for r, t in rows]


def priority_items(db: Session, settings: Settings) -> dict:
    important = list(db.scalars(complaint_service._with_relations(complaints._view(complaints.base(), settings, None, "important"))))
    marks = {m.complaint_id: m.priority for m in db.scalars(select(ComplaintMark).where(ComplaintMark.complaint_id.in_([c.id for c in important])))}
    important.sort(key=lambda c: (PRIORITY_RANK[marks[c.id]], c.created_at))
    waiting = complaints.list_complaints(db, settings, status=None, view="awaiting_explanation", sort="oldest", limit=5, offset=0)
    return {
        "vimp": civic.vimp(db),
        "announcements": announcements.for_mayor_home(db),
        "complaints": complaints.rows_out(db, settings, important[:6]),
        "recurring": complaints.list_groups(db, settings)[:5],
        "overdue_tasks": tasks.list_tasks(db, view="overdue", limit=5, offset=0)["items"],
        "awaiting_explanation": waiting["items"],
        "responses": _latest_responses(db, 5),
    }


def activity(db: Session, limit: int = 20) -> list[dict]:
    """The latest real events across the modules, newest first. No citizen is named."""
    out: list[dict] = []
    for c in db.scalars(select(Complaint).order_by(Complaint.created_at.desc()).limit(limit)):
        out.append({"kind": "complaint_submitted", "at": c.created_at, "ref": c.reference, "title": c.title, "ward": c.ward_number, "link": f"/mayor/complaints/{c.reference}"})
    for h, c in db.execute(select(ComplaintStatusHistory, Complaint).join(Complaint, Complaint.id == ComplaintStatusHistory.complaint_id)
                           .where(ComplaintStatusHistory.to_status == ComplaintStatus.RESOLVED).order_by(ComplaintStatusHistory.changed_at.desc()).limit(limit)):
        out.append({"kind": "complaint_resolved", "at": h.changed_at, "ref": c.reference, "title": c.title, "ward": c.ward_number, "link": f"/mayor/complaints/{c.reference}"})
    for t in db.scalars(select(PlatformTask).where(PlatformTask.sent_at.is_not(None), PlatformTask.sender_profile == "mayor").order_by(PlatformTask.sent_at.desc()).limit(limit)):
        out.append({"kind": "task_created", "at": t.sent_at, "ref": t.reference, "title": t.title, "ward": t.ward_number, "link": f"/mayor/tasks/{t.reference}"})
    for r, t in db.execute(select(TaskResponse, PlatformTask).join(PlatformTask, PlatformTask.id == TaskResponse.task_id).where(PlatformTask.sender_profile == "mayor").order_by(TaskResponse.id.desc()).limit(limit)):
        out.append({"kind": "official_response", "at": r.created_at, "ref": t.reference, "title": t.title, "ward": t.ward_number, "link": f"/mayor/tasks/{t.reference}"})
    for e, i in db.execute(select(CivicThresholdEvent, CivicIssue).join(CivicIssue, CivicIssue.id == CivicThresholdEvent.issue_id)
                           .where(CivicIssue.verification_status.not_in(tuple(CLOSED_VERIFICATION))).order_by(CivicThresholdEvent.created_at.desc()).limit(limit)):
        out.append({"kind": "issue_escalated", "at": e.created_at, "ref": i.reference, "title": i.title, "ward": i.ward_number, "link": f"/mayor/jan-awaaz/{i.reference}"})
    for i in db.scalars(select(Idea).where(Idea.is_published.is_(True)).order_by(Idea.created_at.desc()).limit(limit)):
        out.append({"kind": "idea_submitted", "at": i.created_at, "ref": i.reference, "title": i.title, "ward": i.ward_number, "link": f"/mayor/ideas/{i.reference}"})
    return sorted(out, key=lambda x: x["at"], reverse=True)[:limit]


def audit_log(db: Session, limit: int, offset: int) -> list[dict]:
    rows = db.scalars(select(MayorAuditLog).order_by(MayorAuditLog.id.desc()).limit(limit).offset(offset))
    return [{"id": a.id, "action": a.action, "entity": a.entity, "entity_ref": a.entity_ref, "profile": a.profile_type, "before": a.before,
             "after": a.after, "created_at": a.created_at} for a in rows]
