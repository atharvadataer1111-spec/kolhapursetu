"""Complaint Command Centre: citywide reading of the existing complaints, the Mayor's marks, recurring
problems and the resolution review.

The complaint's own status and history belong to the complaints module. Nothing here writes to them."""

from datetime import timedelta

from sqlalchemy import Select, and_, case, exists, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.security import normalise_reference_query
from app.modules.complaints import service as complaints
from app.modules.complaints.models import Complaint, ComplaintAttachment, ComplaintStatus, ComplaintStatusHistory
from app.modules.jan_awaaz.models import CivicDepartment
from app.modules.mayor import recipients
from app.modules.mayor.common import API, CIVIC_OF_COMPLAINT, PRIORITY_RANK, days_since, local_date, now, today
from app.modules.mayor.models import (
    ACTIVE_STATUSES,
    ComplaintMark,
    IdeaProblemLink,
    MayorAuditLog,
    PlatformTask,
    ProblemGroup,
    ProblemGroupMember,
    TaskType,
)
from app.modules.mayor.profiles import Actor, audit
from app.modules.mayor.similarity import Described, cluster
from app.modules.wards.models import Representative

OPEN = (ComplaintStatus.SUBMITTED.value, ComplaintStatus.UNDER_REVIEW.value, ComplaintStatus.IN_PROGRESS.value)
VIEWS = ("unresolved", "overdue", "resolved", "rejected", "monitored", "awaiting_explanation", "important", "linked")
_GROUP_LOCK = 7_310_001


def overdue(settings: Settings):
    return and_(Complaint.status.in_(OPEN), Complaint.created_at < now() - timedelta(days=settings.complaint_overdue_days))


def is_overdue(c: Complaint, settings: Settings) -> bool:
    return c.status in OPEN and c.created_at < now() - timedelta(days=settings.complaint_overdue_days)


def _awaiting_explanation():
    return exists().where(PlatformTask.complaint_id == Complaint.id, PlatformTask.request_type == TaskType.EXPLANATION,
                          PlatformTask.status.in_(ACTIVE_STATUSES))


# ---------- list ----------

def _filters(q: Select, db: Session, settings: Settings, f: dict) -> Select:
    if f.get("q"):
        term, norm = f["q"].strip(), normalise_reference_query(f["q"])
        conds = [Complaint.title.icontains(term, autoescape=True), Complaint.location.icontains(term, autoescape=True)]
        if len(norm) >= 3:
            conds.append(func.replace(Complaint.reference, "-", "").contains(norm, autoescape=True))
        q = q.where(or_(*conds))
    if f.get("category"):
        q = q.where(Complaint.category == f["category"])
    if f.get("ward"):
        q = q.where(Complaint.ward_number == f["ward"])
    if f.get("location"):
        q = q.where(Complaint.location.icontains(f["location"].strip(), autoescape=True))
    r = f.get("responsible")
    if r == "general":
        q = q.where(Complaint.recipient_representative_id.is_(None), Complaint.recipient_office_code.is_(None))
    elif r in ("mayor", "deputyMayor", "commissioner"):
        q = q.where(Complaint.recipient_office_code == r)
    elif r:
        q = q.where(Complaint.recipient_office_code.is_(None),
                    Complaint.recipient_representative_id.in_(select(Representative.id).where(Representative.code == r)))
    if f.get("department"):
        cats = db.scalar(select(CivicDepartment.categories).where(CivicDepartment.code == f["department"])) or []
        q = q.where(Complaint.category.in_([c for c, civic in CIVIC_OF_COMPLAINT.items() if civic.value in cats]))
    if f.get("submitted_from"):
        q = q.where(local_date(Complaint.created_at) >= f["submitted_from"])
    if f.get("submitted_to"):
        q = q.where(local_date(Complaint.created_at) <= f["submitted_to"])
    if f.get("resolved_from") or f.get("resolved_to"):
        h = select(ComplaintStatusHistory.complaint_id).where(ComplaintStatusHistory.to_status == ComplaintStatus.RESOLVED)
        if f.get("resolved_from"):
            h = h.where(local_date(ComplaintStatusHistory.changed_at) >= f["resolved_from"])
        if f.get("resolved_to"):
            h = h.where(local_date(ComplaintStatusHistory.changed_at) <= f["resolved_to"])
        q = q.where(Complaint.id.in_(h))
    if f.get("priority"):
        q = q.where(func.coalesce(ComplaintMark.priority, "normal") == f["priority"])
    if f.get("review"):
        q = q.where(func.coalesce(ComplaintMark.review_status, "not_reviewed") == f["review"])
    if f.get("min_days"):
        q = q.where(Complaint.status.in_(OPEN), local_date(Complaint.created_at) <= today() - timedelta(days=f["min_days"]))
    return q


