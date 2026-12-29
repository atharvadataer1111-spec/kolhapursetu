from fastapi import UploadFile
from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.permissions import Role, can_manage_complaint, can_view_complaint
from app.core.security import new_complaint_reference, normalise_reference_query
from app.modules.complaints.models import (
    STATUS_TRANSITIONS,
    Complaint,
    ComplaintAttachment,
    ComplaintStatus,
    ComplaintStatusHistory,
)
from app.modules.complaints.schemas import (
    AttachmentOut,
    ComplaintCreate,
    ComplaintDetail,
    ComplaintSummary,
    HistoryOut,
    RecipientOut,
)
from app.modules.users.models import User
from app.modules.wards.models import Office, Representative, Ward
from app.storage import files

API_PREFIX = "/api/v1"


# ---------- recipients ----------

def resolve_recipient(db: Session, code: str, ward: int) -> tuple[Representative | None, Office | None]:
    if code == "general":
        return None, None
    office = db.get(Office, code)
    if office is not None:
        if office.holder_id is None:
            raise api_error(422, "recipient_unavailable", "This office has no current holder.")
        return db.get(Representative, office.holder_id), office
    rep = db.scalar(select(Representative).where(Representative.code == code, Representative.kind == "corporator"))
    if rep is None or not rep.is_current:
        raise api_error(422, "recipient_unknown", "Unknown recipient.")
    if rep.ward_number != ward:
        # A corporator represents one prabhag; keep complaint and recipient consistent.
        raise api_error(422, "recipient_ward_mismatch", "The selected corporator does not represent this prabhag.", recipient_ward=rep.ward_number)
    return rep, None


def recipient_out(c: Complaint) -> RecipientOut:
    if c.recipient_office is not None:
        o = c.recipient_office
        return RecipientOut(kind="office", code=o.code, office_code=o.code, name_en=o.holder_display_en, name_mr=o.holder_display_mr,
                            ward=c.recipient_representative.ward_number if c.recipient_representative else None)
    r = c.recipient_representative
    if r is not None:
        return RecipientOut(kind="corporator", code=r.code, name_en=r.name_en, name_mr=r.name_mr, ward=r.ward_number, seat=r.seat, seat_mr=r.seat_mr)
    return RecipientOut(kind="general", code="general")


# ---------- create ----------

async def read_limited(upload: UploadFile, limit: int) -> bytes:
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise api_error(413, "attachment_too_large", f"Each photo must be at most {limit // (1024 * 1024)} MB.", file=files.safe_display_name(upload.filename, ""))
    return data


async def create_complaint(db: Session, settings: Settings, citizen: User, data: ComplaintCreate, photos: list[UploadFile]) -> Complaint:
    photos = [p for p in photos if p.filename or (p.size or 0) > 0]  # browsers may send an empty part
    if len(photos) > settings.max_attachments:
        raise api_error(422, "too_many_attachments", f"At most {settings.max_attachments} photos are allowed.")
    if db.get(Ward, data.ward) is None:
        raise api_error(422, "ward_unknown", f"Prabhag {data.ward} does not exist.")
    rep, office = resolve_recipient(db, data.recipient, data.ward)

    # Validate every photo before writing anything.
    processed = []
    for p in photos:
        raw = await read_limited(p, settings.max_upload_bytes)
        if not raw:
            raise api_error(422, "attachment_empty", "A selected photo is empty.")
        processed.append(files.process_image(raw, p.filename, settings.max_image_pixels))

    stored: list[str] = []
    try:
        for attempt in range(5):  # a reference collision is astronomically unlikely, but handled
            complaint = Complaint(
                reference=new_complaint_reference(), citizen_id=citizen.id, title=data.title, description=data.description,
                category=data.category.value, ward_number=data.ward, location=data.location,
                recipient_representative_id=rep.id if rep else None, recipient_office_code=office.code if office else None,
                status=ComplaintStatus.SUBMITTED.value, is_demo=True,
            )
            complaint.history.append(ComplaintStatusHistory(from_status=None, to_status=ComplaintStatus.SUBMITTED.value, changed_by_id=citizen.id))
            for img in processed:
                name, digest = files.store(settings.attachments_path, img)
                stored.append(name)
                complaint.attachments.append(ComplaintAttachment(
                    stored_name=name, original_name=img.original_name, content_type=img.content_type, size_bytes=len(img.data),
                    width=img.width, height=img.height, sha256=digest, uploaded_by_id=citizen.id,
                ))
            db.add(complaint)
            try:
                db.commit()
                break
            except IntegrityError as exc:
                db.rollback()
                files.remove_quietly(settings.attachments_path, stored)
                stored.clear()
                if "reference" not in str(exc.orig) or attempt == 4:
                    raise
    except Exception:
        files.remove_quietly(settings.attachments_path, stored)
        raise
    return get_complaint_for(db, citizen, complaint.reference)


# ---------- read ----------

