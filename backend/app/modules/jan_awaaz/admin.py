"""Jan Awaaz administration: verification queue, issue thresholds, recorded dispatch and responses,
threshold/department configuration with an immutable audit log.

Every action is enforced here for role "admin" (router dependency AdminUser); nothing relies on the
browser. No action marks anything delivered, acknowledged or resolved without a recorded reference
and evidence note entered by an administrator."""

import csv
import io
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.errors import api_error
from app.modules.jan_awaaz import schemas as s
from app.modules.jan_awaaz import service as svc
from app.modules.jan_awaaz.models import (
    CLOSED_VERIFICATION,
    DISPATCH_EVENTS,
    VERIFICATION_TRANSITIONS,
    CivicAdminAudit,
    CivicDepartment,
    CivicDispatchRecord,
    CivicEscalation,
    CivicIssue,
    CivicIssueHistory,
    CivicIssueSupport,
    CivicOfficialResponse,
    CivicRepresentation,
    CivicSupportEvent,
    CivicThresholdConfig,
    Dispatch,
    Verification,
)
from app.modules.users.models import User


# ---------- reading ----------

def _admin_summary(issue: CivicIssue, admin: User) -> s.AdminSummary:
    base = svc.to_summary(issue, admin, set())
    return s.AdminSummary(**base.model_dump(), threshold_reached_at=issue.threshold_reached_at,
                          below_threshold_now=issue.threshold_reached_at is not None and issue.support_count < issue.threshold_required)


def overview(db: Session) -> s.AdminOverview:
    by_dispatch = dict(db.execute(select(CivicEscalation.dispatch_status, func.count()).group_by(CivicEscalation.dispatch_status)).all())
    reached = db.scalar(select(func.count()).select_from(CivicIssue).where(CivicIssue.threshold_reached_at.is_not(None))) or 0
    awaiting = db.scalar(select(func.count()).select_from(CivicIssue).where(
        CivicIssue.threshold_reached_at.is_not(None),
        CivicIssue.verification_status.in_((Verification.AWAITING_REVIEW, Verification.UNDER_VERIFICATION, Verification.INFO_REQUIRED)))) or 0
    verified = db.scalar(select(func.count()).select_from(CivicIssue).where(CivicIssue.verification_status == Verification.VERIFIED)) or 0
    moderation = db.scalar(select(func.count()).select_from(CivicIssue).where(CivicIssue.verification_status == Verification.NOT_REVIEWED)) or 0
    main = ("awaiting_dispatch", "submitted", "delivery_confirmed", "acknowledged", "action_initiated", "resolved")
    other = sum(v for k, v in by_dispatch.items() if k in ("returned_for_information", "unable_to_deliver", "declined"))
    return s.AdminOverview(threshold_reached=reached, awaiting_verification=awaiting, verified=verified,
                           **{k: by_dispatch.get(k, 0) for k in main}, other_outcomes=other, moderation_open=moderation)


def list_issues(db: Session, admin: User, *, q: str | None, category: str | None, ward: str | None, verification: str | None,
                dispatch: str | None, reached: bool | None, sort: str, limit: int, offset: int) -> s.AdminIssueList:
    base = select(CivicIssue).outerjoin(CivicEscalation, CivicEscalation.issue_id == CivicIssue.id)
    base = svc._feed_filters(base, search=q, ward=ward, status=None)
    if category:
        base = base.where(CivicIssue.category == category)
    if verification:
        base = base.where(CivicIssue.verification_status == verification)
    if dispatch:
        base = base.where(CivicEscalation.dispatch_status == dispatch)
    if reached is True:
        base = base.where(CivicIssue.threshold_reached_at.is_not(None))
    elif reached is False:
        base = base.where(CivicIssue.threshold_reached_at.is_(None))
    total = db.scalar(select(func.count()).select_from(base.with_only_columns(CivicIssue.id).subquery()))
    if sort == "reached":
        order = (CivicIssue.threshold_reached_at.desc().nulls_last(), CivicIssue.created_at.desc())
    elif sort == "oldest_pending":  # the queue: oldest threshold crossing first
        order = (CivicIssue.threshold_reached_at.asc().nulls_last(), CivicIssue.created_at.asc())
    else:
        order = svc._order(sort)
    rows = db.scalars(base.options(selectinload(CivicIssue.attachments), selectinload(CivicIssue.escalation))
                      .order_by(*order, CivicIssue.id).limit(limit).offset(offset)).all()
    return s.AdminIssueList(items=[_admin_summary(r, admin) for r in rows], total=total)


