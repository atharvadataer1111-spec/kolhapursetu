"""The Commissioner's workspace: administrative coordination on the platform's EXISTING records.

Nothing here is a copy:
  - leadership assignments are the Mayor's and the Deputy Mayor's own tasks addressed to the Commissioner's
    office (tasks._addressed_to); the Commissioner answers them through the recipient workflow and cannot
    change their sender, priority, due date or history;
  - departmental tasks are ordinary tasks whose sender is the Commissioner (tasks.SENDER_RULES), addressed to
    a department of civic_departments, optionally linked to the leadership task they carry out;
  - complaints, ideas, Jan Awaaz issues and fund records are read from their own modules.

A platform task is a coordination request inside Kolhapur Setu, not a statutory order. The departments are
the platform's PROPOSED routing categories unless a department is marked verified, and a department desk
names no officer. Every figure below is counted from the database; nothing is estimated or invented."""

from datetime import date, timedelta

from sqlalchemy import Select, and_, case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.security import normalise_reference_query
from app.modules.complaints.models import Complaint, ComplaintStatus
from app.modules.ideas.models import Idea, IdeaStatus
from app.modules.jan_awaaz.models import CivicDepartment, CivicIssue
from app.modules.mayor import civic, complaints, deputy, ideas, notifications, recipients, tasks
from app.modules.mayor.common import API, CIVIC_OF_COMPLAINT, PRIORITY_RANK, local_date, today
from app.modules.mayor.models import (
    ACTIVE_STATUSES,
    AUDIENCE_COMMISSIONER,
    PENDING_RESPONSE_STATUSES,
    ComplaintMark,
    MayorAuditLog,
    MayorNotification,
    PlatformTask,
    ProfileType,
    TaskEvent,
    TaskFile,
    TaskResponse,
    TaskStatus,
)
from app.modules.mayor.profiles import Actor

T = TaskStatus
C = ProfileType.COMMISSIONER
LEADERSHIP_VIEWS = deputy.VIEWS  # new, accepted, in_progress, info_requested, response_submitted, completed, overdue
LEADERSHIP_AREA = "commissioner/leadership"
SENT_AREA = "commissioner"
ATTENTION_LIMIT = 6


# ---------- tasks received from the Mayor and the Deputy Mayor ----------

def _leadership(actor: Actor) -> Select:
    return select(PlatformTask).where(tasks._addressed_to(actor))


def leadership_counts(db: Session, actor: Actor) -> dict[str, int]:
    s = PlatformTask.status
    views = [func.count(case((deputy._view(select(PlatformTask), v).whereclause, 1))) for v in LEADERSHIP_VIEWS]
    active = s.in_(ACTIVE_STATUSES)
    row = db.execute(_leadership(actor).with_only_columns(
        func.count(PlatformTask.id), *views,
        func.count(case((active & PlatformTask.priority.in_(("high", "urgent")), 1))),
        func.count(case((active & PlatformTask.acknowledged_at.is_(None), 1))),
        func.count(case((active & (PlatformTask.sender_profile == ProfileType.MAYOR), 1))),
        func.count(case((active & (PlatformTask.sender_profile == ProfileType.DEPUTY_MAYOR), 1))),
    ).order_by(None)).one()
    return dict(zip(("all", *LEADERSHIP_VIEWS, "high_priority", "unacknowledged", "from_mayor", "from_deputy"), row, strict=True))


def list_leadership(db: Session, actor: Actor, *, view: str | None, sender: str | None, q: str | None, limit: int, offset: int) -> dict:
    found = deputy._view(_leadership(actor), view)
    if sender:
        found = found.where(PlatformTask.sender_profile == sender)
    if q and q.strip():
        term, norm = q.strip(), normalise_reference_query(q)
        conds = [PlatformTask.title.icontains(term, autoescape=True)]
        if len(norm) >= 3:
            conds.append(func.replace(PlatformTask.reference, "-", "").contains(norm, autoescape=True))
        found = found.where(or_(*conds))
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(PlatformTask.id).subquery()))
    rows = db.scalars(tasks.loaded(deputy._ordered(found)).limit(limit).offset(offset)).unique().all()
    return {"items": [deputy.task_row(t) for t in rows], "total": total, "counts": leadership_counts(db, actor)}


