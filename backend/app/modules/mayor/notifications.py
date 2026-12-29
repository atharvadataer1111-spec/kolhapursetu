"""In-app notifications of the Mayor's workspace. Nothing is sent by SMS or email.

`refresh` looks at the real records and announces each event once: `dedupe_key` is unique in the
database, so opening the workspace again (or twice at the same moment) cannot create a duplicate."""

from datetime import timedelta

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.modules.complaints.models import Complaint
from app.modules.ideas.models import Idea, IdeaStatus
from app.modules.jan_awaaz.models import CLOSED_VERIFICATION, CivicIssue, CivicThresholdEvent
from app.modules.mayor.common import now
from app.modules.mayor.models import (
    AUDIENCE_COMMISSIONER,
    AUDIENCE_DEPUTY,
    AUDIENCE_MAYOR,
    CATEGORIES_OF_AUDIENCE,
    Announcement,
    MayorNotification,
)

NEW_IDEA_DAYS = 30
RELEVANT_SCORE = 60


def push(db: Session, key: str, category: str, priority: str, params: dict, link: str, created_at=None, audience: str = AUDIENCE_MAYOR) -> None:
    """Part of the caller's transaction. Announcing the same event again does nothing."""
    values = {"dedupe_key": key, "category": category, "priority": priority, "params": params, "link": link, "audience": audience}
    if created_at is not None:
        values["created_at"] = created_at
    db.execute(pg_insert(MayorNotification).values(**values).on_conflict_do_nothing(constraint="uq_mayor_notifications_dedupe_key"))


def refresh(db: Session, settings: Settings) -> None:
    from app.modules.mayor import complaints, ideas, tasks

    known = set(db.scalars(select(MayorNotification.dedupe_key)))

    def once(key: str, *args, **kw) -> None:
        if key not in known:
            push(db, key, *args, **kw)

    # Recorded threshold events of Jan Awaaz: one row per issue, created by its escalation engine.
    # Issues closed as rejected or duplicate are not announced, and an open notice about one stops counting as unread.
    closed = CivicIssue.verification_status.in_(tuple(CLOSED_VERIFICATION))
    db.execute(update(MayorNotification).where(MayorNotification.audience == AUDIENCE_MAYOR, MayorNotification.category == "vimp_issue",
                                               MayorNotification.read_at.is_(None),
                                               MayorNotification.params["reference"].astext.in_(select(CivicIssue.reference).where(closed)))
               .values(read_at=now()).execution_options(synchronize_session=False))
    for ev, i in db.execute(select(CivicThresholdEvent, CivicIssue).join(CivicIssue, CivicIssue.id == CivicThresholdEvent.issue_id).where(~closed)):
        once(f"vimp:{ev.id}", "vimp_issue", "urgent",
             {"reference": i.reference, "title": i.title, "ward": i.ward_number, "location": i.location, "supporters": ev.support_count,
              "threshold": ev.threshold_required}, f"/mayor/jan-awaaz/{i.reference}", created_at=ev.created_at)

    for c in db.scalars(select(Complaint).where(complaints.overdue(settings))):
        once(f"overdue:{c.reference}", "overdue_complaint", "important",
             {"reference": c.reference, "title": c.title, "ward": c.ward_number, "days": settings.complaint_overdue_days}, f"/mayor/complaints/{c.reference}")

    complaints.sync_groups(db, settings)
    groups = complaints.list_groups(db, settings)
    for g in groups:
        once(f"recurring:{g['id']}", "recurring_problem", "important",
             {"category": g["category"], "ward": g["ward"], "location": g["location"], "total": g["total"]}, f"/mayor/complaints/recurring/{g['id']}")

    for t in db.scalars(tasks.loaded(select(tasks.PlatformTask).where(tasks.overdue(), tasks.by_sender("mayor")))).unique():
        once(f"task_overdue:{t.reference}:{t.due_date.isoformat()}", "task_overdue", "high" if t.priority in ("high", "urgent") else "important",
             {"reference": t.reference, "title": t.title, "due": t.due_date.isoformat()}, f"/mayor/tasks/{t.reference}")

    fresh = list(db.scalars(select(Idea).where(Idea.is_published.is_(True), Idea.status != IdeaStatus.NOT_ACCEPTED,
                                               Idea.created_at >= now() - timedelta(days=NEW_IDEA_DAYS))))
    for i in fresh:
        once(f"idea:{i.reference}", "new_idea", "normal", {"reference": i.reference, "title": i.title, "ward": i.ward_number},
             f"/mayor/ideas/{i.reference}", created_at=i.created_at)
    if fresh:
        for g in groups:
            for m in ideas.ideas_for(db, ideas.RelatedIn(kind="group", ref=str(g["id"])), limit=3)["ideas"]:
                if m["score"] >= RELEVANT_SCORE:
                    ref = m["idea"]["reference"]
                    once(f"relevant:{g['id']}:{ref}", "relevant_idea", "normal",
                         {"reference": ref, "title": m["idea"]["title"], "location": g["location"], "category": g["category"]}, f"/mayor/ideas/{ref}")

    t = now()
    for a in db.scalars(select(Announcement).where(Announcement.status == "published", Announcement.expires_at <= t)):
        once(f"announcement:{a.id}:expired", "announcement", "normal", {"title": a.title, "event": "expired"}, "/mayor/announcements")
    db.commit()