def _integrity(db: Session, issue: CivicIssue) -> s.SupportIntegrity:
    sup = select(CivicIssueSupport).where(CivicIssueSupport.issue_id == issue.id).subquery()
    supporters = db.scalar(select(func.count()).select_from(sup)) or 0
    in_ward = 0
    if issue.ward_number is not None:
        in_ward = db.scalar(select(func.count()).select_from(CivicIssueSupport).join(User, User.id == CivicIssueSupport.user_id)
                            .where(CivicIssueSupport.issue_id == issue.id, User.home_ward_number == issue.ward_number)) or 0
    new_accounts = db.scalar(select(func.count()).select_from(CivicIssueSupport).join(User, User.id == CivicIssueSupport.user_id)
                             .where(CivicIssueSupport.issue_id == issue.id, CivicIssueSupport.created_at - User.created_at < timedelta(days=7))) or 0
    ev = select(CivicSupportEvent).where(CivicSupportEvent.issue_id == issue.id)
    events = db.scalar(select(func.count()).select_from(ev.subquery())) or 0
    withdrawals = db.scalar(select(func.count()).select_from(ev.where(CivicSupportEvent.action == "withdraw").subquery())) or 0
    last24 = db.scalar(select(func.count()).select_from(ev.where(CivicSupportEvent.created_at >= svc.now() - timedelta(hours=24)).subquery())) or 0
    day = func.date(func.timezone("Asia/Kolkata", CivicSupportEvent.created_at))
    by_day = [{"day": d.isoformat(), "support": int(sp), "withdraw": int(wd)} for d, sp, wd in db.execute(
        select(day, func.count().filter(CivicSupportEvent.action == "support"), func.count().filter(CivicSupportEvent.action == "withdraw"))
        .where(CivicSupportEvent.issue_id == issue.id).group_by(day).order_by(day.desc()).limit(30)).all()]
    return s.SupportIntegrity(supporters=supporters, support_events=events, withdrawals=withdrawals, supporters_in_issue_prabhag=in_ward,
                              supporters_with_new_accounts=new_accounts, events_last_24h=last24, by_day=by_day)


def _duplicate_candidates(db: Session, admin: User, issue: CivicIssue) -> list[s.IssueSummary]:
    words = [w for w in svc._normalised_title(issue.title).split() if len(w) >= 4][:6]
    q = (select(CivicIssue).where(CivicIssue.id != issue.id, CivicIssue.category == issue.category,
                                  CivicIssue.verification_status.not_in(tuple(CLOSED_VERIFICATION)))
         .options(selectinload(CivicIssue.attachments), selectinload(CivicIssue.escalation)))
    q = q.where(CivicIssue.ward_number == issue.ward_number) if issue.ward_number else q.where(CivicIssue.scope == "citywide")
    rows = db.scalars(q.order_by(CivicIssue.created_at.desc()).limit(50)).all()

    def score(r: CivicIssue) -> int:
        t = svc._normalised_title(r.title + " " + r.location)
        return sum(1 for w in words if w in t)

    ranked = sorted(rows, key=lambda r: (-score(r), -r.created_at.timestamp()))[:5]
    return [svc.to_summary(r, admin, set()) for r in ranked]


def allowed_verification(issue: CivicIssue) -> list[str]:
    cur = Verification(issue.verification_status)
    allowed = VERIFICATION_TRANSITIONS[cur]
    if cur == Verification.INFO_REQUIRED:  # the return to the queue is the author's action
        allowed = allowed - {Verification.AWAITING_REVIEW}
    return sorted(allowed)


def allowed_dispatch(issue: CivicIssue) -> list[str]:
    esc = issue.escalation
    if esc is None or issue.verification_status != Verification.VERIFIED:
        return []
    out = [k for k, (frm, _) in DISPATCH_EVENTS.items() if esc.dispatch_status in frm]
    if esc.dispatch_status not in (Dispatch.PENDING_VERIFICATION, Dispatch.AWAITING_DISPATCH, Dispatch.CLOSED):
        out.append("other")
    return out


