"""The Deputy Mayor's workspace.

Nothing here is a copy. The tasks are the Mayor's own coordination tasks addressed to the Deputy Mayor's
office (tasks._addressed_to), and complaints, ideas and Jan Awaaz issues are read from their modules.

Within this platform the Mayor ranks first and the Deputy Mayor second: the Deputy Mayor answers the
Mayor's tasks through the recipient workflow (tasks.RECIPIENT_TRANSITIONS) and can never change a task's
priority, due date, owner or history. What the Deputy Mayor sends the other way is a `DeputySubmission`:
an observation or recommendation about one existing record, which decides nothing by itself."""

from datetime import timedelta

from sqlalchemy import Select, case, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.security import normalise_reference_query
from app.modules.mayor import civic, complaints, ideas, notifications, tasks
from app.modules.mayor.common import PRIORITY_RANK, now, today
from app.modules.mayor.models import (
    ACTIVE_STATUSES,
    AUDIENCE_COMMISSIONER,
    AUDIENCE_DEPUTY,
    AUDIENCE_MAYOR,
    OFFICE_OF_PROFILE,
    DeputySubmission,
    MayorNotification,
    PlatformTask,
    ProfileType,
    TaskStatus,
)
from app.modules.mayor.profiles import Actor, audit
from app.modules.mayor.schemas import RelatedIn, SubmissionIn

T = TaskStatus
VIEWS = ("new", "accepted", "in_progress", "info_requested", "response_submitted", "completed", "overdue")
DEPUTY_RECIPIENT = f"office:{OFFICE_OF_PROFILE[ProfileType.DEPUTY_MAYOR]}"
SUBMISSIONS_PER_HOUR = 30


# ---------- tasks ----------

def _view(q: Select, view: str | None) -> Select:
    s = PlatformTask.status
    cond = {
        "new": s.in_((T.CREATED, T.AWAITING_RESPONSE)), "accepted": s == T.ACCEPTED, "in_progress": s == T.IN_PROGRESS,
        "info_requested": s == T.INFO_REQUESTED, "response_submitted": s == T.RESPONSE_SUBMITTED, "completed": s.in_((T.COMPLETED, T.CLOSED)),
        "overdue": tasks.overdue(),
    }.get(view or "")
    return q if cond is None else q.where(cond)


def counts(db: Session, actor: Actor) -> dict[str, int]:
    s = PlatformTask.status
    q = select(PlatformTask).where(tasks._addressed_to(actor))
    views = [func.count(case((_view(select(PlatformTask), v).whereclause, 1))) for v in VIEWS]
    row = db.execute(q.with_only_columns(
        func.count(PlatformTask.id), *views,
        func.count(case((s.in_(ACTIVE_STATUSES) & PlatformTask.priority.in_(("high", "urgent")), 1))),
        func.count(case((s.in_(ACTIVE_STATUSES) & PlatformTask.acknowledged_at.is_(None), 1)))).order_by(None)).one()
    return dict(zip(("all", *VIEWS, "high_priority", "unacknowledged"), row, strict=True))


def task_row(t: PlatformTask) -> dict:
    return {**tasks.row_out(t), "instructions": t.instructions}


def _ordered(q: Select) -> Select:
    # Overdue first, then the Mayor's priority, then the latest assignment.
    return q.order_by(case((tasks.overdue(), 0), else_=1), case(PRIORITY_RANK, value=PlatformTask.priority), PlatformTask.sent_at.desc(), PlatformTask.id)


def list_tasks(db: Session, actor: Actor, *, view: str | None, q: str | None, limit: int, offset: int) -> dict:
    found = _view(select(PlatformTask).where(tasks._addressed_to(actor)), view)
    if q and q.strip():
        term, norm = q.strip(), normalise_reference_query(q)
        conds = [PlatformTask.title.icontains(term, autoescape=True)]
        if len(norm) >= 3:
            conds.append(func.replace(PlatformTask.reference, "-", "").contains(norm, autoescape=True))
        found = found.where(or_(*conds))
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(PlatformTask.id).subquery()))
    rows = db.scalars(tasks.loaded(_ordered(found)).limit(limit).offset(offset)).unique().all()
    return {"items": [task_row(t) for t in rows], "total": total, "counts": counts(db, actor)}


