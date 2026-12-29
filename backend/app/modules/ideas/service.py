"""Idea Bank logic. Ideas are prototype records in Kolhapur Setu's own database; nothing here is
sent to KMC, and no status is set automatically."""

from datetime import datetime, timedelta, timezone

from fastapi import UploadFile
from sqlalchemy import Select, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.permissions import Role
from app.core.security import new_idea_reference
from app.modules.ideas.models import (
    IDEA_TRANSITIONS,
    OFFICIAL_DECISION_STATUSES,
    Idea,
    IdeaAttachment,
    IdeaStatus,
    IdeaStatusHistory,
    IdeaSupport,
)
from app.modules.ideas.schemas import AttachmentOut, HistoryOut, IdeaCreate, IdeaDetail, IdeaSummary, IdeaUpdate, StatusChange, SupportState
from app.modules.users.models import User
from app.modules.wards.models import Ward
from app.storage import files

API_PREFIX = "/api/v1"
SUMMARY_CHARS = 180


def require_citizen(user: User) -> None:
    """Ideas and supports come from citizen accounts; staff accounts moderate instead."""
    if user.role != Role.CITIZEN:
        raise api_error(403, "citizens_only", "Only citizen accounts can submit or support ideas.")


def _is_admin(user: User | None) -> bool:
    return user is not None and user.role == Role.ADMIN


# ---------- reading ----------

def _with_relations(q: Select) -> Select:
    return q.options(selectinload(Idea.attachments), selectinload(Idea.history).selectinload(IdeaStatusHistory.changed_by))


def visible_to(viewer: User | None):
    """Published ideas are public. An unpublished idea is visible only to its author and admins."""
    if _is_admin(viewer):
        return True
    if viewer is None:
        return Idea.is_published.is_(True)
    return or_(Idea.is_published.is_(True), Idea.author_id == viewer.id)


def get_idea(db: Session, viewer: User | None, reference: str, *, lock: bool = False) -> Idea:
    q = select(Idea).where(Idea.reference == reference.upper(), visible_to(viewer))
    if lock:
        q = q.with_for_update()
    else:
        q = _with_relations(q)
    idea = db.scalar(q)
    if idea is None:
        raise api_error(404, "not_found", "Idea not found.")
    return idea


def _summary_text(text: str) -> str:
    one = " ".join(text.split())
    return one if len(one) <= SUMMARY_CHARS else one[: SUMMARY_CHARS - 1].rsplit(" ", 1)[0] + "…"


def _attachment_url(idea: Idea, a: IdeaAttachment) -> str:
    return f"{API_PREFIX}/ideas/{idea.reference}/attachments/{a.id}"


def supported_ids(db: Session, viewer: User | None, idea_ids: list) -> set:
    if viewer is None or not idea_ids:
        return set()
    return set(db.scalars(select(IdeaSupport.idea_id).where(IdeaSupport.user_id == viewer.id, IdeaSupport.idea_id.in_(idea_ids))))


def to_summary(idea: Idea, viewer: User | None, supported: set) -> IdeaSummary:
    first = idea.attachments[0] if idea.attachments else None
    return IdeaSummary(
        reference=idea.reference, title=idea.title, summary=_summary_text(idea.description), category=idea.category,
        ward=idea.ward_number, status=idea.status, support_count=idea.support_count, created_at=idea.created_at,
        photo_url=_attachment_url(idea, first) if first else None, supported_by_me=idea.id in supported,
        is_mine=viewer is not None and idea.author_id == viewer.id, is_published=idea.is_published, is_demo=idea.is_demo,
    )


def _changed_by(h: IdeaStatusHistory, idea: Idea) -> str:
    if h.changed_by_id is not None and h.changed_by_id == idea.author_id:
        return "author"
    if h.changed_by is not None and h.changed_by.role == Role.ADMIN:
        return "admin"
    return "system"