def _view(q: Select, settings: Settings, status: str | None, view: str | None) -> Select:
    if status:
        q = q.where(Complaint.status == status)
    if view == "unresolved":
        q = q.where(Complaint.status.in_(OPEN))
    elif view == "overdue":
        q = q.where(overdue(settings))
    elif view in ("resolved", "rejected"):
        q = q.where(Complaint.status == view)
    elif view == "monitored":
        q = q.where(ComplaintMark.monitoring.is_(True))
    elif view == "awaiting_explanation":
        q = q.where(_awaiting_explanation())
    elif view == "important":
        q = q.where(ComplaintMark.priority.in_(("important", "high", "urgent")), Complaint.status.in_(OPEN))
    elif view == "linked":  # the subject of at least one task the Mayor sent
        q = q.where(exists().where(PlatformTask.complaint_id == Complaint.id, PlatformTask.sent_at.is_not(None)))
    return q


def base() -> Select:
    return select(Complaint).outerjoin(ComplaintMark, ComplaintMark.complaint_id == Complaint.id)


def counts(db: Session, settings: Settings, q: Select | None = None) -> dict[str, int]:
    """One pass over the (filtered) complaints: all, each status, and overdue."""
    q = base() if q is None else q
    row = db.execute(q.with_only_columns(
        func.count(Complaint.id), *(func.count(case((Complaint.status == s.value, 1))) for s in ComplaintStatus),
        func.count(case((overdue(settings), 1)))).order_by(None)).one()
    return dict(zip(["all", *(s.value for s in ComplaintStatus), "overdue"], row, strict=True))


def _resolved_at(c: Complaint):
    return next((h.changed_at for h in reversed(c.history) if h.to_status == ComplaintStatus.RESOLVED), None)


def row_out(c: Complaint, mark: ComplaintMark | None, settings: Settings, departments: dict, open_tasks: int = 0) -> dict:
    out = complaints.to_summary(c).model_dump()
    out.update(
        location=c.location, priority=mark.priority if mark else "normal", monitoring=bool(mark and mark.monitoring),
        review_status=mark.review_status if mark else "not_reviewed", overdue=is_overdue(c, settings),
        pending_days=days_since(c.created_at) if c.status in OPEN else None, resolved_at=_resolved_at(c),
        department=departments.get(c.category), open_tasks=open_tasks,
    )
    return out


def _marks(db: Session, ids: list) -> dict:
    return {m.complaint_id: m for m in db.scalars(select(ComplaintMark).where(ComplaintMark.complaint_id.in_(ids)))} if ids else {}


def _open_tasks(db: Session, ids: list) -> dict:
    if not ids:
        return {}
    return dict(db.execute(select(PlatformTask.complaint_id, func.count()).where(PlatformTask.complaint_id.in_(ids), PlatformTask.status.in_(ACTIVE_STATUSES))
                           .group_by(PlatformTask.complaint_id)).all())