def leadership_detail(db: Session, settings: Settings, actor: Actor, reference: str) -> dict:
    return tasks.detail_out(db, settings, tasks.get_for_recipient(db, actor, reference), LEADERSHIP_AREA, as_sender=False)


# ---------- departmental tasks the Commissioner sent ----------

def list_sent(db: Session, *, view: str | None, q: str | None, department: str | None, request_type: str | None, status: str | None,
              ward: int | None, parent: str | None, limit: int, offset: int) -> dict:
    return tasks.list_tasks(db, view=view, q=q, sender=C, recipient=f"department:{department}" if department else None, request_type=request_type,
                            status=status, ward=ward, parent=parent, limit=limit, offset=offset)


def sent_detail(db: Session, settings: Settings, reference: str) -> dict:
    return tasks.detail_out(db, settings, tasks.get_for_sender(db, C, reference), SENT_AREA, as_sender=True)


# ---------- departments ----------

def _department_counts(db: Session) -> dict[int, dict]:
    """Per department: every task addressed to it (whoever sent it), counted by state."""
    s, p = PlatformTask.status, PlatformTask.priority
    rows = db.execute(select(
        PlatformTask.department_id, func.count(),
        func.count(case((s.in_((T.CREATED, T.AWAITING_RESPONSE)), 1))), func.count(case((s == T.ACCEPTED, 1))),
        func.count(case((s == T.IN_PROGRESS, 1))), func.count(case((s.in_(PENDING_RESPONSE_STATUSES), 1))),
        func.count(case((s.in_((T.RESPONSE_SUBMITTED, T.INFO_REQUESTED)), 1))), func.count(case((tasks.overdue(), 1))),
        func.count(case((s.in_((T.COMPLETED, T.CLOSED)), 1))), func.count(case((s.in_(ACTIVE_STATUSES) & p.in_(("high", "urgent")), 1))),
        func.count(case((s.in_(ACTIVE_STATUSES), 1))),
    ).where(PlatformTask.recipient_type == "department", PlatformTask.sent_at.is_not(None)).group_by(PlatformTask.department_id)).all()
    keys = ("assigned", "new", "accepted", "in_progress", "pending", "awaiting_review", "overdue", "completed", "high_priority", "open")
    return {r[0]: dict(zip(keys, r[1:], strict=True)) for r in rows}


def _latest_updates(db: Session, limit_per: int = 1) -> dict[int, dict]:
    """The latest answer each department gave on any of its tasks."""
    rows = db.execute(select(PlatformTask.department_id, TaskResponse.kind, TaskResponse.created_at, PlatformTask.reference, PlatformTask.title)
                      .join(PlatformTask, PlatformTask.id == TaskResponse.task_id).where(PlatformTask.recipient_type == "department")
                      .order_by(TaskResponse.created_at.desc())).all()
    out: dict[int, dict] = {}
    for dept, kind, at, ref, title in rows:
        out.setdefault(dept, {"kind": kind, "created_at": at, "reference": ref, "title": title})
    return out


def _department_out(d: CivicDepartment, counts: dict, latest: dict, desks: dict) -> dict:
    empty = dict.fromkeys(("assigned", "new", "accepted", "in_progress", "pending", "awaiting_review", "overdue", "completed", "high_priority", "open"), 0)
    return {"code": d.code, "name_en": d.name_en, "name_mr": d.name_mr, "categories": d.categories, "is_verified": d.is_verified,
            "source_url": d.source_url, "desks": desks.get(d.code, 0), "counts": counts.get(d.id, empty), "latest_update": latest.get(d.id)}