def detail(db: Session, settings: Settings, actor: Actor, reference: str) -> dict:
    return tasks.detail_out(db, settings, tasks.get_for_recipient(db, actor, reference), "deputy-mayor")


def overview(db: Session, settings: Settings, actor: Actor) -> dict:
    from app.modules.mayor import announcements

    notifications.refresh_deputy(db, actor)
    mine = select(PlatformTask).where(tasks._addressed_to(actor))
    active = mine.where(PlatformTask.status.in_(ACTIVE_STATUSES))
    # "Priority Instructions from Mayor": urgent and high first, then the latest assignment.
    instructions = db.scalars(tasks.loaded(active.order_by(case(PRIORITY_RANK, value=PlatformTask.priority), PlatformTask.sent_at.desc(), PlatformTask.id))
                              .limit(6)).unique().all()
    upcoming = db.scalars(tasks.loaded(mine.where(PlatformTask.status.in_(tasks.PENDING_RESPONSE_STATUSES), PlatformTask.due_date.is_not(None),
                                                  PlatformTask.due_date >= today())
                                       .order_by(PlatformTask.due_date, PlatformTask.id)).limit(5)).unique().all()
    recent = db.scalars(select(MayorNotification).where(MayorNotification.audience == AUDIENCE_DEPUTY)
                        .order_by(MayorNotification.created_at.desc(), MayorNotification.id.desc()).limit(5))
    sub = dict(db.execute(select(DeputySubmission.status, func.count()).where(DeputySubmission.sender_profile == ProfileType.DEPUTY_MAYOR)
                          .group_by(DeputySubmission.status)).all())
    sent = tasks.view_counts(db, select(PlatformTask).where(tasks.by_sender(ProfileType.DEPUTY_MAYOR)))
    return {
        "counts": counts(db, actor),
        "priority_instructions": [task_row(t) for t in instructions],
        "upcoming": [task_row(t) for t in upcoming],
        "notifications": [notifications.out(n) for n in recent],
        "unread": sum(notifications.unread(db, AUDIENCE_DEPUTY).values()),
        "announcements": announcements.for_profile(db, actor, area="deputy-mayor"),
        "vimp": civic.overview(db)["vimp"],
        "submissions": {"submitted": sub.get("submitted", 0), "reviewed": sub.get("reviewed", 0)},
        "sent": {"active": sent["active"], "submitted": sent["submitted"], "overdue": sent["overdue"], "completed": sent["completed"]},
        "deadline_days": notifications.DEADLINE_DAYS,
    }


def badges(db: Session, actor: Actor) -> dict:
    notifications.refresh_deputy(db, actor)
    c = counts(db, actor)
    return {"tasks": c["new"], "notifications": sum(notifications.unread(db, AUDIENCE_DEPUTY).values()), "vimp": civic.overview(db)["vimp"]}


# ---------- records, read with the Deputy Mayor's limits ----------

def _own_tasks(rows: list[dict]) -> tuple[list[dict], int]:
    """Tasks the Mayor addressed to the Deputy Mayor are shown; the Mayor's tasks to others are only counted."""
    own = [r for r in rows if r["recipient"]["id"] == DEPUTY_RECIPIENT and r["sent_at"] is not None]
    return own, sum(1 for r in rows if r["sent_at"] is not None) - len(own)


def _limit(out: dict, db: Session, kind: str, record_id) -> dict:
    out["tasks"], out["other_tasks"] = _own_tasks(out.get("tasks", []))
    out["submissions"] = list_submissions(db, related=(kind, record_id), sender=ProfileType.DEPUTY_MAYOR, limit=50, offset=0)["items"]
    return out


def complaint_detail(db: Session, settings: Settings, reference: str) -> dict:
    out = complaints.detail(db, settings, reference)
    c = complaints.get(db, reference)
    out.pop("actions", None)  # the Mayor's own action log
    out["review"] = {"status": out["review"]["status"], "note": None, "updated_at": None}  # the Mayor's review note stays private
    out["attachments"] = [{**a, "url": a["url"].replace("/mayor/complaints/", "/deputy-mayor/complaints/")} for a in out["attachments"]]
    if out["resolution"] is not None:
        out["resolution"]["evidence"] = []  # files of tasks addressed to others
    return _limit(out, db, "complaint", c.id)