def out(n: MayorNotification) -> dict:
    return {"id": n.id, "category": n.category, "priority": n.priority, "params": n.params, "link": n.link, "created_at": n.created_at,
            "read": n.read_at is not None}


def unread(db: Session, audience: str = AUDIENCE_MAYOR) -> dict[str, int]:
    counts = dict(db.execute(select(MayorNotification.category, func.count()).where(MayorNotification.audience == audience, MayorNotification.read_at.is_(None))
                             .group_by(MayorNotification.category)).all())
    return {c: counts.get(c, 0) for c in CATEGORIES_OF_AUDIENCE[audience]}


def list_all(db: Session, *, category: str | None, unread_only: bool, limit: int, offset: int, audience: str = AUDIENCE_MAYOR) -> dict:
    q = select(MayorNotification).where(MayorNotification.audience == audience)
    if category:
        q = q.where(MayorNotification.category == category)
    if unread_only:
        q = q.where(MayorNotification.read_at.is_(None))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(MayorNotification.created_at.desc(), MayorNotification.id.desc()).limit(limit).offset(offset))
    counts = unread(db, audience)
    return {"items": [out(n) for n in rows], "total": total, "unread": sum(counts.values()), "unread_by_category": counts}


def mark_read(db: Session, notification_id: int | None, audience: str = AUDIENCE_MAYOR) -> int:
    """None = all. Reading never removes a notification: the history is kept. Each workspace reads only its own."""
    q = update(MayorNotification).where(MayorNotification.audience == audience, MayorNotification.read_at.is_(None))
    if notification_id is not None:
        q = q.where(MayorNotification.id == notification_id)
    n = db.execute(q.values(read_at=now())).rowcount
    db.commit()
    return n


# ---------- the Deputy Mayor's workspace ----------

DEADLINE_DAYS = 2  # "deadline approaching" = due within this many days (a portal setting, not a municipal rule)


# Recipient offices with a workspace of their own, and where a task addressed to them opens there.
RECIPIENT_WORKSPACES = {"deputyMayor": (AUDIENCE_DEPUTY, "/deputy-mayor/tasks/"), "commissioner": (AUDIENCE_COMMISSIONER, "/commissioner/leadership/")}
# Where a sender reads the answers to the tasks it sent.
SENDER_LINKS = {"mayor": (AUDIENCE_MAYOR, "/mayor/tasks/"), "deputy_mayor": (AUDIENCE_DEPUTY, "/deputy-mayor/sent/"),
                "commissioner": (AUDIENCE_COMMISSIONER, "/commissioner/tasks/")}


def to_recipient(db: Session, t, category: str, priority: str, params: dict | None = None) -> None:
    """Tell the recipient's workspace what the sender did on a task addressed to it (Deputy Mayor or Commissioner).
    Tasks addressed to anybody else are not announced: they have no notification centre."""
    import uuid

    target = RECIPIENT_WORKSPACES.get(t.office_code) if t.recipient_type == "office" else None
    if target is None or t.sent_at is None:
        return
    audience, link = target
    push(db, f"{audience}:{category}:{t.reference}:{uuid.uuid4().hex}", category, priority,
         {"reference": t.reference, "title": t.title, "sender": t.sender_profile, **(params or {})}, f"{link}{t.reference}", audience=audience)


def to_sender(db: Session, t, response_id: int, category: str, params: dict) -> None:
    """An answer reaches the workspace that sent the task, and only that one."""
    audience, link = SENDER_LINKS[t.sender_profile]
    key = f"response:{response_id}" if audience == AUDIENCE_MAYOR else f"{audience}:response:{response_id}"
    push(db, key, category, t.priority, params, f"{link}{t.reference}", audience=audience)