def _departments(db: Session) -> list[CivicDepartment]:
    return list(db.scalars(select(CivicDepartment).where(CivicDepartment.is_active.is_(True)).order_by(CivicDepartment.position, CivicDepartment.id)))


def list_departments(db: Session, settings: Settings) -> list[dict]:
    counts, latest, desks = _department_counts(db), _latest_updates(db), recipients.department_desks(db, settings)
    return [_department_out(d, counts, latest, desks) for d in _departments(db)]


def get_department(db: Session, code: str) -> CivicDepartment:
    d = db.scalar(select(CivicDepartment).where(CivicDepartment.code == code, CivicDepartment.is_active.is_(True)))
    if d is None:
        raise api_error(404, "not_found", "Department not found.")
    return d


def complaint_categories(d: CivicDepartment) -> list[str]:
    return [c for c, civic_cat in CIVIC_OF_COMPLAINT.items() if civic_cat.value in d.categories]


def _event_out(e: TaskEvent, t: PlatformTask) -> dict:
    return {"kind": e.kind, "from_status": e.from_status, "to_status": e.to_status, "actor_profile": e.actor_profile, "remarks": e.remarks,
            "details": e.details, "created_at": e.created_at, "task": {"reference": t.reference, "title": t.title}}


def department_detail(db: Session, settings: Settings, code: str) -> dict:
    d = get_department(db, code)
    counts, latest, desks = _department_counts(db), _latest_updates(db), recipients.department_desks(db, settings)
    out = _department_out(d, counts, latest, desks)
    mine = select(PlatformTask).where(PlatformTask.recipient_type == "department", PlatformTask.department_id == d.id, PlatformTask.sent_at.is_not(None))
    rows = db.scalars(tasks.loaded(mine.order_by(case((tasks.overdue(), 0), else_=1), case(PRIORITY_RANK, value=PlatformTask.priority),
                                                 PlatformTask.updated_at.desc())).limit(100)).unique().all()
    # Tasks another workspace sent to this department are counted and listed, but only the Commissioner's own open here.
    task_rows = [{**tasks.row_out(t), "openable": t.sender_profile == C} for t in rows]
    out["tasks"] = {
        "active": [r for r in task_rows if r["status"] in (T.AWAITING_RESPONSE, T.ACCEPTED, T.IN_PROGRESS, T.CREATED)],
        "awaiting_review": [r for r in task_rows if r["status"] in (T.RESPONSE_SUBMITTED, T.INFO_REQUESTED)],
        "completed": [r for r in task_rows if r["status"] in (T.COMPLETED, T.CLOSED)][:20],
    }
    cats = complaint_categories(d)
    out["complaint_categories"] = cats
    out["complaints"] = complaints.list_complaints(db, settings, status=None, view="unresolved", sort="oldest", limit=8, offset=0, department=d.code) if cats else None
    issues = db.scalars(civic._with(civic.base().where(CivicIssue.category.in_(d.categories))).order_by(CivicIssue.support_count.desc(), CivicIssue.id)
                        .limit(8)).all()
    out["issues"] = [civic.row_out(i) for i in issues]
    idea_ids = {t.idea_id for t in rows if t.idea_id is not None}
    out["ideas"] = [{"reference": i.reference, "title": i.title, "status": i.status, "ward": i.ward_number}
                    for i in db.scalars(select(Idea).where(Idea.id.in_(idea_ids), Idea.is_published.is_(True)))] if idea_ids else []
    own = [t for t in rows if t.sender_profile == C]
    out["evidence"] = [{**tasks.file_out(t, f, SENT_AREA), "task": t.reference, "response_kind": r.kind, "created_at": f.created_at}
                       for t in own for r in t.responses for f in t.files if f.response_id == r.id][:30]
    events = db.execute(select(TaskEvent, PlatformTask).join(PlatformTask, PlatformTask.id == TaskEvent.task_id)
                        .where(PlatformTask.id.in_([t.id for t in own])).order_by(TaskEvent.id.desc()).limit(30)).all() if own else []
    out["history"] = [_event_out(e, t) for e, t in events]
    out["submissions"] = deputy.list_submissions(db, related=("department", d.id), sender=C, limit=20, offset=0)["items"]
    return out