def rows_out(db: Session, settings: Settings, rows: list[Complaint]) -> list[dict]:
    ids = [c.id for c in rows]
    marks, tasks, depts = _marks(db, ids), _open_tasks(db, ids), recipients.departments_by_category(db)
    return [row_out(c, marks.get(c.id), settings, depts, tasks.get(c.id, 0)) for c in rows]


def _order(sort: str):
    rank = case(PRIORITY_RANK, value=func.coalesce(ComplaintMark.priority, "normal"))
    if sort == "priority":
        return (rank, Complaint.created_at)
    return (Complaint.created_at if sort == "oldest" else Complaint.created_at.desc(),)


def list_complaints(db: Session, settings: Settings, *, status: str | None, view: str | None, sort: str, limit: int, offset: int, **filters) -> dict:
    filtered = _filters(base(), db, settings, filters)
    q = _view(filtered, settings, status, view)
    total = db.scalar(select(func.count()).select_from(q.with_only_columns(Complaint.id).order_by(None).subquery()))
    rows = list(db.scalars(complaints._with_relations(q).order_by(*_order(sort), Complaint.id).limit(limit).offset(offset)))
    return {"items": rows_out(db, settings, rows), "total": total, "counts": counts(db, settings, filtered),
            "overdue_days": settings.complaint_overdue_days}


# ---------- one complaint ----------

def get(db: Session, reference: str) -> Complaint:
    c = db.scalar(complaints._with_relations(select(Complaint).where(Complaint.reference == reference.upper())))
    if c is None:
        raise api_error(404, "not_found", "Complaint not found.")
    return c


def attachment(db: Session, c: Complaint, attachment_id) -> ComplaintAttachment:
    a = next((a for a in c.attachments if a.id == attachment_id), None)
    if a is None:
        raise api_error(404, "not_found", "Attachment not found.")
    return a


def group_of(db: Session, complaint_id) -> ProblemGroup | None:
    return db.scalar(select(ProblemGroup).join(ProblemGroupMember, ProblemGroupMember.group_id == ProblemGroup.id)
                     .where(ProblemGroupMember.complaint_id == complaint_id, ProblemGroupMember.excluded.is_(False)))


def detail(db: Session, settings: Settings, reference: str, sender: str | None = "mayor") -> dict:
    """`sender`: whose tasks about this complaint are listed (None = every workspace's; the caller then limits them)."""
    from app.modules.mayor import tasks  # tasks imports this module

    c = get(db, reference)
    out = rows_out(db, settings, [c])[0]
    full = complaints.to_detail(c).model_dump()
    out.update(description=full["description"], history=full["history"],
               attachments=[{**a, "url": f"{API}/mayor/complaints/{c.reference}/attachments/{a['id']}"} for a in full["attachments"]])
    found = select(PlatformTask).where(PlatformTask.complaint_id == c.id)
    found = found if sender is None else found.where(tasks.by_sender(sender))
    related = db.scalars(tasks.loaded(found).order_by(PlatformTask.created_at.desc())).unique().all()
    out["tasks"] = [tasks.row_out(t) for t in related]
    mark = db.get(ComplaintMark, c.id)
    resolved = next((h for h in reversed(c.history) if h.to_status == ComplaintStatus.RESOLVED), None)
    evidence = [tasks.file_out(t, f, "mayor") for t in related for r in t.responses if r.kind == "completion_report" for f in t.files if f.response_id == r.id]
    out["resolution"] = None if resolved is None else {
        "resolved_at": resolved.changed_at, "remarks": resolved.remarks, "recorded_by": complaints._changed_by(resolved, c), "evidence": evidence,
        # Said plainly instead of implied: the complaint process does not collect evidence by itself.
        "has_evidence": bool(evidence),
    }
    out["review"] = {"status": mark.review_status if mark else "not_reviewed", "note": mark.review_note if mark else None,
                     "updated_at": mark.updated_at if mark and mark.review_status != "not_reviewed" else None}
    group = group_of(db, c.id)
    out["group"] = {"id": group.id, "location": group.location, "review_status": group.review_status} if group else None
    links = db.scalars(select(IdeaProblemLink).where(IdeaProblemLink.complaint_id == c.id, IdeaProblemLink.removed_at.is_(None))).all()
    out["ideas"] = [{"reference": x.idea.reference, "title": x.idea.title} for x in links if x.idea.is_published]
    out["actions"] = [{"action": a.action, "before": a.before, "after": a.after, "created_at": a.created_at} for a in db.scalars(
        select(MayorAuditLog).where(MayorAuditLog.entity == "complaint", MayorAuditLog.entity_ref == c.reference).order_by(MayorAuditLog.id.desc()).limit(50))]
    return out