def detail(db: Session, admin: User, reference: str) -> s.AdminIssueDetail:
    issue = svc.get_issue(db, admin, reference)
    history = db.scalars(select(CivicIssueHistory).where(CivicIssueHistory.issue_id == issue.id)
                         .options(selectinload(CivicIssueHistory.actor)).order_by(CivicIssueHistory.id)).all()
    author = db.get(User, issue.author_id)
    esc = issue.escalation
    names = {}
    if esc:
        ids = {d.recorded_by_id for d in esc.dispatch_records if d.recorded_by_id}
        names = {u.id: u.name for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}
    return s.AdminIssueDetail(
        issue=svc.to_detail(db, issue, admin),
        history=[s.AdminHistoryOut(**svc.history_out(h).model_dump(),
                                   actor_name=h.actor.name if h.actor is not None and h.actor_role == "admin" else None) for h in history],
        integrity=_integrity(db, issue), duplicate_candidates=_duplicate_candidates(db, admin, issue),
        representations=[s.RepresentationVersion(version=r.version, kind=r.kind, created_at=r.created_at) for r in (esc.representations if esc else [])],
        dispatch_records=[s.DispatchAdminOut(kind=d.kind, attempt=d.attempt, method=d.method, occurred_on=d.occurred_on, reference=d.reference,
                                             recipient_positions=d.recipient_positions, created_at=d.created_at, evidence_note=d.evidence_note,
                                             recorded_by=names.get(d.recorded_by_id)) for d in (esc.dispatch_records if esc else [])],
        allowed_dispatch_events=allowed_dispatch(issue), allowed_verification=allowed_verification(issue),
        author_home_ward=author.home_ward_number if author else None,
        author_account_days=(svc.now() - author.created_at).days if author else 0,
    )


# ---------- verification ----------

def _locked(db: Session, admin: User, reference: str) -> CivicIssue:
    issue = svc.lock_issue(db, admin, reference)
    db.refresh(issue, ["escalation", "attachments"])
    return issue


def _transition(issue: CivicIssue, to: Verification) -> Verification:
    cur = Verification(issue.verification_status)
    if to not in VERIFICATION_TRANSITIONS[cur] or (cur == Verification.INFO_REQUIRED and to == Verification.AWAITING_REVIEW):
        raise api_error(409, "invalid_transition", f"An issue that is {cur.value} cannot become {to.value}.", allowed=allowed_verification(issue))
    return cur


def _done(db: Session, admin: User, reference: str) -> s.AdminIssueDetail:
    db.commit()
    db.expire_all()
    return detail(db, admin, reference)


def start_review(db: Session, admin: User, reference: str, body: s.StartReviewIn) -> s.AdminIssueDetail:
    issue = _locked(db, admin, reference)
    cur = _transition(issue, Verification.UNDER_VERIFICATION)
    issue.verification_status = Verification.UNDER_VERIFICATION
    svc.add_history(db, issue, "review_started", "admin", admin, from_value=cur, to_value=Verification.UNDER_VERIFICATION, reason=body.remarks)
    svc.notify_participants(db, issue, "verification_started")
    return _done(db, admin, reference)


def verify(db: Session, admin: User, reference: str, body: s.VerifyIn) -> s.AdminIssueDetail:
    if not all((body.location_checked, body.prabhag_checked, body.duplicates_checked, body.content_checked, body.support_integrity_checked)):
        raise api_error(422, "checklist_incomplete", "Confirm every verification check before verifying the issue.")
    issue = _locked(db, admin, reference)
    if issue.escalation is None:
        raise api_error(409, "not_eligible", "Only issues that reached their support threshold are verified.")
    cur = _transition(issue, Verification.VERIFIED)
    issue.verification_status = Verification.VERIFIED
    esc = issue.escalation
    esc.dispatch_status = Dispatch.AWAITING_DISPATCH
    svc.add_history(db, issue, "verified", "admin", admin, from_value=cur, to_value=Verification.VERIFIED, reason=body.remarks,
                    data={"checklist": ["location", "prabhag", "duplicates", "content", "support_integrity"], "dispatch": Dispatch.AWAITING_DISPATCH})
    svc.add_representation(db, issue, esc, "final", "admin", admin)
    svc.notify_participants(db, issue, "verification_completed", "verified")
    svc.notify_participants(db, issue, "representation_prepared")
    return _done(db, admin, reference)