# ---------- complaints, ideas, Jan Awaaz: read with the Commissioner's limits ----------

def _mine(rows: list[dict]) -> tuple[list[dict], int]:
    """Tasks the Commissioner sent or received are shown; other workspaces' tasks are only counted."""
    own = [r for r in rows if r["sent_at"] is not None and (r["sender"]["profile"] == C or r["recipient"]["id"] == tasks.COMMISSIONER_RECIPIENT)]
    return own, sum(1 for r in rows if r["sent_at"] is not None) - len(own)


def _limit(out: dict, db: Session, kind: str, record_id) -> dict:
    out["tasks"], out["other_tasks"] = _mine(out.get("tasks", []))
    out["submissions"] = deputy.list_submissions(db, related=(kind, record_id), sender=C, limit=50, offset=0)["items"]
    return out


def complaint_detail(db: Session, settings: Settings, reference: str) -> dict:
    out = complaints.detail(db, settings, reference, sender=None)
    c = complaints.get(db, reference)
    out.pop("actions", None)  # the Mayor's own action log
    out["review"] = {"status": out["review"]["status"], "note": None, "updated_at": None}  # the Mayor's review note stays private
    out["attachments"] = [{**a, "url": a["url"].replace("/mayor/complaints/", "/commissioner/complaints/")} for a in out["attachments"]]
    if out["resolution"] is not None:
        # Evidence the Commissioner may open: completion reports on the Commissioner's own departmental tasks.
        own = db.scalars(tasks.loaded(select(PlatformTask).where(PlatformTask.complaint_id == c.id, tasks.by_sender(C)))).unique().all()
        ev = [tasks.file_out(t, f, SENT_AREA) for t in own for r in t.responses if r.kind == "completion_report" for f in t.files if f.response_id == r.id]
        out["resolution"]["evidence"], out["resolution"]["has_evidence"] = ev, bool(ev)
    return _limit(out, db, "complaint", c.id)


def group_detail(db: Session, settings: Settings, group_id: int) -> dict:
    return _limit(complaints.group_detail(db, settings, group_id, sender=None), db, "group", group_id)


def idea_detail(db: Session, settings: Settings, reference: str) -> dict:
    out = ideas.detail(db, settings, reference, sender=None)
    out["consideration_note"] = None  # the Mayor's own note
    return _limit(out, db, "idea", ideas.get(db, reference).id)


def issue_detail(db: Session, settings: Settings, reference: str) -> dict:
    return _limit(civic.detail(db, settings, reference, sender=None), db, "issue", civic.get(db, reference).id)


# ---------- funds: published records only ----------

