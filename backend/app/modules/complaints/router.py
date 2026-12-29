"""Complaint API. Every complaint is DEMONSTRATION data: nothing is sent to KMC or to any representative."""

import uuid
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Path, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.database.session import get_db
from app.modules.complaints import service
from app.modules.complaints.models import ComplaintCategory, ComplaintStatus
from app.modules.complaints.schemas import ComplaintCreate, ComplaintDetail, ComplaintList, ComplaintMeta, StatusChange
from app.modules.users.dependencies import CurrentUser, StaffUser
from app.storage import files

router = APIRouter(tags=["complaints"])
staff_router = APIRouter(prefix="/staff", tags=["complaints (staff)"])
DB = Annotated[Session, Depends(get_db)]
Cfg = Annotated[Settings, Depends(get_settings)]
RefParam = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{3,20}$")]


@router.get("/complaints/meta", response_model=ComplaintMeta)
def meta(settings: Cfg):
    return ComplaintMeta(
        categories=[c.value for c in ComplaintCategory], statuses=[s.value for s in ComplaintStatus],
        max_attachments=settings.max_attachments, max_upload_bytes=settings.max_upload_bytes,
        accepted_types=[t for t, _ in files.FORMATS.values()],
    )


@router.post("/complaints", response_model=ComplaintDetail, status_code=status.HTTP_201_CREATED)
async def create(
    data: Annotated[ComplaintCreate, Form()],
    user: CurrentUser, db: DB, settings: Cfg,
    photos: Annotated[list[UploadFile], File()] = [],  # noqa: B006 - FastAPI copies defaults
):
    c = await service.create_complaint(db, settings, user, data, photos)
    return service.to_detail(c)


@router.get("/complaints", response_model=ComplaintList)
def my_complaints(
    user: CurrentUser, db: DB,
    status_: Annotated[ComplaintStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(max_length=40)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """The signed-in citizen's OWN complaints only (whatever their role)."""
    rows, total, counts = service.list_complaints(db, service.own_complaints_query(user), status_, q, limit, offset)
    return ComplaintList(items=[service.to_summary(c) for c in rows], total=total, counts=counts)


@router.get("/complaints/{reference}", response_model=ComplaintDetail)
def detail(reference: RefParam, user: CurrentUser, db: DB):
    return service.to_detail(service.get_complaint_for(db, user, reference))


@router.get("/complaints/{reference}/attachments/{attachment_id}")
def attachment(reference: RefParam, attachment_id: uuid.UUID, user: CurrentUser, db: DB, settings: Cfg):
    a = service.attachment_for(db, user, reference, attachment_id)
    path = files.resolve(settings.attachments_path, a.stored_name)
    return FileResponse(
        path, media_type=a.content_type,
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{quote(a.original_name)}",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, no-store",
        },
    )


@staff_router.get("/complaints", response_model=ComplaintList)
def staff_list(
    user: StaffUser, db: DB,
    status_: Annotated[ComplaintStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(max_length=40)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """Admin: all complaints. Official: complaints in their assigned prabhag (preliminary scope)."""
    rows, total, counts = service.list_complaints(db, service.staff_complaints_query(user), status_, q, limit, offset)
    return ComplaintList(items=[service.to_summary(c) for c in rows], total=total, counts=counts)


@staff_router.post("/complaints/{reference}/status", response_model=ComplaintDetail)
def staff_change_status(reference: RefParam, body: StatusChange, user: StaffUser, db: DB):
    """Demo workflow step by a Kolhapur Setu admin/official account. Not an official KMC update."""
    return service.to_detail(service.change_status(db, user, reference, body.to_status, body.remarks))