def group_detail(db: Session, settings: Settings, group_id: int) -> dict:
    return _limit(complaints.group_detail(db, settings, group_id), db, "group", group_id)


def idea_detail(db: Session, settings: Settings, reference: str) -> dict:
    out = ideas.detail(db, settings, reference)
    out["consideration_note"] = None  # the Mayor's own note
    return _limit(out, db, "idea", ideas.get(db, reference).id)


def issue_detail(db: Session, settings: Settings, reference: str) -> dict:
    return _limit(civic.detail(db, settings, reference), db, "issue", civic.get(db, reference).id)


def complaint_summary(db: Session, settings: Settings) -> dict:
    c = complaints.counts(db, settings)
    view = lambda v: db.scalar(select(func.count()).select_from(  # noqa: E731
        complaints._view(complaints.base(), settings, None, v).with_only_columns(complaints.Complaint.id).order_by(None).subquery()))
    return {
        "total": c["all"], "resolved": c["resolved"], "overdue": c["overdue"], "unresolved": view("unresolved"), "important": view("important"),
        "linked": view("linked"), "overdue_days": settings.complaint_overdue_days,
        "by_prabhag": complaints.by_ward(db, settings), "recurring": complaints.list_groups(db, settings)[:6],
    }


# ---------- submissions to the Mayor ----------

def _record(x: DeputySubmission) -> dict:
    if x.complaint is not None:
        return {"kind": "complaint", "ref": x.complaint.reference, "title": x.complaint.title, "ward": x.complaint.ward_number}
    if x.idea is not None:
        return {"kind": "idea", "ref": x.idea.reference, "title": x.idea.title, "ward": x.idea.ward_number}
    if x.issue is not None:
        return {"kind": "issue", "ref": x.issue.reference, "title": x.issue.title, "ward": x.issue.ward_number}
    if x.department is not None:
        return {"kind": "department", "ref": x.department.code, "title": x.department.name_en, "title_mr": x.department.name_mr, "ward": None}
    if x.project is not None:
        return {"kind": "project", "ref": x.project.code, "title": x.project.name_en, "title_mr": x.project.name_mr, "ward": x.project.ward_number}
    return {"kind": "group", "ref": str(x.group.id), "title": x.group.location, "ward": x.group.ward_number}


def submission_out(x: DeputySubmission) -> dict:
    return {"id": x.id, "kind": x.kind, "body": x.body, "status": x.status, "related": _record(x), "created_at": x.created_at,
            "mayor_reply": x.mayor_reply, "reviewed_at": x.reviewed_at, "is_demo": x.authorization.is_demo, "sender": x.sender_profile}


def _loaded(q: Select) -> Select:
    return q.options(joinedload(DeputySubmission.complaint), joinedload(DeputySubmission.idea), joinedload(DeputySubmission.issue),
                     joinedload(DeputySubmission.group), joinedload(DeputySubmission.department), joinedload(DeputySubmission.project),
                     joinedload(DeputySubmission.authorization))


def list_submissions(db: Session, *, status: str | None = None, related: tuple | None = None, sender: str | None = None, limit: int,
                     offset: int) -> dict:
    """`sender` None = every sender's (the Mayor's view); each sender lists only its own."""
    q = select(DeputySubmission)
    if sender:
        q = q.where(DeputySubmission.sender_profile == sender)
    if status:
        q = q.where(DeputySubmission.status == status)
    if related is not None:
        q = q.where(getattr(DeputySubmission, f"{related[0]}_id") == related[1])
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(_loaded(q).order_by(DeputySubmission.id.desc()).limit(limit).offset(offset)).all()
    waiting = select(func.count()).where(DeputySubmission.status == "submitted")
    pending = db.scalar(waiting.where(DeputySubmission.sender_profile == sender) if sender else waiting)
    return {"items": [submission_out(x) for x in rows], "total": total, "pending": pending}