def funds_monitor(db: Session, dataset: str) -> dict:
    """Only what the funds module holds. A utilisation percentage is shown only where both the released amount and
    the reported expenditure exist for the project with the same verification state; otherwise it is "not available"."""
    from decimal import Decimal

    from app.modules.funds import service as funds
    from app.modules.funds.models import DevelopmentProject, Measure

    years = funds.list_years(db)
    latest = next((y for y in years if y.official_budget_lines), None)
    budget = None
    if latest is not None:
        b = funds.budget_summary(db, latest.code)
        budget = {"financial_year": b.financial_year, "line_count": b.line_count, "receipts_total": b.receipts_total,
                  "expenditure_total": b.expenditure_total, "source": b.source.model_dump(), "measures": [m.model_dump() for m in b.measures]}
    rows = db.scalars(select(DevelopmentProject).where(DevelopmentProject.is_demo == (dataset == "demo"))
                      .options(selectinload(DevelopmentProject.transactions), selectinload(DevelopmentProject.documents),
                               selectinload(DevelopmentProject.financial_year))
                      .order_by(DevelopmentProject.ward_number.nulls_last(), DevelopmentProject.code)).all()
    projects, missing = [], {"no_expenditure": 0, "no_documents": 0, "no_progress_report": 0}
    for p in rows:
        by: dict[str, list] = {}
        for t in p.transactions:
            by.setdefault(t.kind, []).append(t)
        rel, exp = by.get(Measure.RELEASED, []), by.get(Measure.EXPENDITURE, [])
        utilisation = None
        if rel and exp and len({t.verification_status for t in rel + exp}) == 1:
            released = sum((t.amount for t in rel), Decimal(0))
            if released > 0:
                utilisation = round(float(sum((t.amount for t in exp), Decimal(0)) * 100 / released), 1)
        gaps = [k for k, ok in (("no_expenditure", bool(exp)), ("no_documents", bool(p.documents)), ("no_progress_report", p.progress_reported_on is not None))
                if not ok]
        for g in gaps:
            missing[g] += 1
        summary = funds.to_project_summary(p).model_dump()
        dates = [x for x in (p.record_date, p.progress_reported_on, p.last_verified_on) if x is not None]
        projects.append({**summary, "utilisation_percent": utilisation, "documents": len(p.documents), "gaps": gaps,
                         "last_updated": max(dates) if dates else None})
    overview = funds.wards_overview(db, latest.code, dataset) if latest is not None else None
    return {"dataset": dataset, "years": [y.model_dump() for y in years], "budget": budget, "projects": projects, "missing": missing,
            "city_totals": overview.city_totals.model_dump() if overview else None,
            "categories": [c.model_dump() for c in overview.city_categories] if overview else [],
            "is_demo": dataset == "demo"}


# ---------- home ----------

def _attention(db: Session, settings: Settings, actor: Actor) -> list[dict]:
    """The priority attention list: each item says where it comes from, its priority, its date and its deadline."""
    items: list[dict] = []

    def task_item(t: PlatformTask, reason: str, link: str) -> dict:
        return {"kind": "task", "reason": reason, "reference": t.reference, "title": t.title, "priority": t.priority, "source": t.sender_profile,
                "recipient": recipients.of_task(t), "date": t.sent_at, "due_date": t.due_date, "overdue": tasks.is_overdue(t), "link": link}

    lead = db.scalars(tasks.loaded(_leadership(actor).where(PlatformTask.status.in_(ACTIVE_STATUSES),
                                                            or_(PlatformTask.priority.in_(("high", "urgent")), tasks.overdue())))
                      .order_by(case((tasks.overdue(), 0), else_=1), case(PRIORITY_RANK, value=PlatformTask.priority), PlatformTask.sent_at.desc())
                      .limit(ATTENTION_LIMIT)).unique().all()
    items += [task_item(t, "overdue_assignment" if tasks.is_overdue(t) else "urgent_assignment", f"/commissioner/leadership/{t.reference}") for t in lead]
    sent = select(PlatformTask).where(tasks.by_sender(C))
    for reason, cond in (("overdue_department", tasks.overdue()), ("awaiting_explanation", PlatformTask.status == T.INFO_REQUESTED),
                         ("completion_review", PlatformTask.status == T.RESPONSE_SUBMITTED)):
        for t in db.scalars(tasks.loaded(sent.where(cond).order_by(PlatformTask.due_date.nulls_last(), PlatformTask.id)).limit(ATTENTION_LIMIT)).unique():
            items.append(task_item(t, reason, f"/commissioner/tasks/{t.reference}"))
    marked = db.execute(select(Complaint, ComplaintMark).join(ComplaintMark, ComplaintMark.complaint_id == Complaint.id)
                        .where(ComplaintMark.priority.in_(("high", "urgent")), Complaint.status.in_(complaints.OPEN))
                        .order_by(case(PRIORITY_RANK, value=ComplaintMark.priority), Complaint.created_at).limit(ATTENTION_LIMIT)).all()
    for c, m in marked:
        items.append({"kind": "complaint", "reason": "priority_complaint", "reference": c.reference, "title": c.title, "priority": m.priority,
                      "source": "mayor", "date": c.created_at, "due_date": None, "overdue": complaints.is_overdue(c, settings), "ward": c.ward_number,
                      "link": f"/commissioner/complaints/{c.reference}"})
    for g in complaints.list_groups(db, settings)[:ATTENTION_LIMIT]:
        items.append({"kind": "group", "reason": "recurring", "reference": str(g["id"]), "title": g["location"], "priority": g["priority"],
                      "source": "complaints", "date": g.get("last_at") or g.get("latest_at"), "due_date": None, "overdue": False, "ward": g["ward"],
                      "category": g["category"], "total": g["total"], "link": f"/commissioner/complaints/recurring/{g['id']}"})
    for i in civic.vimp(db, ATTENTION_LIMIT):
        items.append({"kind": "issue", "reason": "vimp", "reference": i["reference"], "title": i["title"], "priority": "urgent", "source": "jan_awaaz",
                      "date": i["threshold_reached_at"], "due_date": None, "overdue": False, "ward": i.get("ward"),
                      "link": f"/commissioner/jan-awaaz/{i['reference']}"})
    return items