def can_edit(idea: Idea, viewer: User | None) -> bool:
    return viewer is not None and idea.author_id == viewer.id and idea.status == IdeaStatus.SUBMITTED and idea.is_published


def can_support(idea: Idea, viewer: User | None) -> bool:
    # Signed-out visitors see the button and are asked to log in; the API checks again.
    if viewer is None:
        return idea.is_published
    return idea.is_published and viewer.role == Role.CITIZEN and idea.author_id != viewer.id


def to_detail(db: Session, idea: Idea, viewer: User | None) -> IdeaDetail:
    s = to_summary(idea, viewer, supported_ids(db, viewer, [idea.id]))
    return IdeaDetail(
        **s.model_dump(), description=idea.description, expected_benefit=idea.expected_benefit, location=idea.location,
        updated_at=idea.updated_at,
        attachments=[AttachmentOut(id=a.id, content_type=a.content_type, width=a.width, height=a.height, url=_attachment_url(idea, a))
                     for a in idea.attachments],
        history=[HistoryOut(action=h.action, from_status=h.from_status, to_status=h.to_status, changed_at=h.changed_at,
                            changed_by=_changed_by(h, idea), remarks=h.remarks, official_reference=h.official_reference)
                 for h in idea.history],
        can_edit=can_edit(idea, viewer), can_support=can_support(idea, viewer),
    )


def list_ideas(db: Session, viewer: User | None, *, q: str | None, category: str | None, ward: int | None, status: str | None,
               sort: str, limit: int, offset: int):
    """Public feed: published ideas only."""
    base = select(Idea).where(Idea.is_published.is_(True))
    if ward is not None:
        base = base.where(Idea.ward_number == ward)
    if status:
        base = base.where(Idea.status == status)
    if q and q.strip():
        term = q.strip()
        base = base.where(or_(Idea.title.icontains(term, autoescape=True), Idea.description.icontains(term, autoescape=True)))
    # Category counts for the current search/prabhag, before the category filter (for the chips).
    sub = base.subquery()
    counts = {k: v for k, v in db.execute(select(sub.c.category, func.count()).group_by(sub.c.category)).all()}
    counts["all"] = sum(counts.values())
    if category:
        base = base.where(Idea.category == category)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    order = (Idea.support_count.desc(), Idea.created_at.desc()) if sort == "supported" else (Idea.created_at.desc(),)
    rows = db.scalars(base.options(selectinload(Idea.attachments)).order_by(*order, Idea.id).limit(limit).offset(offset)).all()
    supported = supported_ids(db, viewer, [r.id for r in rows])
    return [to_summary(r, viewer, supported) for r in rows], total, counts


def my_ideas(db: Session, user: User) -> list[IdeaSummary]:
    rows = db.scalars(select(Idea).where(Idea.author_id == user.id).options(selectinload(Idea.attachments))
                      .order_by(Idea.created_at.desc())).all()
    return [to_summary(r, user, set()) for r in rows]


def supported_ideas(db: Session, user: User) -> list[IdeaSummary]:
    rows = db.scalars(select(Idea).join(IdeaSupport, IdeaSupport.idea_id == Idea.id)
                      .where(IdeaSupport.user_id == user.id, Idea.is_published.is_(True))
                      .options(selectinload(Idea.attachments)).order_by(IdeaSupport.created_at.desc())).all()
    return [to_summary(r, user, {r.id for r in rows}) for r in rows]


def attachment_for(db: Session, viewer: User | None, reference: str, attachment_id) -> IdeaAttachment:
    idea = get_idea(db, viewer, reference)
    for a in idea.attachments:
        if a.id == attachment_id:
            return a
    raise api_error(404, "not_found", "Photo not found.")


# ---------- submitting and editing ----------

async def _read_limited(upload: UploadFile, limit: int) -> bytes:
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise api_error(413, "attachment_too_large", f"Each photo must be at most {limit // (1024 * 1024)} MB.",
                        file=files.safe_display_name(upload.filename, ""))
    return data


