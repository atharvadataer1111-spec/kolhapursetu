"""Jan Awaaz Command Centre: a view over the existing issues, thresholds, representations and dispatch
records. Nothing is copied and no Jan Awaaz state is changed from here.

VIMP alert: an issue whose REAL threshold event is recorded, and whose representation has not yet been
recorded as submitted to an authority. The condition is computed from the issue every time, so opening or
reading an alert cannot dismiss it; only progress recorded with evidence (or closing the issue) can."""

from sqlalchemy import Select, and_, case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.security import normalise_reference_query
from app.modules.jan_awaaz import service as ja
from app.modules.jan_awaaz.models import CLOSED_VERIFICATION, CivicEscalation, CivicIssue, Dispatch, SupportStatus, Verification
from app.modules.mayor.models import IdeaProblemLink, PlatformTask

NOT_YET_SUBMITTED = (Dispatch.PENDING_VERIFICATION, Dispatch.AWAITING_DISPATCH, Dispatch.RETURNED_FOR_INFORMATION, Dispatch.UNABLE_TO_DELIVER)
STATES = ("receiving_support", "threshold_reached", "awaiting_verification", "verified", "representation_generated", "awaiting_dispatch",
          "submitted", "delivery_confirmed", "acknowledged", "action_initiated", "resolved")
SORTS = ("priority", "newest", "supported", "nearest", "reached")


def base() -> Select:
    return select(CivicIssue).outerjoin(CivicEscalation, CivicEscalation.issue_id == CivicIssue.id)


def vimp_condition():
    return and_(CivicIssue.threshold_reached_at.is_not(None), CivicIssue.verification_status.not_in(tuple(CLOSED_VERIFICATION)),
                CivicEscalation.dispatch_status.in_(NOT_YET_SUBMITTED))


def _state(name: str):
    # An issue closed as rejected or duplicate no longer counts as having reached its threshold.
    reached = and_(CivicIssue.threshold_reached_at.is_not(None), CivicIssue.verification_status.not_in(tuple(CLOSED_VERIFICATION)))
    if name == "receiving_support":
        return and_(CivicIssue.support_status != SupportStatus.THRESHOLD_REACHED, CivicIssue.verification_status.not_in(tuple(CLOSED_VERIFICATION)))
    if name == "threshold_reached":
        return reached
    if name == "awaiting_verification":
        return and_(reached, CivicIssue.verification_status.in_((Verification.AWAITING_REVIEW, Verification.UNDER_VERIFICATION, Verification.INFO_REQUIRED)))
    if name == "verified":
        return CivicIssue.verification_status == Verification.VERIFIED
    if name == "representation_generated":
        return and_(reached, CivicEscalation.id.is_not(None))  # the engine creates the draft representation with the escalation
    return CivicEscalation.dispatch_status == name


def overview(db: Session) -> dict[str, int]:
    row = db.execute(base().with_only_columns(func.count(CivicIssue.id), func.count(case((vimp_condition(), 1))),
                                              *(func.count(case((_state(s), 1))) for s in STATES))).one()
    return dict(zip(("total", "vimp", *STATES), row, strict=True))


def row_out(i: CivicIssue) -> dict:
    s = ja.to_summary(i, None, set())
    esc = i.escalation
    return {
        **s.model_dump(exclude={"supported_by_me", "is_mine", "remaining"}),
        "support_percent": i.support_count * 100 // i.threshold_required,  # may exceed 100
        "threshold_reached_at": i.threshold_reached_at, "support_at_threshold": i.support_at_threshold,
        "vimp": i.threshold_reached_at is not None and i.verification_status not in CLOSED_VERIFICATION
        and esc is not None and esc.dispatch_status in NOT_YET_SUBMITTED,
    }


def _with(q: Select) -> Select:
    return q.options(selectinload(CivicIssue.attachments), selectinload(CivicIssue.escalation))


def vimp(db: Session, limit: int = 20) -> list[dict]:
    rows = db.scalars(_with(base().where(vimp_condition())).order_by(CivicIssue.threshold_reached_at.desc()).limit(limit))
    return [row_out(i) for i in rows]


def list_issues(db: Session, *, q: str | None, category: str | None, ward: str | None, state: str | None, sort: str, limit: int, offset: int) -> dict:
    found = base()
    if ward == "citywide":
        found = found.where(CivicIssue.scope == "citywide")
    elif ward:
        found = found.where(CivicIssue.ward_number == int(ward))
    if category:
        found = found.where(CivicIssue.category == category)
    if state == "vimp":
        found = found.where(vimp_condition())
    elif state:
        found = found.where(_state(state))
    if q and q.strip():
        term, norm = q.strip(), normalise_reference_query(q)
        conds = [CivicIssue.title.icontains(term, autoescape=True), CivicIssue.location.icontains(term, autoescape=True)]
        if len(norm) >= 3:
            conds.append(func.replace(CivicIssue.reference, "-", "").contains(norm, autoescape=True))
        found = found.where(or_(*conds))
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(CivicIssue.id).subquery()))
    order = {
        "priority": (case((vimp_condition(), 0), else_=1), (CivicIssue.support_count * 100 / CivicIssue.threshold_required).desc()),
        "supported": (CivicIssue.support_count.desc(),),
        "nearest": (case((CivicIssue.threshold_reached_at.is_(None), 0), else_=1), CivicIssue.threshold_required - CivicIssue.support_count),
        "reached": (CivicIssue.threshold_reached_at.desc().nulls_last(),),
    }.get(sort, ())
    rows = db.scalars(_with(found).order_by(*order, CivicIssue.created_at.desc(), CivicIssue.id).limit(limit).offset(offset))
    return {"items": [row_out(i) for i in rows], "total": total, "counts": overview(db)}


def get(db: Session, reference: str) -> CivicIssue:
    i = db.scalar(ja._with_relations(select(CivicIssue).where(CivicIssue.reference == reference.upper())))
    if i is None:
        raise api_error(404, "not_found", "Community issue not found.")
    return i


def detail(db: Session, settings: Settings, reference: str, sender: str | None = "mayor") -> dict:
    from app.modules.mayor import tasks

    i = get(db, reference)
    full = ja.to_detail(db, i, None)
    links = db.scalars(select(IdeaProblemLink).where(IdeaProblemLink.issue_id == i.id, IdeaProblemLink.removed_at.is_(None))).all()
    found = select(PlatformTask).where(PlatformTask.issue_id == i.id)
    found = found if sender is None else found.where(tasks.by_sender(sender))
    related = db.scalars(tasks.loaded(found).order_by(PlatformTask.created_at.desc())).unique()
    return {
        **row_out(i),
        **full.model_dump(include={"description", "location_details", "community_impact", "requested_action", "supporting_info", "attachments", "history",
                                   "escalation", "duplicate_of"}),
        "tasks": [tasks.row_out(t) for t in related],
        "ideas": [{"reference": x.idea.reference, "title": x.idea.title} for x in links if x.idea.is_published],
    }