def _complaint_stats(db: Session, settings: Settings) -> dict:
    c = complaints.counts(db, settings)
    high = db.scalar(select(func.count()).select_from(Complaint).join(ComplaintMark, ComplaintMark.complaint_id == Complaint.id)
                     .where(ComplaintMark.priority.in_(("high", "urgent")), Complaint.status.in_(complaints.OPEN)))
    return {"total": c["all"], "pending": c[ComplaintStatus.SUBMITTED], "under_review": c[ComplaintStatus.UNDER_REVIEW],
            "in_progress": c[ComplaintStatus.IN_PROGRESS], "resolved": c[ComplaintStatus.RESOLVED], "rejected": c[ComplaintStatus.REJECTED],
            "high_priority": high, "overdue": c["overdue"], "overdue_days": settings.complaint_overdue_days}


def workload(db: Session, actor: Actor) -> dict:
    lc = leadership_counts(db, actor)
    sc = tasks.view_counts(db, select(PlatformTask).where(tasks.by_sender(C)))
    s = PlatformTask.status
    row = db.execute(select(PlatformTask).where(tasks.by_sender(C)).with_only_columns(
        func.count(case((s.in_(PENDING_RESPONSE_STATUSES), 1))), func.count(case((s.in_((T.RESPONSE_SUBMITTED, T.INFO_REQUESTED)), 1)))).order_by(None)).one()
    return {
        "from_mayor": lc["from_mayor"], "from_deputy": lc["from_deputy"], "unacknowledged": lc["unacknowledged"], "in_progress": lc["in_progress"],
        "awaiting_department": row[0], "awaiting_review": row[1], "overdue_department": sc["overdue"], "completed_department": sc["completed"],
        "completed_leadership": lc["completed"], "overdue_leadership": lc["overdue"], "drafts": sc["drafts"],
    }