def request_information(db: Session, admin: User, reference: str, body: s.ReasonIn) -> s.AdminIssueDetail:
    issue = _locked(db, admin, reference)
    if issue.escalation is None:
        raise api_error(409, "not_eligible", "Information is requested only during verification of an escalated issue.")
    cur = _transition(issue, Verification.INFO_REQUIRED)
    issue.verification_status = Verification.INFO_REQUIRED
    svc.add_history(db, issue, "info_requested", "admin", admin, from_value=cur, to_value=Verification.INFO_REQUIRED, reason=body.reason)
    svc.notify(db, [issue.author_id], issue, "info_requested", str(db.scalar(select(func.count()).select_from(CivicIssueHistory).where(
        CivicIssueHistory.issue_id == issue.id, CivicIssueHistory.event == "info_requested"))))
    return _done(db, admin, reference)


def _close_escalation(issue: CivicIssue) -> None:
    esc = issue.escalation
    if esc is not None:
        if esc.dispatch_status not in (Dispatch.PENDING_VERIFICATION, Dispatch.AWAITING_DISPATCH):
            raise api_error(409, "already_dispatched", "This representation has recorded dispatch activity and can no longer be closed this way.")
        esc.dispatch_status = Dispatch.CLOSED


def reject(db: Session, admin: User, reference: str, body: s.ReasonIn) -> s.AdminIssueDetail:
    issue = _locked(db, admin, reference)
    cur = _transition(issue, Verification.REJECTED)
    _close_escalation(issue)
    issue.verification_status = Verification.REJECTED
    issue.is_published = False
    svc.add_history(db, issue, "rejected", "admin", admin, from_value=cur, to_value=Verification.REJECTED, reason=body.reason)
    svc.notify(db, [issue.author_id], issue, "verification_completed", "rejected")
    return _done(db, admin, reference)


def mark_duplicate(db: Session, admin: User, reference: str, body: s.DuplicateIn) -> s.AdminIssueDetail:
    issue = _locked(db, admin, reference)
    original = db.scalar(select(CivicIssue).where(CivicIssue.reference == body.original_reference.upper()))
    if original is None or original.id == issue.id or original.verification_status in CLOSED_VERIFICATION or not original.is_published:
        raise api_error(422, "invalid_original", "Choose a different, open, published issue as the original.")
    cur = _transition(issue, Verification.DUPLICATE)
    _close_escalation(issue)
    issue.verification_status = Verification.DUPLICATE
    issue.duplicate_of_id = original.id
    svc.add_history(db, issue, "duplicate", "admin", admin, from_value=cur, to_value=Verification.DUPLICATE, reason=body.reason,
                    data={"original": original.reference})
    svc.notify_participants(db, issue, "verification_completed", "duplicate", {"original": original.reference})
    return _done(db, admin, reference)


def change_issue_threshold(db: Session, admin: User, reference: str, body: s.IssueThresholdIn) -> s.AdminIssueDetail:
    """The threshold frozen on an issue changes only by a recorded administrator decision, and only
    before it was reached. Lowering it to (or below) the current support escalates immediately."""
    issue = _locked(db, admin, reference)
    if issue.threshold_reached_at is not None:
        raise api_error(409, "threshold_already_reached", "The threshold was already reached; the escalation record is kept unchanged.")
    if issue.verification_status in CLOSED_VERIFICATION:
        raise api_error(409, "support_closed", "This issue is closed.")
    if body.required_supporters == issue.threshold_required:
        raise api_error(422, "threshold_unchanged", "The issue already has this threshold.")
    old = issue.threshold_required
    issue.threshold_required = body.required_supporters
    svc.add_history(db, issue, "threshold_changed", "admin", admin, from_value=str(old), to_value=str(body.required_supporters), reason=body.reason)
    if issue.support_count >= issue.threshold_required:
        svc.trigger_threshold(db, issue, "threshold_change")
    return _done(db, admin, reference)


# ---------- dispatch and responses ----------

