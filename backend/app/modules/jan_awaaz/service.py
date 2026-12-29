"""Jan Awaaz logic: issues, unique supports and the threshold escalation engine.

Escalation engine, in one sentence: every support/withdraw locks the issue row (SELECT ... FOR UPDATE),
changes the support row, recounts the rows and, if the count first reaches the issue's frozen threshold,
creates exactly one threshold event + escalation + recipient snapshot + draft representation in the
SAME transaction. The unique constraints on civic_threshold_events.issue_id and civic_escalations.issue_id
make a second escalation impossible even if the lock were bypassed.

Withdrawal after escalation (documented rule): the escalation, its threshold event, recipient snapshot
and representations are kept unchanged and are never re-triggered. The current count is shown next to
the count at threshold; administrators see a "support now below threshold" flag for their review.

Nothing here sends anything to KMC. Dispatch states change only through recorded administrator actions
with evidence (see admin.py)."""

import math
import re
from datetime import UTC, date, datetime, timedelta

from fastapi import UploadFile
from sqlalchemy import Select, and_, case, delete, func, literal, or_, select, true, union, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.permissions import Role
from app.core.security import new_civic_reference
from app.modules.jan_awaaz import schemas as s
from app.modules.jan_awaaz.models import (
    CLOSED_VERIFICATION,
    SUPPORT_CLOSED_DISPATCH,
    CivicDepartment,
    CivicEscalation,
    CivicEscalationRecipient,
    CivicIssue,
    CivicIssueAttachment,
    CivicIssueHistory,
    CivicIssueSupport,
    CivicNotification,
    CivicRepresentation,
    CivicSupportEvent,
    CivicThresholdConfig,
    CivicThresholdEvent,
    Dispatch,
    SupportStatus,
    Verification,
)
from app.modules.users.models import User
from app.modules.wards.models import Office, Representative, Ward
from app.storage import files

API_PREFIX = "/api/v1"
SUMMARY_CHARS = 180
MILESTONES = (25, 50, 75)
UNDER_ACTION = (Dispatch.SUBMITTED, Dispatch.DELIVERY_CONFIRMED, Dispatch.ACKNOWLEDGED, Dispatch.ACTION_INITIATED)
DEVANAGARI_DIGITS = str.maketrans("0123456789", "०१२३४५६७८९")


def now() -> datetime:
    return datetime.now(UTC)


def today() -> date:
    return now().date()


def require_citizen(user: User) -> None:
    if user.role != Role.CITIZEN:
        raise api_error(403, "citizens_only", "Only citizen accounts can raise or support community issues.")


def is_admin(user: User | None) -> bool:
    return user is not None and user.role == Role.ADMIN


def add_history(db: Session, issue: CivicIssue, event: str, actor_role: str, actor: User | None = None, *,
                from_value: str | None = None, to_value: str | None = None, reason: str | None = None, data: dict | None = None) -> None:
    db.add(CivicIssueHistory(issue_id=issue.id, event=event, actor_role=actor_role, actor_id=actor.id if actor else None,
                             from_value=from_value, to_value=to_value, reason=reason, data=data))


# ---------- thresholds ----------

def resolve_threshold(db: Session, category: str, scope: str, ward: int | None, on: date | None = None) -> CivicThresholdConfig:
    """Most specific active configuration in force: category+prabhag > category > prabhag > default."""
    on = on or today()
    q = select(CivicThresholdConfig).where(
        CivicThresholdConfig.is_active.is_(True), CivicThresholdConfig.scope == scope, CivicThresholdConfig.effective_from <= on,
        or_(CivicThresholdConfig.category.is_(None), CivicThresholdConfig.category == category),
        or_(CivicThresholdConfig.ward_number.is_(None), CivicThresholdConfig.ward_number == ward),
    )
    specificity = (case((CivicThresholdConfig.category.is_(None), 0), else_=2) + case((CivicThresholdConfig.ward_number.is_(None), 0), else_=1))
    cfg = db.scalars(q.order_by(specificity.desc(), CivicThresholdConfig.effective_from.desc(), CivicThresholdConfig.id.desc()).limit(1)).first()
    if cfg is None:
        raise api_error(503, "threshold_not_configured", "No support threshold is configured for this kind of issue.")
    return cfg


# ---------- reading ----------

def visible_to(viewer: User | None):
    """Published issues are public; a rejected (unpublished) issue only to its author and administrators."""
    if is_admin(viewer):
        return true()
    if viewer is None:
        return CivicIssue.is_published.is_(True)
    return or_(CivicIssue.is_published.is_(True), CivicIssue.author_id == viewer.id)