def _check_rate(db: Session, settings: Settings, user: User) -> None:
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    recent = db.scalar(select(func.count()).select_from(Idea).where(Idea.author_id == user.id, Idea.created_at >= since))
    if recent >= settings.ideas_per_day:
        raise api_error(429, "idea_rate_limited", f"You can submit at most {settings.ideas_per_day} ideas in 24 hours.", n=settings.ideas_per_day)


async def create_idea(db: Session, settings: Settings, user: User, data: IdeaCreate, photos: list[UploadFile]) -> Idea:
    require_citizen(user)
    photos = [p for p in photos if p.filename or (p.size or 0) > 0]
    if len(photos) > settings.max_attachments:
        raise api_error(422, "too_many_attachments", f"At most {settings.max_attachments} photos are allowed.")
    if data.ward is not None and db.get(Ward, data.ward) is None:
        raise api_error(422, "ward_unknown", f"Prabhag {data.ward} does not exist.")
    _check_rate(db, settings, user)

    processed = []
    for p in photos:  # validate (decode and re-encode) every photo before writing anything
        raw = await _read_limited(p, settings.max_upload_bytes)
        if not raw:
            raise api_error(422, "attachment_empty", "A selected photo is empty.")
        processed.append(files.process_image(raw, p.filename, settings.max_image_pixels))

    stored: list[str] = []
    try:
        for attempt in range(5):
            idea = Idea(reference=new_idea_reference(), author_id=user.id, title=data.title, description=data.description,
                        expected_benefit=data.expected_benefit, category=data.category.value, ward_number=data.ward,
                        location=data.location, status=IdeaStatus.SUBMITTED.value, is_demo=True)
            idea.history.append(IdeaStatusHistory(action="created", from_status=None, to_status=IdeaStatus.SUBMITTED.value, changed_by_id=user.id))
            for img in processed:
                name, digest = files.store(settings.ideas_path, img)
                stored.append(name)
                idea.attachments.append(IdeaAttachment(stored_name=name, original_name=img.original_name, content_type=img.content_type,
                                                       size_bytes=len(img.data), width=img.width, height=img.height, sha256=digest,
                                                       uploaded_by_id=user.id))
            db.add(idea)
            try:
                db.commit()
                break
            except IntegrityError as exc:
                db.rollback()
                files.remove_quietly(settings.ideas_path, stored)
                stored.clear()
                if "reference" not in str(exc.orig) or attempt == 4:
                    raise
    except Exception:
        files.remove_quietly(settings.ideas_path, stored)
        raise
    return get_idea(db, user, idea.reference)


def update_idea(db: Session, user: User, reference: str, body: IdeaUpdate) -> Idea:
    idea = get_idea(db, user, reference, lock=True)
    if idea.author_id != user.id:
        raise api_error(403, "forbidden", "Only the author can edit this idea.")
    if idea.status != IdeaStatus.SUBMITTED or not idea.is_published:
        raise api_error(409, "idea_locked", "An idea can be edited only until its review begins.")
    changes = body.model_dump(exclude_unset=True)
    if "ward" in changes:
        if changes["ward"] is not None and db.get(Ward, changes["ward"]) is None:
            raise api_error(422, "ward_unknown", "This prabhag does not exist.")
        idea.ward_number = changes.pop("ward")
    if "location" in changes:
        loc = changes.pop("location") or None
        if loc is not None and len(loc) < 3:
            raise api_error(422, "validation", "Location must be at least 3 characters, or left empty.")
        idea.location = loc
    for k, v in changes.items():
        if v is None:
            raise api_error(422, "validation", f"{k} cannot be empty.")
        setattr(idea, k, v.value if hasattr(v, "value") else v)
    db.add(IdeaStatusHistory(idea_id=idea.id, action="edited", from_status=idea.status, to_status=idea.status, changed_by_id=user.id))
    db.commit()
    db.expire_all()
    return get_idea(db, user, reference)