def _check_date(d: date, issue: CivicIssue, field: str) -> None:
    if d > svc.today():
        raise api_error(422, "date_in_future", "The date cannot be in the future.", field=field)
    if issue.threshold_reached_at and d < issue.threshold_reached_at.date() - timedelta(days=1):
        raise api_error(422, "date_before_escalation", "The date cannot be before the issue reached its threshold.", field=field)


def _verified_escalation(issue: CivicIssue) -> CivicEscalation:
    if issue.escalation is None or issue.verification_status != Verification.VERIFIED:
        raise api_error(409, "not_verified", "Dispatch and responses can be recorded only for verified escalated issues.")
    return issue.escalation


def record_dispatch(db: Session, admin: User, reference: str, body: s.DispatchIn) -> s.AdminIssueDetail:
    issue = _locked(db, admin, reference)
    esc = _verified_escalation(issue)
    db.refresh(esc, ["recipients"])
    frm, to = DISPATCH_EVENTS[body.kind]
    if esc.dispatch_status not in frm:
        raise api_error(409, "invalid_transition", f"Cannot record {body.kind} while the status is {esc.dispatch_status}.",
                        allowed=allowed_dispatch(issue))
    _check_date(body.occurred_on, issue, "occurred_on")
    positions = None
    if body.recipient_positions:
        valid = {r.position for r in esc.recipients}
        positions = sorted(set(body.recipient_positions))
        if not set(positions) <= valid:
            raise api_error(422, "unknown_recipient", "Choose recipients from this representation's list.")
    if body.kind == "submitted" and esc.dispatch_status in (Dispatch.RETURNED_FOR_INFORMATION, Dispatch.UNABLE_TO_DELIVER):
        esc.attempt += 1
    prev = esc.dispatch_status
    db.add(CivicDispatchRecord(escalation_id=esc.id, attempt=esc.attempt, kind=body.kind, method=body.method, occurred_on=body.occurred_on,
                               reference=body.reference, evidence_note=body.evidence_note, recipient_positions=positions, recorded_by_id=admin.id))
    esc.dispatch_status = to
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "duplicate_record", "This record already exists for the current delivery attempt.") from None
    svc.add_history(db, issue, "dispatch_recorded", "admin", admin, from_value=prev, to_value=to,
                    data={"kind": body.kind, "method": body.method, "attempt": esc.attempt, "reference": body.reference,
                          "occurred_on": body.occurred_on.isoformat()})
    svc.notify_participants(db, issue, "dispatch_status_changed", f"{esc.attempt}:{body.kind}", {"status": to})
    return _done(db, admin, reference)


def record_response(db: Session, admin: User, reference: str, body: s.ResponseIn) -> s.AdminIssueDetail:
    issue = _locked(db, admin, reference)
    esc = _verified_escalation(issue)
    prev = esc.dispatch_status
    if body.kind == "other":
        if prev in (Dispatch.PENDING_VERIFICATION, Dispatch.AWAITING_DISPATCH, Dispatch.CLOSED):
            raise api_error(409, "invalid_transition", "A response can be recorded only after a submission was recorded.",
                            allowed=allowed_dispatch(issue))
        to = prev
    else:
        frm, to = DISPATCH_EVENTS[body.kind]
        if prev not in frm:
            raise api_error(409, "invalid_transition", f"Cannot record {body.kind} while the status is {prev}.", allowed=allowed_dispatch(issue))
    _check_date(body.received_on, issue, "received_on")
    db.add(CivicOfficialResponse(escalation_id=esc.id, attempt=esc.attempt, kind=body.kind, received_on=body.received_on,
                                 from_office=body.from_office, official_reference=body.official_reference, summary=body.summary,
                                 recorded_by_id=admin.id))
    esc.dispatch_status = to
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "duplicate_record", "This response is already recorded for the current delivery attempt.") from None
    n = db.scalar(select(func.count()).select_from(CivicOfficialResponse).where(CivicOfficialResponse.escalation_id == esc.id))
    svc.add_history(db, issue, "response_recorded", "admin", admin, from_value=prev, to_value=to,
                    data={"kind": body.kind, "attempt": esc.attempt, "official_reference": body.official_reference,
                          "received_on": body.received_on.isoformat(), "from_office": body.from_office})
    svc.notify_participants(db, issue, "official_response", str(n), {"kind": body.kind, "status": to})
    return _done(db, admin, reference)