def _with_relations(q: Select) -> Select:
    return q.options(
        selectinload(CivicIssue.attachments), selectinload(CivicIssue.history), selectinload(CivicIssue.duplicate_of),
        selectinload(CivicIssue.escalation).selectinload(CivicEscalation.recipients),
        selectinload(CivicIssue.escalation).selectinload(CivicEscalation.representations),
        selectinload(CivicIssue.escalation).selectinload(CivicEscalation.dispatch_records),
        selectinload(CivicIssue.escalation).selectinload(CivicEscalation.responses),
    )


def get_issue(db: Session, viewer: User | None, reference: str) -> CivicIssue:
    issue = db.scalar(_with_relations(select(CivicIssue).where(CivicIssue.reference == reference.upper(), visible_to(viewer))))
    if issue is None:
        raise api_error(404, "not_found", "Community issue not found.")
    return issue


def lock_issue(db: Session, viewer: User | None, reference: str) -> CivicIssue:
    """Row lock: every change to support, threshold or verification of one issue is serialised."""
    issue = db.scalar(select(CivicIssue).where(CivicIssue.reference == reference.upper(), visible_to(viewer)).with_for_update())
    if issue is None:
        raise api_error(404, "not_found", "Community issue not found.")
    return issue


def _summary_text(text: str) -> str:
    one = " ".join(text.split())
    return one if len(one) <= SUMMARY_CHARS else one[: SUMMARY_CHARS - 1].rsplit(" ", 1)[0] + "…"


def attachment_url(issue: CivicIssue, a: CivicIssueAttachment) -> str:
    return f"{API_PREFIX}/jan-awaaz/issues/{issue.reference}/attachments/{a.id}"


def stage(issue: CivicIssue, esc: CivicEscalation | None) -> str:
    """One citizen-facing stage combining the three independent dimensions."""
    if issue.verification_status == Verification.REJECTED:
        return "rejected"
    if issue.verification_status == Verification.DUPLICATE:
        return "duplicate"
    if esc is None:
        return issue.support_status
    if esc.dispatch_status == Dispatch.SUBMITTED:
        return "submitted_dispatch"  # not to be confused with a newly raised ("submitted") issue
    if esc.dispatch_status not in (Dispatch.PENDING_VERIFICATION, Dispatch.AWAITING_DISPATCH, Dispatch.CLOSED):
        return esc.dispatch_status
    return {
        Verification.VERIFIED: "awaiting_dispatch",
        Verification.UNDER_VERIFICATION: "under_verification",
        Verification.INFO_REQUIRED: "info_required",
    }.get(Verification(issue.verification_status), "awaiting_verification")


def supported_ids(db: Session, viewer: User | None, ids: list) -> set:
    if viewer is None or not ids:
        return set()
    return set(db.scalars(select(CivicIssueSupport.issue_id).where(CivicIssueSupport.user_id == viewer.id, CivicIssueSupport.issue_id.in_(ids))))


