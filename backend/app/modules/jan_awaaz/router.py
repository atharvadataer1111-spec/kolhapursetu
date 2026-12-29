"""Jan Awaaz API. Browsing published community issues is public; raising and supporting need a
citizen account; verification, dispatch records and configuration need the admin role, read from the
server-side session (never from the browser)."""

import uuid
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Path, Query, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.database.session import get_db
from app.modules.jan_awaaz import admin as adm
from app.modules.jan_awaaz import representation_pdf
from app.modules.jan_awaaz import schemas as s
from app.modules.jan_awaaz import service
from app.modules.jan_awaaz.models import DISPATCH_METHODS, Category, Dispatch, Verification
from app.modules.users.dependencies import AdminUser, CurrentUser, get_optional_user
from app.modules.users.models import User
from app.storage import files

router = APIRouter(prefix="/jan-awaaz", tags=["jan awaaz"])
admin_router = APIRouter(prefix="/admin/jan-awaaz", tags=["jan awaaz (administration)"])
DB = Annotated[Session, Depends(get_db)]
Cfg = Annotated[Settings, Depends(get_settings)]
Viewer = Annotated[User | None, Depends(get_optional_user)]
Ref = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{3,20}$")]
WardFilter = Annotated[str | None, Query(pattern=r"^(citywide|[1-9][0-9]?)$")]
FILE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox"}


class Meta(BaseModel):
    categories: list[str]
    max_attachments: int
    max_upload_bytes: int
    accepted_types: list[str]
    issues_per_day: int
    dispatch_methods: list[str]


@router.get("/meta", response_model=Meta)
def meta(settings: Cfg):
    return Meta(categories=[c.value for c in Category], max_attachments=settings.max_attachments, max_upload_bytes=settings.max_upload_bytes,
                accepted_types=[t for t, _ in files.FORMATS.values()], issues_per_day=settings.jan_awaaz_issues_per_day,
                dispatch_methods=list(DISPATCH_METHODS))


@router.get("/overview", response_model=s.Overview)
def overview(viewer: Viewer, db: DB):
    return service.overview(db, viewer)


@router.get("/threshold", response_model=s.ThresholdPreview)
def threshold_preview(db: DB, category: Category, scope: Literal["prabhag", "citywide"] = "prabhag",
                      ward: Annotated[int | None, Query(ge=1, le=99)] = None):
    """The number of supporters an issue raised now would need (shown on the form before submitting)."""
    ward = ward if scope == "prabhag" else None
    cfg = service.resolve_threshold(db, category.value, scope, ward)
    return s.ThresholdPreview(category=category.value, scope=scope, ward=ward, required_supporters=cfg.required_supporters)