def _record_columns(db: Session, kind: str, ref: str) -> tuple[dict, str]:
    """Foreign key and title of one existing record; unknown records are refused."""
    from app.modules.funds.models import DevelopmentProject
    from app.modules.jan_awaaz.models import CivicDepartment

    if kind == "department":
        d = db.scalar(select(CivicDepartment).where(CivicDepartment.code == ref, CivicDepartment.is_active.is_(True)))
        if d is None:
            raise api_error(422, "related_unknown", "The related record was not found.")
        return {"department_id": d.id}, d.name_en
    if kind == "project":
        p = db.scalar(select(DevelopmentProject).where(DevelopmentProject.code == ref.upper()))
        if p is None:
            raise api_error(422, "related_unknown", "The related record was not found.")
        return {"project_id": p.id}, p.name_en
    link = tasks._related(db, RelatedIn(kind=kind, ref=ref))
    row = link.pop("_row")
    return link, row.location if kind == "group" else row.title


def create_submission(db: Session, actor: Actor, kind: str, related_kind: str, related_ref: str, body: str) -> dict:
    """Shared by the Deputy Mayor and the Commissioner: one record, one text, one notification to the Mayor."""
    recent = db.scalar(select(func.count()).where(DeputySubmission.submitted_by_id == actor.user.id, DeputySubmission.created_at >= now() - timedelta(hours=1)))
    if recent >= SUBMISSIONS_PER_HOUR:
        raise api_error(429, "rate_limited", "Too many submissions in the last hour. Please try again later.")
    link, title = _record_columns(db, related_kind, related_ref)
    x = DeputySubmission(kind=kind, body=body, authorization_id=actor.auth.id, submitted_by_id=actor.user.id, sender_profile=actor.type, **link)
    db.add(x)
    db.flush()
    ref = related_ref if related_kind in ("department", "group") else related_ref.upper()
    audit(db, actor, f"{actor.type}_submission", related_kind, ref, after={"submission": x.id, "kind": kind})
    notifications.push(db, f"deputy_submission:{x.id}", "deputy_submission", "important" if kind in ("priority_request", "escalation", "verification_flag") else "normal",
                       {"id": x.id, "kind": kind, "title": title, "related_kind": related_kind, "related_ref": ref, "sender": actor.type},
                       "/mayor/deputy-submissions", audience=AUDIENCE_MAYOR)
    db.commit()
    return submission_out(db.scalars(_loaded(select(DeputySubmission).where(DeputySubmission.id == x.id))).one())


def submit(db: Session, actor: Actor, data: SubmissionIn) -> dict:
    return create_submission(db, actor, data.kind, data.related.kind, data.related.ref, data.body)


def review(db: Session, actor: Actor, submission_id: int, reply: str) -> dict:
    """The Mayor's reply. The Deputy Mayor's text is never changed."""
    x = db.scalar(select(DeputySubmission).where(DeputySubmission.id == submission_id).with_for_update())
    if x is None:
        raise api_error(404, "not_found", "Submission not found.")
    if x.status == "reviewed":
        raise api_error(409, "already_reviewed", "This submission was already reviewed.")
    x.status, x.mayor_reply, x.reviewed_at, x.reviewed_by_id = "reviewed", reply, now(), actor.user.id
    audit(db, actor, "deputy_submission_reviewed", "deputy_submission", x.id, after={"reply": reply})
    db.flush()
    out = submission_out(db.scalars(_loaded(select(DeputySubmission).where(DeputySubmission.id == x.id))).one())
    audience, link = ((AUDIENCE_COMMISSIONER, "/commissioner/submissions") if x.sender_profile == ProfileType.COMMISSIONER
                      else (AUDIENCE_DEPUTY, "/deputy-mayor/submissions"))
    notifications.push(db, f"{"deputy" if audience == AUDIENCE_DEPUTY else audience}:submission_reviewed:{x.id}", "task_reviewed", "normal",
                       {"submission": x.id, "kind": x.kind, "title": out["related"]["title"], "remarks": reply}, link, audience=audience)
    db.commit()
    return out


# ---------- tasks the Deputy Mayor sent to the Commissioner ----------

def list_sent(db: Session, *, view: str | None, q: str | None, limit: int, offset: int) -> dict:
    return tasks.list_tasks(db, view=view, q=q, sender=ProfileType.DEPUTY_MAYOR, limit=limit, offset=offset)


def sent_detail(db: Session, settings: Settings, reference: str) -> dict:
    return tasks.detail_out(db, settings, tasks.get_for_sender(db, ProfileType.DEPUTY_MAYOR, reference), "deputy-mayor/sent", as_sender=True)