def to_summary(issue: CivicIssue, viewer: User | None, supported: set) -> s.IssueSummary:
    esc = issue.escalation
    first = issue.attachments[0] if issue.attachments else None
    thr = issue.threshold_required
    return s.IssueSummary(
        reference=issue.reference, title=issue.title, summary=_summary_text(issue.description), category=issue.category,
        scope=issue.scope, ward=issue.ward_number, location=issue.location, created_at=issue.created_at,
        support_count=issue.support_count, threshold_required=thr, remaining=max(0, thr - issue.support_count),
        progress_percent=min(100, issue.support_count * 100 // thr), support_status=issue.support_status,
        verification_status=issue.verification_status, priority=issue.priority, stage=stage(issue, esc),
        dispatch_status=esc.dispatch_status if esc else None, photo_url=attachment_url(issue, first) if first else None,
        supported_by_me=issue.id in supported, is_mine=viewer is not None and issue.author_id == viewer.id, is_published=issue.is_published,
    )


def support_closed(issue: CivicIssue) -> bool:
    esc = issue.escalation
    return (not issue.is_published or issue.verification_status in CLOSED_VERIFICATION
            or (esc is not None and esc.dispatch_status in SUPPORT_CLOSED_DISPATCH))


def recipient_out(r: CivicEscalationRecipient) -> s.RecipientOut:
    return s.RecipientOut(position=r.position, recipient_type=r.recipient_type, identifier=r.identifier, name_en=r.name_en, name_mr=r.name_mr,
                          designation_en=r.designation_en, designation_mr=r.designation_mr, ward=r.ward_number, seat=r.seat,
                          reasons=r.reasons, is_verified=r.is_verified, source_note=r.source_note)


def history_out(h: CivicIssueHistory) -> s.HistoryOut:
    return s.HistoryOut(event=h.event, from_value=h.from_value, to_value=h.to_value, actor_role=h.actor_role, reason=h.reason,
                        data=h.data, created_at=h.created_at)


def escalation_out(issue: CivicIssue) -> s.EscalationOut | None:
    esc = issue.escalation
    if esc is None:
        return None
    rep = esc.representations[-1]
    return s.EscalationOut(
        dispatch_status=esc.dispatch_status, attempt=esc.attempt, threshold_reached_at=issue.threshold_reached_at,
        support_at_threshold=issue.support_at_threshold, recipients=[recipient_out(r) for r in esc.recipients],
        recipient_notes=esc.recipient_notes or [], representation_version=rep.version, representation_kind=rep.kind,
        representation_generated_at=rep.created_at,
        dispatch_records=[s.DispatchOut(kind=d.kind, attempt=d.attempt, method=d.method, occurred_on=d.occurred_on, reference=d.reference,
                                        recipient_positions=d.recipient_positions, created_at=d.created_at) for d in esc.dispatch_records],
        responses=[s.ResponseOut(kind=r.kind, attempt=r.attempt, received_on=r.received_on, from_office=r.from_office,
                                 official_reference=r.official_reference, summary=r.summary, created_at=r.created_at) for r in esc.responses],
    )


def to_detail(db: Session, issue: CivicIssue, viewer: User | None) -> s.IssueDetail:
    base = to_summary(issue, viewer, supported_ids(db, viewer, [issue.id]))
    closed = support_closed(issue)
    can_support = (not closed) and (viewer is None or (viewer.role == Role.CITIZEN and issue.author_id != viewer.id))
    return s.IssueDetail(
        **base.model_dump(), description=issue.description, location_details=issue.location_details,
        community_impact=issue.community_impact, requested_action=issue.requested_action, supporting_info=issue.supporting_info,
        updated_at=issue.updated_at, threshold_reached_at=issue.threshold_reached_at, support_at_threshold=issue.support_at_threshold,
        attachments=[s.AttachmentOut(id=str(a.id), content_type=a.content_type, width=a.width, height=a.height, url=attachment_url(issue, a))
                     for a in issue.attachments],
        history=[history_out(h) for h in issue.history], escalation=escalation_out(issue),
        duplicate_of=issue.duplicate_of.reference if issue.duplicate_of else None, can_support=can_support,
        can_provide_info=viewer is not None and issue.author_id == viewer.id and issue.verification_status == Verification.INFO_REQUIRED,
        support_closed=closed,
    )


def _feed_filters(q: Select, *, search: str | None, ward: str | None, status: str | None) -> Select:
    if ward == "citywide":
        q = q.where(CivicIssue.scope == "citywide")
    elif ward:
        q = q.where(CivicIssue.ward_number == int(ward))
    if search and search.strip():
        term = search.strip()
        norm = "".join(ch for ch in term.upper() if ch.isalnum())
        q = q.where(or_(CivicIssue.title.icontains(term, autoescape=True), CivicIssue.description.icontains(term, autoescape=True),
                        CivicIssue.location.icontains(term, autoescape=True),
                        func.replace(CivicIssue.reference, "-", "").contains(norm, autoescape=True) if len(norm) >= 4 else False))
    if status == "gaining_support":
        q = q.where(CivicIssue.support_status != SupportStatus.THRESHOLD_REACHED)
    elif status == "threshold_reached":
        q = q.where(CivicIssue.support_status == SupportStatus.THRESHOLD_REACHED)
    elif status == "verified":
        q = q.where(CivicIssue.verification_status == Verification.VERIFIED)
    elif status == "under_action":
        q = q.where(CivicEscalation.dispatch_status.in_(UNDER_ACTION))
    elif status == "resolved":
        q = q.where(CivicEscalation.dispatch_status == Dispatch.RESOLVED)
    return q


def _order(sort: str):
    remaining = CivicIssue.threshold_required - CivicIssue.support_count
    reached = case((CivicIssue.support_status == SupportStatus.THRESHOLD_REACHED, 1), else_=0)
    if sort == "supported":
        return (CivicIssue.support_count.desc(), CivicIssue.created_at.desc())
    if sort == "nearest":  # open issues closest to their threshold first; escalated ones last
        return (reached.asc(), remaining.asc(), CivicIssue.created_at.desc())
    if sort == "priority":
        verified = case((CivicIssue.verification_status == Verification.VERIFIED, 0), else_=1)
        return (case((CivicIssue.priority == "high", 0), else_=1), verified, CivicIssue.support_count.desc(), CivicIssue.created_at.desc())
    return (CivicIssue.created_at.desc(),)


def public_base() -> Select:
    """Public feed: published issues that are not duplicates (duplicates stay reachable by link)."""
    return (select(CivicIssue).outerjoin(CivicEscalation, CivicEscalation.issue_id == CivicIssue.id)
            .where(CivicIssue.is_published.is_(True), CivicIssue.verification_status != Verification.DUPLICATE))


def list_issues(db: Session, viewer: User | None, *, q: str | None, category: str | None, ward: str | None, status: str | None,
                sort: str, limit: int, offset: int) -> s.IssueList:
    base = _feed_filters(public_base(), search=q, ward=ward, status=status)
    sub = base.with_only_columns(CivicIssue.category).subquery()
    counts = {k: v for k, v in db.execute(select(sub.c.category, func.count()).group_by(sub.c.category)).all()}
    counts["all"] = sum(counts.values())
    if category:
        base = base.where(CivicIssue.category == category)
    total = db.scalar(select(func.count()).select_from(base.with_only_columns(CivicIssue.id).subquery()))
    rows = db.scalars(base.options(selectinload(CivicIssue.attachments), selectinload(CivicIssue.escalation))
                      .order_by(*_order(sort), CivicIssue.id).limit(limit).offset(offset)).all()
    sup = supported_ids(db, viewer, [r.id for r in rows])
    return s.IssueList(items=[to_summary(r, viewer, sup) for r in rows], total=total, counts=counts)


def overview(db: Session, viewer: User | None) -> s.Overview:
    pub = and_(CivicIssue.is_published.is_(True), CivicIssue.verification_status != Verification.DUPLICATE)

    def count(*conds) -> int:
        return db.scalar(select(func.count()).select_from(CivicIssue).outerjoin(CivicEscalation, CivicEscalation.issue_id == CivicIssue.id)
                         .where(pub, *conds)) or 0

    supporters = db.scalar(select(func.count(func.distinct(CivicIssueSupport.user_id))).join(CivicIssue, CivicIssue.id == CivicIssueSupport.issue_id)
                           .where(pub)) or 0
    stats = s.Stats(
        total_issues=count(), unique_supporters=supporters,
        gaining_support=count(CivicIssue.support_status == SupportStatus.GAINING_SUPPORT),
        threshold_reached=count(CivicIssue.support_status == SupportStatus.THRESHOLD_REACHED),
        verified=count(CivicIssue.verification_status == Verification.VERIFIED),
        under_action_or_resolved=count(CivicEscalation.dispatch_status.in_((*UNDER_ACTION, Dispatch.RESOLVED))),
    )
    featured_rows = db.scalars(public_base().where(CivicIssue.priority == "high", CivicIssue.verification_status == Verification.VERIFIED)
                               .options(selectinload(CivicIssue.attachments), selectinload(CivicIssue.escalation))
                               .order_by(CivicIssue.support_count.desc(), CivicIssue.threshold_reached_at.desc()).limit(3)).all()
    sup = supported_ids(db, viewer, [r.id for r in featured_rows])
    return s.Overview(stats=stats, featured=[to_summary(r, viewer, sup) for r in featured_rows])


def attachment_for(db: Session, viewer: User | None, reference: str, attachment_id) -> CivicIssueAttachment:
    issue = get_issue(db, viewer, reference)
    for a in issue.attachments:
        if a.id == attachment_id:
            return a
    raise api_error(404, "not_found", "Photo not found.")


# ---------- raising an issue ----------

async def _read_limited(upload: UploadFile, limit: int) -> bytes:
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise api_error(413, "attachment_too_large", f"Each photo must be at most {limit // (1024 * 1024)} MB.",
                        file=files.safe_display_name(upload.filename, ""))
    return data


def _normalised_title(t: str) -> str:
    return re.sub(r"[^\w]+", " ", t.lower()).strip()


async def create_issue(db: Session, settings: Settings, user: User, data: s.IssueCreate, photos: list[UploadFile]) -> CivicIssue:
    require_citizen(user)
    photos = [p for p in photos if p.filename or (p.size or 0) > 0]
    if len(photos) > settings.max_attachments:
        raise api_error(422, "too_many_attachments", f"At most {settings.max_attachments} photos are allowed.")
    if data.ward is not None and db.get(Ward, data.ward) is None:
        raise api_error(422, "ward_unknown", f"Prabhag {data.ward} does not exist.")
    since = now() - timedelta(hours=24)
    recent = db.scalars(select(CivicIssue.title).where(CivicIssue.author_id == user.id, CivicIssue.created_at >= since)).all()
    if len(recent) >= settings.jan_awaaz_issues_per_day:
        raise api_error(429, "issue_rate_limited", f"You can raise at most {settings.jan_awaaz_issues_per_day} issues in 24 hours.",
                        n=settings.jan_awaaz_issues_per_day)
    if _normalised_title(data.title) in {_normalised_title(t) for t in recent}:
        raise api_error(409, "duplicate_submission", "You already raised an issue with this title today.")
    cfg = resolve_threshold(db, data.category.value, data.scope, data.ward)

    processed = []
    for p in photos:  # validate (decode and re-encode, dropping EXIF/GPS) every photo before writing anything
        raw = await _read_limited(p, settings.max_upload_bytes)
        if not raw:
            raise api_error(422, "attachment_empty", "A selected photo is empty.")
        processed.append(files.process_image(raw, p.filename, settings.max_image_pixels))

    stored: list[str] = []
    try:
        for attempt in range(5):
            issue = CivicIssue(
                reference=new_civic_reference(), author_id=user.id, title=data.title, description=data.description,
                category=data.category.value, scope=data.scope, ward_number=data.ward, location=data.location,
                location_details=data.location_details, community_impact=data.community_impact, requested_action=data.requested_action,
                supporting_info=data.supporting_info, threshold_required=cfg.required_supporters, threshold_config_id=cfg.id,
                support_status=SupportStatus.SUBMITTED, verification_status=Verification.NOT_REVIEWED, priority="normal",
            )
            db.add(issue)
            for i, img in enumerate(processed):
                name, digest = files.store(settings.civic_path, img)
                stored.append(name)
                issue.attachments.append(CivicIssueAttachment(
                    position=i, stored_name=name, original_name=img.original_name, content_type=img.content_type, size_bytes=len(img.data),
                    width=img.width, height=img.height, sha256=digest, uploaded_by_id=user.id))
            try:
                db.flush()
                add_history(db, issue, "created", "author", user, to_value=SupportStatus.SUBMITTED,
                            data={"threshold": cfg.required_supporters, "threshold_config": cfg.id})
                db.commit()
                break
            except IntegrityError as exc:
                db.rollback()
                files.remove_quietly(settings.civic_path, stored)
                stored.clear()
                if "reference" not in str(exc.orig) or attempt == 4:
                    raise
    except Exception:
        files.remove_quietly(settings.civic_path, stored)
        raise
    return get_issue(db, user, issue.reference)


def provide_information(db: Session, user: User, reference: str, information: str) -> CivicIssue:
    issue = lock_issue(db, user, reference)
    if issue.author_id != user.id:
        raise api_error(403, "forbidden", "Only the person who raised the issue can add information.")
    if issue.verification_status != Verification.INFO_REQUIRED:
        raise api_error(409, "no_information_requested", "No additional information has been requested for this issue.")
    issue.verification_status = Verification.AWAITING_REVIEW
    add_history(db, issue, "info_provided", "author", user, from_value=Verification.INFO_REQUIRED, to_value=Verification.AWAITING_REVIEW,
                reason=information)
    db.commit()
    db.expire_all()
    return get_issue(db, user, reference)


# ---------- notifications ----------

def notify(db: Session, user_ids, issue: CivicIssue, kind: str, key: str = "", params: dict | None = None) -> None:
    rows = [{"user_id": u, "issue_id": issue.id, "kind": kind, "key": key, "params": params} for u in set(user_ids)]
    if rows:
        db.execute(pg_insert(CivicNotification).values(rows).on_conflict_do_nothing(constraint="uq_civic_notifications_once"))


def notify_participants(db: Session, issue: CivicIssue, kind: str, key: str = "", params: dict | None = None) -> None:
    """The author and every current supporter, in one INSERT ... SELECT (scales to large issues)."""
    people = union(select(CivicIssueSupport.user_id.label("user_id")).where(CivicIssueSupport.issue_id == issue.id),
                   select(literal(issue.author_id).label("user_id"))).subquery()
    src = select(people.c.user_id, literal(issue.id), literal(kind), literal(key), literal(params, JSONB))
    db.execute(pg_insert(CivicNotification).from_select(["user_id", "issue_id", "kind", "key", "params"], src)
               .on_conflict_do_nothing(constraint="uq_civic_notifications_once"))


# ---------- recipients and representation ----------

def _mr_digits(n) -> str:
    return str(n).translate(DEVANAGARI_DIGITS)


def select_recipients(db: Session, issue: CivicIssue) -> tuple[list[dict], list[dict]]:
    """Mayor, Deputy Mayor and Commissioner (current holders), EVERY current corporator of the affected
    prabhag, and the active departments mapped to the category. Anything that cannot be included is
    listed in `notes`, never silently dropped. A person holding an office who is also a corporator of the
    prabhag appears once, with both reasons."""
    rows: list[dict] = []
    notes: list[dict] = []
    by_rep: dict[int, dict] = {}
    offices = {o.code: o for o in db.scalars(select(Office).options(selectinload(Office.holder)))}
    for code, reason in (("mayor", "mayor"), ("deputyMayor", "deputy_mayor"), ("commissioner", "commissioner")):
        o = offices.get(code)
        if o is None or o.holder is None or not o.holder.is_current:
            notes.append({"code": "office_without_current_holder", "office": code})
            continue
        row = {"recipient_type": "office", "identifier": code, "office_code": code, "representative_id": o.holder_id,
               "name_en": o.holder_display_en or o.holder.name_en, "name_mr": o.holder_display_mr or o.holder.name_mr,
               "designation_en": o.title_en, "designation_mr": o.title_mr, "ward_number": None, "seat": None, "reasons": [reason],
               "is_verified": True, "source_note": "KMC website (office bearers / commissioners), via the Kolhapur Setu representatives directory"}
        rows.append(row)
        by_rep[o.holder_id] = row
    if issue.scope == "prabhag":
        corporators = db.scalars(select(Representative).where(Representative.kind == "corporator", Representative.is_current.is_(True),
                                                              Representative.ward_number == issue.ward_number)
                                 .order_by(Representative.seat)).all()
        if not corporators:
            notes.append({"code": "no_current_corporators", "ward": issue.ward_number})
        for c in corporators:
            if c.id in by_rep:
                by_rep[c.id]["reasons"].append("prabhag_corporator")
                by_rep[c.id]["ward_number"], by_rep[c.id]["seat"] = c.ward_number, c.seat
                continue
            rows.append({"recipient_type": "corporator", "identifier": c.code, "office_code": None, "representative_id": c.id,
                         "name_en": c.name_en, "name_mr": c.name_mr,
                         "designation_en": f"Corporator (Nagarsevak), Prabhag {c.ward_number}, seat {c.seat}",
                         "designation_mr": f"नगरसेवक, प्रभाग क्र. {_mr_digits(c.ward_number)}, जागा {c.seat_mr or c.seat}",
                         "ward_number": c.ward_number, "seat": c.seat, "reasons": ["prabhag_corporator"], "is_verified": True,
                         "source_note": "KMC website (members of the house), via the Kolhapur Setu representatives directory"})
    else:
        notes.append({"code": "citywide_no_prabhag_corporators"})
    departments = db.scalars(select(CivicDepartment).where(CivicDepartment.is_active.is_(True), CivicDepartment.categories.contains([issue.category]))
                             .order_by(CivicDepartment.position, CivicDepartment.id)).all()
    if not departments:
        notes.append({"code": "no_department_for_category", "category": issue.category})
    for d in departments:
        rows.append({"recipient_type": "department", "identifier": d.code, "office_code": None, "representative_id": None, "department_id": d.id,
                     "name_en": None, "name_mr": None, "designation_en": d.name_en, "designation_mr": d.name_mr, "ward_number": None, "seat": None,
                     "reasons": ["category_department"], "is_verified": d.is_verified,
                     "source_note": d.source_url if d.is_verified else "Proposed routing category; not verified as a KMC department or jurisdiction"})
    return rows, notes


def representation_content(issue: CivicIssue, esc: CivicEscalation, version: int, kind: str) -> dict:
    """Frozen content of one representation version. Contains no citizen names, numbers or accounts."""
    return {
        "reference": issue.reference, "version": version, "kind": kind, "generated_at": now().isoformat(),
        "title": issue.title, "category": issue.category, "scope": issue.scope, "ward": issue.ward_number,
        "location": issue.location, "location_details": issue.location_details, "description": issue.description,
        "community_impact": issue.community_impact, "requested_action": issue.requested_action, "supporting_info": issue.supporting_info,
        "raised_on": issue.created_at.isoformat(), "support_count": issue.support_count, "support_at_threshold": issue.support_at_threshold,
        "threshold_required": issue.threshold_required, "threshold_reached_at": issue.threshold_reached_at.isoformat(),
        "verification_status": issue.verification_status, "priority": "high",
        "photos": [{"id": str(a.id), "url": attachment_url(issue, a), "width": a.width, "height": a.height} for a in issue.attachments],
        "recipients": [recipient_out(r).model_dump() for r in esc.recipients],
        "recipient_notes": esc.recipient_notes or [],
    }


def add_representation(db: Session, issue: CivicIssue, esc: CivicEscalation, kind: str, actor_role: str, actor: User | None) -> CivicRepresentation:
    db.flush()
    db.refresh(esc, ["recipients", "representations"])
    version = (max((r.version for r in esc.representations), default=0)) + 1
    rep = CivicRepresentation(escalation_id=esc.id, version=version, kind=kind, content=representation_content(issue, esc, version, kind))
    db.add(rep)
    add_history(db, issue, "representation_generated", actor_role, actor, to_value=kind, data={"version": version})
    return rep


# ---------- the escalation engine ----------

def trigger_threshold(db: Session, issue: CivicIssue, trigger: str) -> CivicEscalation | None:
    """Called with the issue row locked. Idempotent: does nothing if the threshold was reached before."""
    if issue.threshold_reached_at is not None:
        return None
    ev = CivicThresholdEvent(issue_id=issue.id, threshold_required=issue.threshold_required, support_count=issue.support_count, trigger=trigger)
    db.add(ev)
    db.flush()  # the unique constraint on issue_id is the last line of defence
    issue.support_status = SupportStatus.THRESHOLD_REACHED
    issue.priority = "high"
    issue.threshold_reached_at = now()
    issue.support_at_threshold = issue.support_count
    if issue.verification_status == Verification.NOT_REVIEWED:
        issue.verification_status = Verification.AWAITING_REVIEW
    esc = CivicEscalation(issue_id=issue.id, threshold_event_id=ev.id, priority="high", dispatch_status=Dispatch.PENDING_VERIFICATION, attempt=1)
    db.add(esc)
    db.flush()
    rows, notes = select_recipients(db, issue)
    for pos, row in enumerate(rows, start=1):
        db.add(CivicEscalationRecipient(escalation_id=esc.id, position=pos, **row))
    esc.recipient_notes = notes
    add_history(db, issue, "threshold_reached", "system", from_value=SupportStatus.GAINING_SUPPORT, to_value=SupportStatus.THRESHOLD_REACHED,
                data={"threshold": issue.threshold_required, "supporters": issue.support_count, "trigger": trigger})
    add_history(db, issue, "escalation_created", "system", to_value=Dispatch.PENDING_VERIFICATION,
                data={"recipients": len(rows), "priority": "high"})
    db.refresh(issue, ["attachments"])
    add_representation(db, issue, esc, "draft", "system", None)
    notify_participants(db, issue, "threshold_reached", params={"supporters": issue.support_count, "threshold": issue.threshold_required})
    return esc


def _after_support_change(db: Session, issue: CivicIssue) -> None:
    if issue.threshold_reached_at is not None:
        return  # escalation is kept as recorded; see the module docstring
    if issue.support_count > 0 and issue.support_status == SupportStatus.SUBMITTED:
        issue.support_status = SupportStatus.GAINING_SUPPORT
        add_history(db, issue, "support_started", "system", from_value=SupportStatus.SUBMITTED, to_value=SupportStatus.GAINING_SUPPORT)
    elif issue.support_count == 0 and issue.support_status == SupportStatus.GAINING_SUPPORT:
        issue.support_status = SupportStatus.SUBMITTED
    thr = issue.threshold_required
    for pct in MILESTONES:
        need = math.ceil(thr * pct / 100)
        if need < thr and issue.support_count >= need and issue.milestone_notified < pct:
            issue.milestone_notified = pct
            add_history(db, issue, "support_milestone", "system", to_value=str(pct), data={"percent": pct, "supporters": issue.support_count})
            notify(db, [issue.author_id], issue, "support_milestone", str(pct), {"percent": pct, "supporters": issue.support_count, "threshold": thr})
    if issue.support_count >= thr:
        trigger_threshold(db, issue, "support")


def _check_support_rate(db: Session, settings: Settings, user: User) -> None:
    n = db.scalar(select(func.count()).select_from(CivicSupportEvent)
                  .where(CivicSupportEvent.user_id == user.id, CivicSupportEvent.created_at >= now() - timedelta(hours=1)))
    if n >= settings.jan_awaaz_support_actions_per_hour:
        raise api_error(429, "support_rate_limited", "Too many support changes. Please try again later.",
                        n=settings.jan_awaaz_support_actions_per_hour)


def _state(issue: CivicIssue, supported: bool) -> s.SupportState:
    return s.SupportState(reference=issue.reference, supported=supported, support_count=issue.support_count,
                          threshold_required=issue.threshold_required, support_status=issue.support_status,
                          threshold_reached=issue.threshold_reached_at is not None)


def _locked_for_support(db: Session, user: User, reference: str) -> CivicIssue:
    require_citizen(user)
    issue = lock_issue(db, user, reference)
    db.refresh(issue, ["escalation"])
    if support_closed(issue):
        raise api_error(409, "support_closed", "Support for this issue is closed.")
    if issue.author_id == user.id:
        raise api_error(422, "own_issue", "You raised this issue, so you cannot support it yourself.")
    return issue


def _recount(db: Session, issue: CivicIssue) -> None:
    issue.support_count = db.scalar(select(func.count()).select_from(CivicIssueSupport).where(CivicIssueSupport.issue_id == issue.id))


def support(db: Session, settings: Settings, user: User, reference: str) -> s.SupportState:
    """Idempotent and race-safe; the count comes only from the rows, never from the client."""
    issue = _locked_for_support(db, user, reference)
    already = db.scalar(select(CivicIssueSupport.id).where(CivicIssueSupport.issue_id == issue.id, CivicIssueSupport.user_id == user.id))
    if already is None:
        _check_support_rate(db, settings, user)
        db.execute(pg_insert(CivicIssueSupport).values(issue_id=issue.id, user_id=user.id)
                   .on_conflict_do_nothing(constraint="uq_civic_issue_supports_issue_user"))
        _recount(db, issue)
        db.add(CivicSupportEvent(issue_id=issue.id, user_id=user.id, action="support", count_after=issue.support_count))
        _after_support_change(db, issue)
    db.commit()
    return _state(issue, True)


def withdraw(db: Session, settings: Settings, user: User, reference: str) -> s.SupportState:
    issue = _locked_for_support(db, user, reference)
    removed = db.execute(delete(CivicIssueSupport).where(CivicIssueSupport.issue_id == issue.id, CivicIssueSupport.user_id == user.id)
                         .returning(CivicIssueSupport.id)).scalar()
    if removed is not None:
        _recount(db, issue)
        db.add(CivicSupportEvent(issue_id=issue.id, user_id=user.id, action="withdraw", count_after=issue.support_count))
        _after_support_change(db, issue)
    db.commit()
    return _state(issue, False)


# ---------- citizen activity ----------

def my_activity(db: Session, user: User) -> s.MyActivity:
    opts = (selectinload(CivicIssue.attachments), selectinload(CivicIssue.escalation))
    raised = db.scalars(select(CivicIssue).where(CivicIssue.author_id == user.id).options(*opts).order_by(CivicIssue.created_at.desc())).all()
    supported = db.scalars(select(CivicIssue).join(CivicIssueSupport, CivicIssueSupport.issue_id == CivicIssue.id)
                           .where(CivicIssueSupport.user_id == user.id, CivicIssue.is_published.is_(True)).options(*opts)
                           .order_by(CivicIssueSupport.created_at.desc())).all()
    notes = db.execute(select(CivicNotification, CivicIssue.reference, CivicIssue.title).join(CivicIssue, CivicIssue.id == CivicNotification.issue_id)
                       .where(CivicNotification.user_id == user.id).order_by(CivicNotification.id.desc()).limit(50)).all()
    unread = db.scalar(select(func.count()).select_from(CivicNotification)
                       .where(CivicNotification.user_id == user.id, CivicNotification.read_at.is_(None))) or 0
    return s.MyActivity(
        raised=[to_summary(i, user, set()) for i in raised],
        supported=[to_summary(i, user, {i.id for i in supported}) for i in supported],
        notifications=[s.NotificationOut(id=n.id, kind=n.kind, key=n.key, params=n.params, reference=ref, title=title, created_at=n.created_at,
                                         read=n.read_at is not None) for n, ref, title in notes],
        unread=unread,
    )


def mark_read(db: Session, user: User, body: s.MarkRead) -> int:
    q = update(CivicNotification).where(CivicNotification.user_id == user.id, CivicNotification.read_at.is_(None))
    if not body.all:
        if not body.ids:
            return 0
        q = q.where(CivicNotification.id.in_(body.ids))
    n = db.execute(q.values(read_at=now())).rowcount
    db.commit()
    return n


def current_representation(db: Session, viewer: User | None, reference: str) -> s.RepresentationOut:
    issue = get_issue(db, viewer, reference)
    if issue.escalation is None:
        raise api_error(404, "no_representation", "A representation is prepared only after the issue reaches its support threshold.")
    reps = issue.escalation.representations
    cur = reps[-1]
    return s.RepresentationOut(version=cur.version, kind=cur.kind, created_at=cur.created_at, content=cur.content,
                               versions=[s.RepresentationVersion(version=r.version, kind=r.kind, created_at=r.created_at) for r in reps])