def _mark(db: Session, actor: Actor, c: Complaint) -> ComplaintMark:
    db.scalar(select(Complaint.id).where(Complaint.id == c.id).with_for_update())  # serialise two edits of one complaint's mark
    m = db.get(ComplaintMark, c.id)
    if m is None:
        m = ComplaintMark(complaint_id=c.id, priority="normal", monitoring=False, review_status="not_reviewed", updated_by_id=actor.user.id)
        db.add(m)
    m.updated_by_id = actor.user.id
    return m


def set_priority(db: Session, settings: Settings, actor: Actor, reference: str, priority: str, monitoring: bool | None) -> dict:
    from app.modules.mayor import notifications

    c = get(db, reference)
    m = _mark(db, actor, c)
    before = {"priority": m.priority, "monitoring": m.monitoring}
    m.priority = priority
    if monitoring is not None:
        m.monitoring = monitoring
    after = {"priority": m.priority, "monitoring": m.monitoring}
    if before != after:
        audit(db, actor, "priority_set", "complaint", c.reference, before=before, after=after)
        if priority == "urgent" and before["priority"] != "urgent" and c.status in OPEN:
            notifications.push(db, f"urgent:{c.reference}", "urgent_complaint", "urgent",
                               {"reference": c.reference, "title": c.title, "ward": c.ward_number}, f"/mayor/complaints/{c.reference}")
    db.commit()
    db.expire_all()
    return detail(db, settings, reference)


def review(db: Session, settings: Settings, actor: Actor, reference: str, review_status: str, note: str) -> dict:
    """The Mayor's own review of a finished complaint. The complaint keeps its recorded status."""
    c = get(db, reference)
    if c.status in OPEN:
        raise api_error(409, "not_finished", "Only a resolved or rejected complaint can be reviewed. Use a request for open complaints.")
    m = _mark(db, actor, c)
    before = {"review_status": m.review_status, "note": m.review_note}
    m.review_status, m.review_note = review_status, note
    audit(db, actor, "resolution_review", "complaint", c.reference, before=before, after={"review_status": review_status, "note": note})
    db.commit()
    db.expire_all()
    return detail(db, settings, reference)


# ---------- recurring problems ----------

def sync_groups(db: Session, settings: Settings) -> None:
    """Bring the stored groups up to date with the complaints. Idempotent; the caller commits.

    Existing groups keep their identity and the reviewer's decisions: a complaint already in a group
    stays there, and one excluded from a group is never put back into it automatically."""
    if not db.scalar(select(func.pg_try_advisory_xact_lock(_GROUP_LOCK))):
        return  # another request is doing exactly this
    since = now() - timedelta(days=settings.recurring_window_days)
    rows = db.execute(select(Complaint.id, Complaint.category, Complaint.ward_number, Complaint.location, Complaint.title, Complaint.description)
                      .where(Complaint.created_at >= since, Complaint.status != ComplaintStatus.REJECTED)
                      .order_by(Complaint.created_at, Complaint.id)).all()
    member_of: dict = {}
    excluded: set = set()
    for gid, cid, out in db.execute(select(ProblemGroupMember.group_id, ProblemGroupMember.complaint_id, ProblemGroupMember.excluded)):
        if out:
            excluded.add((gid, cid))
        else:
            member_of[cid] = gid
    buckets: dict[tuple, list] = {}
    for r in rows:
        buckets.setdefault((r.category, r.ward_number), []).append(r)
    for (category, ward), bucket in buckets.items():
        if len(bucket) < settings.recurring_min_complaints or all(r.id in member_of for r in bucket):
            continue
        for found in cluster([(r, Described.of(r.title, r.description, r.location)) for r in bucket]):
            existing = sorted({member_of[r.id] for r in found if r.id in member_of})
            if existing:
                gid = existing[0]
            elif len(found) >= settings.recurring_min_complaints and not any(cid == r.id for r in found for _, cid in excluded):
                g = ProblemGroup(category=category, ward_number=ward, location=found[0].location)
                db.add(g)
                db.flush()
                gid = g.id
            else:
                continue
            for r in found:
                if r.id not in member_of and (gid, r.id) not in excluded:
                    db.add(ProblemGroupMember(group_id=gid, complaint_id=r.id))
                    member_of[r.id] = gid
    db.flush()