def recipients_csv(db: Session, admin: User, reference: str) -> str:
    issue = svc.get_issue(db, admin, reference)
    if issue.escalation is None:
        raise api_error(404, "no_representation", "This issue has no escalation yet.")
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["position", "type", "identifier", "name_en", "name_mr", "designation_en", "designation_mr", "prabhag", "seat",
                "reasons", "verified", "source"])
    for r in issue.escalation.recipients:
        w.writerow([r.position, r.recipient_type, r.identifier, r.name_en or "", r.name_mr or "", r.designation_en, r.designation_mr,
                    r.ward_number or "", r.seat or "", ";".join(r.reasons), "yes" if r.is_verified else "no", r.source_note or ""])
    return "\ufeff" + buf.getvalue()


def representations(db: Session, admin: User, *, limit: int, offset: int) -> list[dict]:
    rows = db.execute(select(CivicRepresentation, CivicIssue.reference, CivicIssue.title, CivicEscalation.dispatch_status)
                      .join(CivicEscalation, CivicEscalation.id == CivicRepresentation.escalation_id)
                      .join(CivicIssue, CivicIssue.id == CivicEscalation.issue_id)
                      .order_by(CivicRepresentation.id.desc()).limit(limit).offset(offset)).all()
    return [{"reference": ref, "title": title, "version": r.version, "kind": r.kind, "created_at": r.created_at, "dispatch_status": ds}
            for r, ref, title, ds in rows]


# ---------- configuration ----------

def _audit(db: Session, admin: User, entity: str, entity_id, action: str, before: dict | None, after: dict | None, reason: str) -> None:
    db.add(CivicAdminAudit(entity=entity, entity_id=str(entity_id), action=action, before=before, after=after, reason=reason, actor_id=admin.id))


def _threshold_dict(c: CivicThresholdConfig) -> dict:
    return {"category": c.category, "scope": c.scope, "ward": c.ward_number, "required_supporters": c.required_supporters,
            "effective_from": c.effective_from.isoformat(), "is_active": c.is_active}


def _names(db: Session, ids) -> dict:
    ids = {i for i in ids if i}
    return {u.id: u.name for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}


def threshold_out(c: CivicThresholdConfig, names: dict) -> s.ThresholdOut:
    return s.ThresholdOut(id=c.id, category=c.category, scope=c.scope, ward=c.ward_number, required_supporters=c.required_supporters,
                          effective_from=c.effective_from, is_active=c.is_active, reason=c.reason, created_by=names.get(c.created_by_id),
                          updated_by=names.get(c.updated_by_id), created_at=c.created_at, updated_at=c.updated_at)


def list_thresholds(db: Session) -> list[s.ThresholdOut]:
    rows = db.scalars(select(CivicThresholdConfig).order_by(CivicThresholdConfig.is_active.desc(), CivicThresholdConfig.scope,
                                                            CivicThresholdConfig.category.nulls_first(), CivicThresholdConfig.ward_number.nulls_first(),
                                                            CivicThresholdConfig.effective_from.desc())).all()
    names = _names(db, [i for c in rows for i in (c.created_by_id, c.updated_by_id)])
    return [threshold_out(c, names) for c in rows]


def create_threshold(db: Session, admin: User, body: s.ThresholdIn) -> s.ThresholdOut:
    """Applies to issues raised from its effective date; issues already raised keep their own threshold."""
    if body.scope == "citywide" and body.ward is not None:
        raise api_error(422, "citywide_has_no_ward", "A citywide threshold cannot name a prabhag.")
    eff = body.effective_from or svc.today()
    if eff < svc.today():
        raise api_error(422, "date_in_past", "A new threshold cannot take effect in the past.")
    c = CivicThresholdConfig(category=body.category.value if body.category else None, scope=body.scope, ward_number=body.ward,
                             required_supporters=body.required_supporters, effective_from=eff, reason=body.reason,
                             created_by_id=admin.id, updated_by_id=admin.id)
    db.add(c)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "threshold_exists", "An active threshold for this category, scope, prabhag and date already exists; edit it instead.") from None
    _audit(db, admin, "threshold_config", c.id, "create", None, _threshold_dict(c), body.reason)
    db.commit()
    db.refresh(c)
    return threshold_out(c, _names(db, [admin.id]))