def refresh_deputy(db: Session, actor) -> None:
    """Deadlines and announcements, announced once each. Everything else is pushed when the Mayor acts."""
    from app.modules.mayor import announcements, tasks
    from app.modules.mayor.common import today

    known = set(db.scalars(select(MayorNotification.dedupe_key).where(MayorNotification.audience == AUDIENCE_DEPUTY)))

    def once(key: str, *args, **kw) -> None:
        if key not in known:
            push(db, key, *args, audience=AUDIENCE_DEPUTY, **kw)

    pending = select(tasks.PlatformTask).where(tasks._addressed_to(actor), tasks.PlatformTask.status.in_(tasks.PENDING_RESPONSE_STATUSES),
                                               tasks.PlatformTask.due_date.is_not(None), tasks.PlatformTask.due_date <= today() + timedelta(days=DEADLINE_DAYS))
    for t in db.scalars(pending):
        late = t.due_date < today()
        once(f"deputy:{'late' if late else 'due'}:{t.reference}:{t.due_date.isoformat()}", "task_deadline", "high" if late or t.priority in ("high", "urgent") else "important",
             {"reference": t.reference, "title": t.title, "due": t.due_date.isoformat(), "overdue": late}, f"/deputy-mayor/tasks/{t.reference}")
    for a in db.scalars(select(Announcement).where(announcements._for_profile(actor))):
        once(f"deputy:announcement:{a.id}", "announcement", "urgent" if a.priority == "urgent" else "important", {"title": a.title, "event": "published"},
             "/deputy-mayor", created_at=a.publish_at)
    db.commit()

# ---------- the Commissioner's workspace ----------

def refresh_commissioner(db: Session, settings: Settings, actor) -> None:
    """Announce real events once each: deadlines of tasks received, overdue departmental tasks, complaints the
    Mayor marked high or urgent, recurring problems, recorded Jan Awaaz threshold crossings, announcements.
    Nothing here is invented: every notice points at the record it comes from."""
    from app.modules.mayor import announcements, complaints, tasks
    from app.modules.mayor.common import today
    from app.modules.mayor.models import ComplaintMark

    known = set(db.scalars(select(MayorNotification.dedupe_key).where(MayorNotification.audience == AUDIENCE_COMMISSIONER)))

    def once(key: str, *args, **kw) -> None:
        if f"commissioner:{key}" not in known:
            push(db, f"commissioner:{key}", *args, audience=AUDIENCE_COMMISSIONER, **kw)

    P = tasks.PlatformTask
    received = select(P).where(tasks._addressed_to(actor), P.status.in_(tasks.PENDING_RESPONSE_STATUSES), P.due_date.is_not(None),
                               P.due_date <= today() + timedelta(days=DEADLINE_DAYS))
    for t in db.scalars(received):
        late = t.due_date < today()
        once(f"{'late' if late else 'due'}:{t.reference}:{t.due_date.isoformat()}", "task_deadline",
             "high" if late or t.priority in ("high", "urgent") else "important",
             {"reference": t.reference, "title": t.title, "due": t.due_date.isoformat(), "overdue": late, "sender": t.sender_profile},
             f"/commissioner/leadership/{t.reference}")
    for t in db.scalars(select(P).where(tasks.by_sender("commissioner"), tasks.overdue())):
        once(f"task_overdue:{t.reference}:{t.due_date.isoformat()}", "task_overdue", "high" if t.priority in ("high", "urgent") else "important",
             {"reference": t.reference, "title": t.title, "due": t.due_date.isoformat()}, f"/commissioner/tasks/{t.reference}")

    marked = select(Complaint, ComplaintMark).join(ComplaintMark, ComplaintMark.complaint_id == Complaint.id).where(
        ComplaintMark.priority.in_(("high", "urgent")), Complaint.status.in_(complaints.OPEN))
    for c, m in db.execute(marked):
        once(f"complaint:{c.reference}:{m.priority}", "urgent_complaint", "urgent" if m.priority == "urgent" else "high",
             {"reference": c.reference, "title": c.title, "ward": c.ward_number, "priority": m.priority}, f"/commissioner/complaints/{c.reference}")

    complaints.sync_groups(db, settings)
    for g in complaints.list_groups(db, settings):
        once(f"recurring:{g['id']}", "recurring_problem", "important",
             {"category": g["category"], "ward": g["ward"], "location": g["location"], "total": g["total"]},
             f"/commissioner/complaints/recurring/{g['id']}")

    closed = CivicIssue.verification_status.in_(tuple(CLOSED_VERIFICATION))
    for ev, i in db.execute(select(CivicThresholdEvent, CivicIssue).join(CivicIssue, CivicIssue.id == CivicThresholdEvent.issue_id).where(~closed)):
        once(f"vimp:{ev.id}", "vimp_issue", "urgent",
             {"reference": i.reference, "title": i.title, "ward": i.ward_number, "location": i.location, "supporters": ev.support_count,
              "threshold": ev.threshold_required}, f"/commissioner/jan-awaaz/{i.reference}", created_at=ev.created_at)

    for a in db.scalars(select(Announcement).where(announcements._for_profile(actor))):
        once(f"announcement:{a.id}", "announcement", "urgent" if a.priority == "urgent" else "important", {"title": a.title, "event": "published"},
             "/commissioner", created_at=a.publish_at)
    db.commit()