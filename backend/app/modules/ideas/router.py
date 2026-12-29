"""Idea Bank API. Browsing published ideas is public; submitting and supporting need a citizen
account; status changes and moderation need the admin role (read from the server-side session)."""

import uuid
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Path, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.database.session import get_db
from app.modules.ideas import service
from app.modules.ideas.models import OFFICIAL_DECISION_STATUSES, IdeaCategory, IdeaStatus
from app.modules.ideas.schemas import IdeaCreate, IdeaDetail, IdeaList, IdeaMeta, IdeaSummary, IdeaUpdate, StatusChange, SupportState, VisibilityChange
from app.modules.users.dependencies import AdminUser, CurrentUser, get_optional_user
from app.modules.users.models import User
from app.storage import files

router = APIRouter(prefix="/ideas", tags=["ideas"])
admin_router = APIRouter(prefix="/admin/ideas", tags=["ideas (administration)"])
DB = Annotated[Session, Depends(get_db)]
Cfg = Annotated[Settings, Depends(get_settings)]
Viewer = Annotated[User | None, Depends(get_optional_user)]
Ref = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{3,20}$")]


@router.get("/meta", response_model=IdeaMeta)
def meta(settings: Cfg):
    return IdeaMeta(
        categories=[c.value for c in IdeaCategory], statuses=[s.value for s in IdeaStatus],
        official_decision_statuses=sorted(s.value for s in OFFICIAL_DECISION_STATUSES),
        max_attachments=settings.max_attachments, max_upload_bytes=settings.max_upload_bytes,
        accepted_types=[t for t, _ in files.FORMATS.values()], ideas_per_day=settings.ideas_per_day,
    )


@router.get("", response_model=IdeaList)
def feed(
    viewer: Viewer, db: DB,
    q: Annotated[str | None, Query(max_length=80)] = None,
    category: IdeaCategory | None = None,
    ward: Annotated[int | None, Query(ge=1, le=99)] = None,
    status_: Annotated[IdeaStatus | None, Query(alias="status")] = None,
    sort: Literal["newest", "supported"] = "newest",
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    items, total, counts = service.list_ideas(db, viewer, q=q, category=category.value if category else None, ward=ward,
                                              status=status_.value if status_ else None, sort=sort, limit=limit, offset=offset)
    return IdeaList(items=items, total=total, counts=counts)


@router.get("/mine", response_model=list[IdeaSummary])
def mine(user: CurrentUser, db: DB):
    return service.my_ideas(db, user)


@router.get("/supported", response_model=list[IdeaSummary])
def supported(user: CurrentUser, db: DB):
    return service.supported_ideas(db, user)


@router.post("", response_model=IdeaDetail, status_code=status.HTTP_201_CREATED)
async def create(
    data: Annotated[IdeaCreate, Form()], user: CurrentUser, db: DB, settings: Cfg,
    photos: Annotated[list[UploadFile], File()] = [],  # noqa: B006 - FastAPI copies defaults
):
    idea = await service.create_idea(db, settings, user, data, photos)
    return service.to_detail(db, idea, user)


@router.get("/{reference}", response_model=IdeaDetail)
def detail(reference: Ref, viewer: Viewer, db: DB):
    return service.to_detail(db, service.get_idea(db, viewer, reference), viewer)


@router.patch("/{reference}", response_model=IdeaDetail)
def edit(reference: Ref, body: IdeaUpdate, user: CurrentUser, db: DB):
    return service.to_detail(db, service.update_idea(db, user, reference, body), user)


@router.post("/{reference}/support", response_model=SupportState)
def add_support(reference: Ref, user: CurrentUser, db: DB):
    return service.support(db, user, reference)


@router.delete("/{reference}/support", response_model=SupportState)
def remove_support(reference: Ref, user: CurrentUser, db: DB):
    return service.withdraw(db, user, reference)


@router.get("/{reference}/attachments/{attachment_id}")
def attachment(reference: Ref, attachment_id: uuid.UUID, viewer: Viewer, db: DB, settings: Cfg):
    a = service.attachment_for(db, viewer, reference, attachment_id)
    path = files.resolve(settings.ideas_path, a.stored_name)
    return FileResponse(path, media_type=a.content_type, headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(a.original_name)}",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=300",
    })


# ---------- administration ----------

@admin_router.get("", response_model=IdeaList)
def admin_ideas(
    user: AdminUser, db: DB,
    status_: Annotated[IdeaStatus | None, Query(alias="status")] = None,
    published: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    rows, total = service.admin_list(db, status=status_.value if status_ else None, published=published, limit=limit, offset=offset)
    return IdeaList(items=[service.to_summary(r, user, set()) for r in rows], total=total, counts={})


@admin_router.post("/{reference}/status", response_model=IdeaDetail)
def admin_status(reference: Ref, body: StatusChange, user: AdminUser, db: DB):
    """A Kolhapur Setu moderation step. Decision statuses need an official KMC reference."""
    return service.to_detail(db, service.change_status(db, user, reference, body), user)


@admin_router.post("/{reference}/visibility", response_model=IdeaDetail)
def admin_visibility(reference: Ref, body: VisibilityChange, user: AdminUser, db: DB):
    return service.to_detail(db, service.change_visibility(db, user, reference, body.published, body.remarks), user)