def update_threshold(db: Session, admin: User, config_id: int, body: s.ThresholdPatch) -> s.ThresholdOut:
    c = db.scalar(select(CivicThresholdConfig).where(CivicThresholdConfig.id == config_id).with_for_update())
    if c is None:
        raise api_error(404, "not_found", "Threshold configuration not found.")
    if body.required_supporters is None and body.is_active is None:
        raise api_error(422, "nothing_to_change", "Change the number of supporters or the active state.")
    before = _threshold_dict(c)
    if body.required_supporters is not None:
        c.required_supporters = body.required_supporters
    if body.is_active is not None:
        c.is_active = body.is_active
    c.updated_by_id = admin.id
    c.reason = body.reason
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "threshold_exists", "Another active threshold already has this key.") from None
    _audit(db, admin, "threshold_config", c.id, "update", before, _threshold_dict(c), body.reason)
    db.commit()
    db.refresh(c)
    return threshold_out(c, _names(db, [c.created_by_id, c.updated_by_id]))


def department_out(d: CivicDepartment) -> s.DepartmentOut:
    return s.DepartmentOut(id=d.id, code=d.code, name_en=d.name_en, name_mr=d.name_mr, categories=d.categories, is_verified=d.is_verified,
                           source_url=d.source_url, notes=d.notes, is_active=d.is_active, position=d.position)


def _dept_dict(d: CivicDepartment) -> dict:
    return {k: v for k, v in department_out(d).model_dump().items() if k != "id"}


def list_departments(db: Session) -> list[s.DepartmentOut]:
    return [department_out(d) for d in db.scalars(select(CivicDepartment).order_by(CivicDepartment.position, CivicDepartment.id))]


def _verified_source(is_verified: bool, source: str | None) -> None:
    if is_verified and not source:
        raise api_error(422, "source_required", "A department can be marked verified only with an official https:// source.")


def create_department(db: Session, admin: User, body: s.DepartmentIn) -> s.DepartmentOut:
    _verified_source(body.is_verified, body.source_url)
    pos = (db.scalar(select(func.max(CivicDepartment.position))) or 0) + 1
    d = CivicDepartment(code=body.code, name_en=body.name_en, name_mr=body.name_mr, categories=sorted({c.value for c in body.categories}),
                        is_verified=body.is_verified, source_url=body.source_url, notes=body.notes, position=pos,
                        created_by_id=admin.id, updated_by_id=admin.id)
    db.add(d)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "department_exists", "A department with this code already exists.") from None
    _audit(db, admin, "department", d.id, "create", None, _dept_dict(d), body.reason)
    db.commit()
    return department_out(d)


def update_department(db: Session, admin: User, dept_id: int, body: s.DepartmentPatch) -> s.DepartmentOut:
    """Changes affect future escalations only; existing recipient snapshots are never rewritten."""
    d = db.scalar(select(CivicDepartment).where(CivicDepartment.id == dept_id).with_for_update())
    if d is None:
        raise api_error(404, "not_found", "Department not found.")
    before = _dept_dict(d)
    changes = body.model_dump(exclude_unset=True, exclude={"reason"})
    if not changes:
        raise api_error(422, "nothing_to_change", "No change was given.")
    if "categories" in changes and changes["categories"] is not None:
        changes["categories"] = sorted({str(c) for c in changes["categories"]})
    for k, v in changes.items():
        if v is None and k in ("name_en", "name_mr", "categories", "is_verified", "is_active"):
            continue
        setattr(d, k, v)
    _verified_source(d.is_verified, d.source_url)
    d.updated_by_id = admin.id
    db.flush()
    _audit(db, admin, "department", d.id, "update", before, _dept_dict(d), body.reason)
    db.commit()
    return department_out(d)


def audit(db: Session, *, limit: int, offset: int) -> list[s.AuditOut]:
    rows = db.scalars(select(CivicAdminAudit).order_by(CivicAdminAudit.id.desc()).limit(limit).offset(offset)).all()
    names = _names(db, [r.actor_id for r in rows])
    return [s.AuditOut(id=r.id, entity=r.entity, entity_id=r.entity_id, action=r.action, before=r.before, after=r.after, reason=r.reason,
                       actor=names.get(r.actor_id), created_at=r.created_at) for r in rows]