# ---------- support ----------

def support(db: Session, user: User, reference: str) -> SupportState:
    """Idempotent and race-safe: the unique constraint decides; the count moves only when a row
    was really inserted, in the same transaction."""
    require_citizen(user)
    idea = get_idea(db, user, reference, lock=False)
    if not idea.is_published:
        raise api_error(404, "not_found", "Idea not found.")
    if idea.author_id == user.id:
        raise api_error(422, "own_idea", "You cannot support your own idea.")
    inserted = db.execute(
        pg_insert(IdeaSupport).values(idea_id=idea.id, user_id=user.id)
        .on_conflict_do_nothing(constraint="uq_idea_supports_idea_user").returning(IdeaSupport.id)
    ).scalar()
    if inserted is not None:
        db.execute(update(Idea).where(Idea.id == idea.id).values(support_count=Idea.support_count + 1))
    db.commit()
    return SupportState(reference=idea.reference, supported=True, support_count=db.scalar(select(Idea.support_count).where(Idea.id == idea.id)))


def withdraw(db: Session, user: User, reference: str) -> SupportState:
    require_citizen(user)
    idea = get_idea(db, user, reference, lock=False)
    removed = db.execute(delete(IdeaSupport).where(IdeaSupport.idea_id == idea.id, IdeaSupport.user_id == user.id).returning(IdeaSupport.id)).scalar()
    if removed is not None:
        db.execute(update(Idea).where(Idea.id == idea.id).values(support_count=Idea.support_count - 1))
    db.commit()
    return SupportState(reference=idea.reference, supported=False, support_count=db.scalar(select(Idea.support_count).where(Idea.id == idea.id)))


# ---------- administration ----------

def change_status(db: Session, admin: User, reference: str, body: StatusChange) -> Idea:
    idea = get_idea(db, admin, reference, lock=True)
    current = IdeaStatus(idea.status)
    if body.to_status not in IDEA_TRANSITIONS[current]:
        raise api_error(409, "invalid_transition", f"Cannot change status from {current.value} to {body.to_status.value}.",
                        allowed=sorted(s.value for s in IDEA_TRANSITIONS[current]))
    if body.to_status in OFFICIAL_DECISION_STATUSES and not body.official_reference:
        # Never make an idea look approved or acted on by KMC without verifiable official information.
        raise api_error(422, "official_reference_required", "This status records a KMC decision: give the official reference (order, resolution or link).")
    if body.to_status == IdeaStatus.NOT_ACCEPTED and not body.remarks:
        raise api_error(422, "remarks_required", "Give a reason when an idea is not accepted.")
    idea.status = body.to_status.value
    db.add(IdeaStatusHistory(idea_id=idea.id, action="status", from_status=current.value, to_status=body.to_status.value,
                             changed_by_id=admin.id, remarks=body.remarks, official_reference=body.official_reference))
    db.commit()
    db.expire_all()
    return get_idea(db, admin, reference)


def change_visibility(db: Session, admin: User, reference: str, published: bool, remarks: str) -> Idea:
    idea = get_idea(db, admin, reference, lock=True)
    if idea.is_published == published:
        raise api_error(409, "no_change", "The idea already has this visibility.")
    idea.is_published = published
    db.add(IdeaStatusHistory(idea_id=idea.id, action="republished" if published else "unpublished", from_status=idea.status,
                             to_status=idea.status, changed_by_id=admin.id, remarks=remarks.strip()))
    db.commit()
    db.expire_all()
    return get_idea(db, admin, reference)


def admin_list(db: Session, *, status: str | None, published: bool | None, limit: int, offset: int):
    base = select(Idea)
    if status:
        base = base.where(Idea.status == status)
    if published is not None:
        base = base.where(Idea.is_published.is_(published))
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.scalars(base.options(selectinload(Idea.attachments)).order_by(Idea.created_at.desc(), Idea.id).limit(limit).offset(offset)).all()
    return rows, total