def overview(db: Session, settings: Settings, actor: Actor) -> dict:
    from app.modules.mayor import announcements

    notifications.refresh_commissioner(db, settings, actor)
    j = civic.overview(db)
    ideas_waiting = db.scalar(select(func.count()).select_from(Idea).where(Idea.is_published.is_(True),
                                                                           Idea.status.in_((IdeaStatus.SUBMITTED, IdeaStatus.UNDER_REVIEW))))
    recent = db.scalars(select(MayorNotification).where(MayorNotification.audience == AUDIENCE_COMMISSIONER)
                        .order_by(MayorNotification.created_at.desc(), MayorNotification.id.desc()).limit(5))
    sub = dict(db.execute(select(deputy.DeputySubmission.status, func.count()).where(deputy.DeputySubmission.sender_profile == C)
                          .group_by(deputy.DeputySubmission.status)).all())
    return {
        "complaints": _complaint_stats(db, settings),
        "recurring": len(complaints.list_groups(db, settings)),
        "jan_awaaz": {"total": j["total"], "vimp": j["vimp"], "threshold_reached": j["threshold_reached"]},
        "ideas_awaiting_review": ideas_waiting,
        "workload": workload(db, actor),
        "departments": list_departments(db, settings),
        "attention": _attention(db, settings, actor),
        "notifications": [notifications.out(n) for n in recent],
        "unread": sum(notifications.unread(db, AUDIENCE_COMMISSIONER).values()),
        "announcements": announcements.for_profile(db, actor, area="commissioner"),
        "submissions": {"submitted": sub.get("submitted", 0), "reviewed": sub.get("reviewed", 0)},
        "deadline_days": notifications.DEADLINE_DAYS,
        "is_demo": True,  # prototype records of this portal, not KMC statistics
    }


def badges(db: Session, settings: Settings, actor: Actor) -> dict:
    notifications.refresh_commissioner(db, settings, actor)
    u = notifications.unread(db, AUDIENCE_COMMISSIONER)
    lc = leadership_counts(db, actor)
    return {"tasks": lc["new"] + u["task_response"], "complaints": u["urgent_complaint"] + u["recurring_problem"], "civic": u["vimp_issue"],
            "departments": u["task_overdue"], "notifications": sum(u.values()), "vimp": civic.overview(db)["vimp"]}


# ---------- reports ----------

def _in_range(col, start: date | None, end: date | None):
    conds = []
    if start:
        conds.append(local_date(col) >= start)
    if end:
        conds.append(local_date(col) <= end)
    return and_(*conds) if conds else None