def _trend(dates: list) -> dict:
    d30, d60 = now() - timedelta(days=30), now() - timedelta(days=60)
    recent, before = sum(d >= d30 for d in dates), sum(d60 <= d < d30 for d in dates)
    return {"last_30_days": recent, "previous_30_days": before,
            "direction": "rising" if recent > before else "falling" if recent < before else "steady"}


def _tally(items: list[Complaint], settings: Settings) -> dict:
    by = {s.value: sum(c.status == s for c in items) for s in ComplaintStatus}
    dates = [c.created_at for c in items]
    return {"total": len(items), "pending": by["submitted"] + by["under_review"], "in_progress": by["in_progress"], "resolved": by["resolved"],
            "rejected": by["rejected"], "open": by["submitted"] + by["under_review"] + by["in_progress"],
            "overdue": sum(is_overdue(c, settings) for c in items),
            "first_at": min(dates) if dates else None, "last_at": max(dates) if dates else None, "trend": _trend(dates)}


def group_out(g: ProblemGroup, settings: Settings, since=None) -> dict:
    items = [m.complaint for m in g.members if not m.excluded and (since is None or m.complaint.created_at >= since)]
    return {"id": g.id, "category": g.category, "ward": g.ward_number, "location": g.location, "review_status": g.review_status,
            "priority": g.priority, **_tally(items, settings)}


def _groups(q: Select) -> Select:
    return q.options(selectinload(ProblemGroup.members).selectinload(ProblemGroupMember.complaint))


def list_groups(db: Session, settings: Settings, *, category: str | None = None, ward: int | None = None, days: int | None = None,
                include_dismissed: bool = False) -> list[dict]:
    q = _groups(select(ProblemGroup))
    if category:
        q = q.where(ProblemGroup.category == category)
    if ward:
        q = q.where(ProblemGroup.ward_number == ward)
    if not include_dismissed:
        q = q.where(ProblemGroup.review_status != "dismissed")
    since = now() - timedelta(days=days) if days else None
    out = [group_out(g, settings, since) for g in db.scalars(q)]
    # Below the minimum (after exclusions, or within the chosen period) it is no longer a recurring problem.
    out = [g for g in out if g["total"] >= settings.recurring_min_complaints]
    return sorted(out, key=lambda g: (PRIORITY_RANK[g["priority"]], -g["open"], -g["total"], g["id"]))


def patterns(db: Session, settings: Settings, *, by: str, category: str | None = None, ward: int | None = None, days: int | None = None) -> list[dict]:
    """Plain volumes by prabhag, category or month. These are counts, not a claim of one shared problem."""
    q = select(Complaint).where(Complaint.status != ComplaintStatus.REJECTED)
    if category:
        q = q.where(Complaint.category == category)
    if ward:
        q = q.where(Complaint.ward_number == ward)
    if days:
        q = q.where(Complaint.created_at >= now() - timedelta(days=days))
    buckets: dict[tuple, list[Complaint]] = {}
    for c in db.scalars(q):
        month = c.created_at.strftime("%Y-%m") if by == "month" else None
        buckets.setdefault((c.category, c.ward_number if by == "prabhag" else None, month), []).append(c)
    out = [{"category": k[0], "ward": k[1], "month": k[2], **_tally(v, settings)} for k, v in buckets.items() if len(v) >= settings.recurring_min_complaints]
    return sorted(out, key=lambda x: (-x["open"], -x["total"], x["category"]))