def _with_relations(q: Select) -> Select:
    return q.options(
        selectinload(Complaint.recipient_representative), selectinload(Complaint.recipient_office),
        selectinload(Complaint.attachments), selectinload(Complaint.history).selectinload(ComplaintStatusHistory.changed_by),
    )


def get_complaint_for(db: Session, user: User, reference: str) -> Complaint:
    """404 (not 403) when the complaint exists but belongs to someone else: no enumeration."""
    c = db.scalar(_with_relations(select(Complaint).where(Complaint.reference == reference.upper())))
    if c is None or not can_view_complaint(user, c):
        raise api_error(404, "not_found", "Complaint not found.")
    return c


def to_summary(c: Complaint) -> ComplaintSummary:
    return ComplaintSummary(
        reference=c.reference, title=c.title, category=c.category, ward=c.ward_number, status=c.status,
        created_at=c.created_at, updated_at=c.updated_at, recipient=recipient_out(c), attachment_count=len(c.attachments), is_demo=c.is_demo,
    )


def _changed_by(h: ComplaintStatusHistory, c: Complaint) -> str:
    if h.changed_by is None:
        return "system"
    if h.changed_by_id == c.citizen_id:
        return "citizen"
    return "admin" if h.changed_by.role == Role.ADMIN else "official" if h.changed_by.role == Role.OFFICIAL else "system"


def to_detail(c: Complaint) -> ComplaintDetail:
    s = to_summary(c)
    return ComplaintDetail(
        **s.model_dump(), description=c.description, location=c.location,
        attachments=[AttachmentOut(id=a.id, original_name=a.original_name, content_type=a.content_type, size_bytes=a.size_bytes,
                                   width=a.width, height=a.height, url=f"{API_PREFIX}/complaints/{c.reference}/attachments/{a.id}")
                     for a in c.attachments],
        history=[HistoryOut(from_status=h.from_status, to_status=h.to_status, changed_at=h.changed_at, changed_by=_changed_by(h, c), remarks=h.remarks)
                 for h in c.history],
    )


def _filtered(q: Select, status: ComplaintStatus | None, search: str | None) -> Select:
    if status is not None:
        q = q.where(Complaint.status == status.value)
    if search:
        norm = normalise_reference_query(search)
        if norm:
            q = q.where(func.replace(Complaint.reference, "-", "").contains(norm, autoescape=True))
    return q


def list_complaints(db: Session, base: Select, status: ComplaintStatus | None, search: str | None, limit: int, offset: int):
    q = _filtered(base, status, search)
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery()))
    rows = db.scalars(_with_relations(q).order_by(Complaint.created_at.desc(), Complaint.id).limit(limit).offset(offset)).all()
    sub = base.order_by(None).subquery()
    counts_rows = db.execute(select(sub.c.status, func.count()).group_by(sub.c.status)).all()
    counts = {s.value: 0 for s in ComplaintStatus}
    for st, n in counts_rows:
        counts[st] = n
    counts["all"] = sum(v for k, v in counts.items() if k != "all")
    return rows, total, counts


def own_complaints_query(user: User) -> Select:
    return select(Complaint).where(Complaint.citizen_id == user.id)


def staff_complaints_query(user: User) -> Select:
    q = select(Complaint)
    if user.role == Role.ADMIN:
        return q
    # Officials: preliminary scope = their assigned prabhag.
    return q.where(Complaint.ward_number == (user.home_ward_number if user.home_ward_number is not None else -1))


def attachment_for(db: Session, user: User, reference: str, attachment_id) -> ComplaintAttachment:
    c = get_complaint_for(db, user, reference)
    for a in c.attachments:
        if a.id == attachment_id:
            return a
    raise api_error(404, "not_found", "Attachment not found.")


# ---------- status ----------

def change_status(db: Session, actor: User, reference: str, to_status: ComplaintStatus, remarks: str | None) -> Complaint:
    c = db.scalar(select(Complaint).where(Complaint.reference == reference.upper()).with_for_update())
    if c is None or not can_view_complaint(actor, c):
        raise api_error(404, "not_found", "Complaint not found.")
    if not can_manage_complaint(actor, c):
        raise api_error(403, "forbidden", "You are not authorised to update this complaint.")
    current = ComplaintStatus(c.status)
    if to_status not in STATUS_TRANSITIONS[current]:
        raise api_error(409, "invalid_transition", f"Cannot change status from {current.value} to {to_status.value}.",
                        allowed=sorted(s.value for s in STATUS_TRANSITIONS[current]))
    remarks = (remarks or "").strip() or None
    if to_status == ComplaintStatus.REJECTED and not remarks:
        raise api_error(422, "remarks_required", "A reason is required when rejecting a complaint.")
    c.status = to_status.value
    db.add(ComplaintStatusHistory(complaint_id=c.id, from_status=current.value, to_status=to_status.value, changed_by_id=actor.id, remarks=remarks))
    db.commit()
    db.expire_all()
    return get_complaint_for(db, actor, reference)