def report(db: Session, settings: Settings, actor: Actor, *, start: date | None, end: date | None, department: str | None, ward: int | None,
           status: str | None) -> dict:
    """Counts of this portal's own records for the chosen filters. Labelled demonstration data; never a KMC report."""
    s = PlatformTask.status
    q = select(PlatformTask).where(PlatformTask.recipient_type == "department", PlatformTask.sent_at.is_not(None))
    cq = complaints.base()
    dept = get_department(db, department) if department else None
    if dept is not None:
        q = q.where(PlatformTask.department_id == dept.id)
        cq = cq.where(Complaint.category.in_(complaint_categories(dept)))
    if ward:
        q = q.where(PlatformTask.ward_number == ward)
        cq = cq.where(Complaint.ward_number == ward)
    if status:
        q = q.where(s == status)
    rng = _in_range(PlatformTask.sent_at, start, end)
    if rng is not None:
        q = q.where(rng)
    crng = _in_range(Complaint.created_at, start, end)
    if crng is not None:
        cq = cq.where(crng)

    rows = db.execute(q.with_only_columns(PlatformTask.department_id, func.count(), func.count(case((s.in_(PENDING_RESPONSE_STATUSES), 1))),
                                          func.count(case((tasks.overdue(), 1))), func.count(case((s.in_((T.COMPLETED, T.CLOSED)), 1))),
                                          func.count(case((s.in_((T.RESPONSE_SUBMITTED, T.INFO_REQUESTED)), 1))))
                      .group_by(PlatformTask.department_id).order_by(None)).all()
    names = {d.id: d for d in _departments(db)}
    by_dept = [{"code": names[r[0]].code, "name_en": names[r[0]].name_en, "name_mr": names[r[0]].name_mr, "assigned": r[1], "pending": r[2],
                "overdue": r[3], "completed": r[4], "awaiting_review": r[5]} for r in rows if r[0] in names]

    cstat = db.execute(cq.with_only_columns(Complaint.ward_number, func.count(), func.count(case((Complaint.status.in_(complaints.OPEN), 1))),
                                            func.count(case((Complaint.status == ComplaintStatus.RESOLVED, 1))), func.count(case((complaints.overdue(settings), 1))))
                       .group_by(Complaint.ward_number).order_by(Complaint.ward_number)).all()
    by_ward = [{"ward": r[0], "total": r[1], "open": r[2], "resolved": r[3], "overdue": r[4]} for r in cstat]
    month = func.to_char(func.timezone("Asia/Kolkata", Complaint.created_at), "YYYY-MM")
    trend = db.execute(cq.with_only_columns(month, func.count(), func.count(case((Complaint.status == ComplaintStatus.RESOLVED, 1))))
                       .group_by(month).order_by(month)).all()

    pending = db.scalars(tasks.loaded(q.where(s.in_(PENDING_RESPONSE_STATUSES)).order_by(PlatformTask.due_date.nulls_last())).limit(50)).unique().all()
    lead_q = _leadership(actor)
    lrng = _in_range(PlatformTask.sent_at, start, end)
    if lrng is not None:
        lead_q = lead_q.where(lrng)
    lead = dict(db.execute(lead_q.with_only_columns(s, func.count()).group_by(s).order_by(None)).all())
    jq = civic.base()
    if ward:
        jq = jq.where(CivicIssue.ward_number == ward)
    if dept is not None:
        jq = jq.where(CivicIssue.category.in_(dept.categories))
    jrng = _in_range(CivicIssue.created_at, start, end)
    if jrng is not None:
        jq = jq.where(jrng)
    issues = dict(db.execute(jq.with_only_columns(CivicIssue.verification_status, func.count()).group_by(CivicIssue.verification_status).order_by(None)).all())
    feas = select(PlatformTask).where(PlatformTask.idea_id.is_not(None), PlatformTask.sent_at.is_not(None))
    feasibility = dict(db.execute(feas.with_only_columns(s, func.count()).group_by(s).order_by(None)).all())
    reports = db.execute(select(TaskResponse, PlatformTask).join(PlatformTask, PlatformTask.id == TaskResponse.task_id)
                         .where(PlatformTask.id.in_(q.with_only_columns(PlatformTask.id)), TaskResponse.kind.in_(("progress_update", "completion_report", "explanation")))
                         .order_by(TaskResponse.id.desc()).limit(30)).all()
    return {
        "filters": {"start": start, "end": end, "department": department, "ward": ward, "status": status},
        "departments": by_dept, "wards": by_ward, "trend": [{"month": m, "submitted": n, "resolved": r} for m, n, r in trend],
        "pending": [tasks.row_out(t) for t in pending], "overdue": [tasks.row_out(t) for t in pending if tasks.is_overdue(t)],
        "leadership": lead, "jan_awaaz": issues, "idea_feasibility": feasibility,
        "progress_reports": [{"kind": r.kind, "body": r.body[:300], "created_at": r.created_at, "task": {"reference": t.reference, "title": t.title,
                              "openable": t.sender_profile == C}} for r, t in reports],
        "generated_at": today(), "is_demo": True,
    }


# ---------- the Commissioner's own audit trail ----------

def audit_log(db: Session, actor: Actor, limit: int, offset: int) -> dict:
    # The workspace's own actions; grants and revocations come from the command line, not from the Commissioner.
    q = select(MayorAuditLog).where(MayorAuditLog.profile_type == C, MayorAuditLog.action.not_in(("profile_authorised", "profile_revoked")))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(MayorAuditLog.id.desc()).limit(limit).offset(offset))
    return {"items": [{"action": a.action, "entity": a.entity, "entity_ref": a.entity_ref, "after": a.after, "created_at": a.created_at} for a in rows],
            "total": total}


def file_of(db: Session, reference: str, file_id, *, sent: bool, actor: Actor) -> TaskFile:
    t = tasks.get_for_sender(db, C, reference) if sent else tasks.get_for_recipient(db, actor, reference)
    return tasks.find_file(t, file_id)


def timeline_cutoff(days: int) -> date:
    return today() - timedelta(days=days)


__all__ = ["API"]