def get_group(db: Session, group_id: int, *, lock: bool = False) -> ProblemGroup:
    q = _groups(select(ProblemGroup).where(ProblemGroup.id == group_id))
    g = db.scalar(q.with_for_update(of=ProblemGroup) if lock else q)
    if g is None:
        raise api_error(404, "not_found", "Recurring problem not found.")
    return g


def group_detail(db: Session, settings: Settings, group_id: int, sender: str | None = "mayor") -> dict:
    from app.modules.mayor import tasks

    g = get_group(db, group_id)
    ids = {m.complaint_id: m.excluded for m in g.members}
    rows = list(db.scalars(complaints._with_relations(select(Complaint).where(Complaint.id.in_(ids))).order_by(Complaint.created_at.desc())))
    out = group_out(g, settings)
    items = rows_out(db, settings, rows)
    flags = {c.reference: ids[c.id] for c in rows}
    out["complaints"] = [i for i in items if not flags[i["reference"]]]
    out["excluded"] = [i for i in items if flags[i["reference"]]]
    found = select(PlatformTask).where(PlatformTask.group_id == g.id)
    found = found if sender is None else found.where(tasks.by_sender(sender))
    out["tasks"] = [tasks.row_out(t) for t in db.scalars(tasks.loaded(found).order_by(PlatformTask.created_at.desc())).unique()]
    links = db.scalars(select(IdeaProblemLink).where(IdeaProblemLink.group_id == g.id, IdeaProblemLink.removed_at.is_(None))).all()
    out["ideas"] = [{"reference": x.idea.reference, "title": x.idea.title} for x in links if x.idea.is_published]
    return out


def review_group(db: Session, settings: Settings, actor: Actor, group_id: int, body) -> dict:
    g = get_group(db, group_id, lock=True)
    before = {"review_status": g.review_status, "priority": g.priority}
    if body.review_status is not None:
        g.review_status = body.review_status
        g.reviewed_by_id = actor.user.id
    if body.priority is not None:
        g.priority = body.priority
    members = {m.complaint.reference: m for m in g.members}
    changed: dict[str, list[str]] = {"excluded": [], "included": []}
    for refs, value, key in ((body.exclude or [], True, "excluded"), (body.include or [], False, "included")):
        for ref in refs:
            m = members.get(ref.upper())
            if m is None:
                raise api_error(422, "not_in_group", "That complaint is not part of this group.")
            if m.excluded != value:
                if not value and db.scalar(select(ProblemGroupMember.group_id).where(
                        ProblemGroupMember.complaint_id == m.complaint_id, ProblemGroupMember.excluded.is_(False))) is not None:
                    raise api_error(409, "in_another_group", "That complaint now belongs to another recurring problem.")
                m.excluded = value
                changed[key].append(ref.upper())
    audit(db, actor, "group_reviewed", "group", g.id, before=before,
          after={"review_status": g.review_status, "priority": g.priority, **{k: v for k, v in changed.items() if v}})
    db.commit()
    db.expire_all()
    return group_detail(db, settings, group_id)


def by_ward(db: Session, settings: Settings) -> list[dict]:
    rows = db.execute(select(Complaint.ward_number, func.count(), func.count(case((Complaint.status.in_(OPEN), 1))), func.count(case((overdue(settings), 1))))
                      .group_by(Complaint.ward_number).order_by(Complaint.ward_number)).all()
    return [{"ward": w, "total": t, "open": o, "overdue": d} for w, t, o, d in rows]