@router.get("/issues", response_model=s.IssueList)
def feed(
    viewer: Viewer, db: DB,
    q: Annotated[str | None, Query(max_length=80)] = None,
    category: Category | None = None,
    ward: WardFilter = None,
    status_: Annotated[Literal["gaining_support", "threshold_reached", "verified", "under_action", "resolved"] | None, Query(alias="status")] = None,
    sort: Literal["newest", "supported", "nearest", "priority"] = "newest",
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return service.list_issues(db, viewer, q=q, category=category.value if category else None, ward=ward, status=status_, sort=sort,
                               limit=limit, offset=offset)


@router.post("/issues", response_model=s.IssueDetail, status_code=status.HTTP_201_CREATED)
async def create(
    data: Annotated[s.IssueCreate, Form()], user: CurrentUser, db: DB, settings: Cfg,
    photos: Annotated[list[UploadFile], File()] = [],  # noqa: B006 - FastAPI copies defaults
):
    issue = await service.create_issue(db, settings, user, data, photos)
    return service.to_detail(db, issue, user)


@router.get("/my-activity", response_model=s.MyActivity)
def my_activity(user: CurrentUser, db: DB):
    return service.my_activity(db, user)


@router.post("/notifications/read")
def notifications_read(body: s.MarkRead, user: CurrentUser, db: DB):
    return {"updated": service.mark_read(db, user, body)}


@router.get("/issues/{reference}", response_model=s.IssueDetail)
def detail(reference: Ref, viewer: Viewer, db: DB):
    return service.to_detail(db, service.get_issue(db, viewer, reference), viewer)


@router.get("/issues/{reference}/history", response_model=list[s.HistoryOut])
def history(reference: Ref, viewer: Viewer, db: DB):
    return [service.history_out(h) for h in service.get_issue(db, viewer, reference).history]


@router.post("/issues/{reference}/support", response_model=s.SupportState)
def add_support(reference: Ref, user: CurrentUser, db: DB, settings: Cfg):
    return service.support(db, settings, user, reference)


@router.delete("/issues/{reference}/support", response_model=s.SupportState)
def remove_support(reference: Ref, user: CurrentUser, db: DB, settings: Cfg):
    return service.withdraw(db, settings, user, reference)


@router.post("/issues/{reference}/information", response_model=s.IssueDetail)
def provide_information(reference: Ref, body: s.InformationIn, user: CurrentUser, db: DB):
    return service.to_detail(db, service.provide_information(db, user, reference, body.information), user)


@router.get("/issues/{reference}/representation", response_model=s.RepresentationOut)
def representation(reference: Ref, viewer: Viewer, db: DB):
    return service.current_representation(db, viewer, reference)


@router.get("/issues/{reference}/representation.pdf")
def representation_pdf_file(reference: Ref, viewer: Viewer, db: DB, settings: Cfg, lang: Literal["en", "mr"] = "en"):
    rep = service.current_representation(db, viewer, reference)
    issue = service.get_issue(db, viewer, reference)
    paths = [files.resolve(settings.civic_path, a.stored_name) for a in issue.attachments]
    pdf = representation_pdf.render(rep.content, lang, [p for p in paths if p.exists()], settings.pdf_font_path)
    name = f"{issue.reference}-representation-v{rep.version}-{lang}.pdf"
    return Response(pdf, media_type="application/pdf", headers={**FILE_HEADERS, "Content-Disposition": f'inline; filename="{name}"',
                                                                 "Cache-Control": "private, no-store"})


@router.get("/issues/{reference}/attachments/{attachment_id}")
def attachment(reference: Ref, attachment_id: uuid.UUID, viewer: Viewer, db: DB, settings: Cfg):
    a = service.attachment_for(db, viewer, reference, attachment_id)
    path = files.resolve(settings.civic_path, a.stored_name)
    return FileResponse(path, media_type=a.content_type, headers={
        **FILE_HEADERS, "Content-Disposition": f"inline; filename*=UTF-8''{quote(a.original_name)}", "Cache-Control": "private, max-age=300"})


# ---------- administration ----------

@admin_router.get("/overview", response_model=s.AdminOverview)
def admin_overview(user: AdminUser, db: DB):
    return adm.overview(db)


@admin_router.get("/issues", response_model=s.AdminIssueList)
def admin_issues(
    user: AdminUser, db: DB,
    q: Annotated[str | None, Query(max_length=80)] = None,
    category: Category | None = None,
    ward: WardFilter = None,
    verification: Verification | None = None,
    dispatch: Dispatch | None = None,
    reached: bool | None = None,
    sort: Literal["newest", "supported", "nearest", "priority", "reached", "oldest_pending"] = "oldest_pending",
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return adm.list_issues(db, user, q=q, category=category.value if category else None, ward=ward,
                           verification=verification.value if verification else None, dispatch=dispatch.value if dispatch else None,
                           reached=reached, sort=sort, limit=limit, offset=offset)


@admin_router.get("/issues/{reference}", response_model=s.AdminIssueDetail)
def admin_detail(reference: Ref, user: AdminUser, db: DB):
    return adm.detail(db, user, reference)


@admin_router.post("/issues/{reference}/start-review", response_model=s.AdminIssueDetail)
def admin_start_review(reference: Ref, body: s.StartReviewIn, user: AdminUser, db: DB):
    return adm.start_review(db, user, reference, body)


@admin_router.post("/issues/{reference}/verify", response_model=s.AdminIssueDetail)
def admin_verify(reference: Ref, body: s.VerifyIn, user: AdminUser, db: DB):
    return adm.verify(db, user, reference, body)


@admin_router.post("/issues/{reference}/request-information", response_model=s.AdminIssueDetail)
def admin_request_information(reference: Ref, body: s.ReasonIn, user: AdminUser, db: DB):
    return adm.request_information(db, user, reference, body)


@admin_router.post("/issues/{reference}/reject", response_model=s.AdminIssueDetail)
def admin_reject(reference: Ref, body: s.ReasonIn, user: AdminUser, db: DB):
    return adm.reject(db, user, reference, body)


@admin_router.post("/issues/{reference}/mark-duplicate", response_model=s.AdminIssueDetail)
def admin_mark_duplicate(reference: Ref, body: s.DuplicateIn, user: AdminUser, db: DB):
    return adm.mark_duplicate(db, user, reference, body)


@admin_router.post("/issues/{reference}/threshold", response_model=s.AdminIssueDetail)
def admin_issue_threshold(reference: Ref, body: s.IssueThresholdIn, user: AdminUser, db: DB):
    return adm.change_issue_threshold(db, user, reference, body)


@admin_router.post("/issues/{reference}/dispatch-records", response_model=s.AdminIssueDetail)
def admin_dispatch(reference: Ref, body: s.DispatchIn, user: AdminUser, db: DB):
    return adm.record_dispatch(db, user, reference, body)


@admin_router.post("/issues/{reference}/responses", response_model=s.AdminIssueDetail)
def admin_response(reference: Ref, body: s.ResponseIn, user: AdminUser, db: DB):
    return adm.record_response(db, user, reference, body)


@admin_router.get("/issues/{reference}/recipients.csv")
def admin_recipients_csv(reference: Ref, user: AdminUser, db: DB):
    body = adm.recipients_csv(db, user, reference)
    return Response(body.encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={**FILE_HEADERS, "Content-Disposition": f'attachment; filename="{reference.upper()}-recipients.csv"'})


@admin_router.get("/representations")
def admin_representations(user: AdminUser, db: DB, limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    return adm.representations(db, user, limit=limit, offset=offset)


@admin_router.get("/thresholds", response_model=list[s.ThresholdOut])
def admin_thresholds(user: AdminUser, db: DB):
    return adm.list_thresholds(db)


@admin_router.post("/thresholds", response_model=s.ThresholdOut, status_code=status.HTTP_201_CREATED)
def admin_create_threshold(body: s.ThresholdIn, user: AdminUser, db: DB):
    return adm.create_threshold(db, user, body)


@admin_router.patch("/thresholds/{config_id}", response_model=s.ThresholdOut)
def admin_update_threshold(config_id: int, body: s.ThresholdPatch, user: AdminUser, db: DB):
    return adm.update_threshold(db, user, config_id, body)


@admin_router.get("/departments", response_model=list[s.DepartmentOut])
def admin_departments(user: AdminUser, db: DB):
    return adm.list_departments(db)


@admin_router.post("/departments", response_model=s.DepartmentOut, status_code=status.HTTP_201_CREATED)
def admin_create_department(body: s.DepartmentIn, user: AdminUser, db: DB):
    return adm.create_department(db, user, body)


@admin_router.patch("/departments/{dept_id}", response_model=s.DepartmentOut)
def admin_update_department(dept_id: int, body: s.DepartmentPatch, user: AdminUser, db: DB):
    return adm.update_department(db, user, dept_id, body)


@admin_router.get("/audit", response_model=list[s.AuditOut])
def admin_audit(user: AdminUser, db: DB, limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    return adm.audit(db, limit=limit, offset=offset)
