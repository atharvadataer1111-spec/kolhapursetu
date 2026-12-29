"""Fund transparency API. Reading is public (no login). Changing data needs the admin role
(from the server-side session) and is disabled when KS_ENVIRONMENT=production."""

import uuid
from datetime import date
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Path, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import api_error
from app.database.session import get_db
from app.modules.funds import documents
from app.modules.funds import schemas as s
from app.modules.funds import service
from app.modules.funds.models import DocumentKind, ProjectCategory, ProjectStatus
from app.modules.users.dependencies import AdminUser

router = APIRouter(prefix="/funds", tags=["funds"])
DB = Annotated[Session, Depends(get_db)]
Cfg = Annotated[Settings, Depends(get_settings)]
FY = Annotated[str, Path(pattern=r"^[0-9]{4}-[0-9]{2}$")]
FYQuery = Annotated[str, Query(pattern=r"^[0-9]{4}-[0-9]{2}$")]
DatasetQ = Annotated[s.Dataset, Query()]
Code = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{3,32}$")]


def require_admin_enabled(settings: Cfg) -> None:
    if not settings.funds_admin_enabled:
        raise api_error(404, "not_found", "Not available.")


admin = APIRouter(prefix="/funds/admin", tags=["funds (administration)"], dependencies=[Depends(require_admin_enabled)])


# ---------- public ----------

@router.get("/years", response_model=list[s.YearOut])
def years(db: DB):
    return service.list_years(db)


@router.get("/sources", response_model=list[s.SourceOut])
def sources(db: DB):
    return service.list_sources(db)


@router.get("/budget/{fy}", response_model=s.BudgetSummaryOut)
def budget(fy: FY, db: DB):
    """Official published budget estimate for one financial year (never combined with another year)."""
    return service.budget_summary(db, fy)


@router.get("/budget/{fy}/lines", response_model=s.BudgetLinesOut)
def budget_lines(
    fy: FY, db: DB,
    q: Annotated[str | None, Query(max_length=60)] = None,
    side: Literal["receipt", "expenditure"] | None = None,
    group: Annotated[str | None, Query(pattern=r"^[A-La-l][0-9]{2,3}$")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return service.budget_lines(db, fy, q, side, group, limit, offset)


@router.get("/wards", response_model=s.WardsOverviewOut)
def wards(fy: FYQuery, db: DB, dataset: DatasetQ = "official"):
    return service.wards_overview(db, fy, dataset)


@router.get("/wards/{ward}", response_model=s.WardDetailOut)
def ward(ward: Annotated[int, Path(ge=1, le=99)], fy: FYQuery, db: DB, dataset: DatasetQ = "official"):
    return service.ward_detail(db, ward, fy, dataset)


@router.get("/projects", response_model=s.ProjectListOut)
def projects(
    db: DB, dataset: DatasetQ = "official",
    q: Annotated[str | None, Query(max_length=80)] = None,
    ward: Annotated[int | None, Query(ge=1, le=99)] = None,
    category: ProjectCategory | None = None,
    status_: Annotated[ProjectStatus | None, Query(alias="status")] = None,
    fy: Annotated[str | None, Query(pattern=r"^[0-9]{4}-[0-9]{2}$")] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return service.list_projects(db, dataset, q, ward, category, status_, fy, limit, offset)


@router.get("/projects/{code}", response_model=s.ProjectDetailOut)
def project(code: Code, db: DB):
    return service.project_detail(db, code)


@router.get("/projects/{code}/documents/{doc_id}")
def project_document(code: Code, doc_id: uuid.UUID, db: DB, settings: Cfg):
    d = service.project_document(db, code, doc_id)
    path = documents.resolve(settings.funds_documents_path, d.stored_name)
    # PDFs are always downloaded (never rendered inline); images are shown inline.
    disposition = "attachment" if d.content_type == "application/pdf" else "inline"
    return FileResponse(path, media_type=d.content_type, headers={
        "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(d.original_name or 'document')}",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=300",
    })


# ---------- administration ----------

@admin.post("/years", status_code=status.HTTP_201_CREATED)
def admin_year(body: s.YearCreate, user: AdminUser, db: DB):
    fy = service.admin_create_year(db, user, body)
    return {"code": fy.code, "start_date": fy.start_date, "end_date": fy.end_date}


@admin.post("/sources", response_model=s.SourceOut, status_code=status.HTTP_201_CREATED)
def admin_source(body: s.SourceCreate, user: AdminUser, db: DB):
    return service.admin_create_source(db, user, body)


@admin.post("/allocations", status_code=status.HTTP_201_CREATED)
def admin_allocation(body: s.AllocationCreate, user: AdminUser, db: DB):
    a = service.admin_create_allocation(db, user, body)
    return {"id": a.id, "is_demo": a.is_demo, "verification_status": a.verification_status}


@admin.patch("/allocations/{alloc_id}")
def admin_allocation_update(alloc_id: int, body: s.AllocationUpdate, user: AdminUser, db: DB):
    a = service.admin_update_allocation(db, user, alloc_id, body)
    return {"id": a.id, "amount": a.amount, "verification_status": a.verification_status}


@admin.post("/projects", response_model=s.ProjectDetailOut, status_code=status.HTTP_201_CREATED)
def admin_project(body: s.ProjectCreate, user: AdminUser, db: DB):
    p = service.admin_create_project(db, user, body)
    return service.project_detail(db, p.code)


@admin.patch("/projects/{code}", response_model=s.ProjectDetailOut)
def admin_project_update(code: Code, body: s.ProjectUpdate, user: AdminUser, db: DB):
    p = service.admin_update_project(db, user, code, body)
    return service.project_detail(db, p.code)


@admin.post("/projects/{code}/transactions", response_model=s.ProjectDetailOut, status_code=status.HTTP_201_CREATED)
def admin_transaction(code: Code, body: s.TransactionCreate, user: AdminUser, db: DB):
    service.admin_add_transaction(db, user, code, body)
    return service.project_detail(db, code)


@admin.post("/projects/{code}/documents", response_model=s.DocumentOut, status_code=status.HTTP_201_CREATED)
async def admin_document(
    code: Code, user: AdminUser, db: DB, settings: Cfg,
    kind: Annotated[DocumentKind, Form()],
    title_en: Annotated[str, Form(min_length=3, max_length=300)],
    source_id: Annotated[int, Form()],
    title_mr: Annotated[str | None, Form(max_length=300)] = None,
    url: Annotated[str | None, Form(max_length=500)] = None,
    credit: Annotated[str | None, Form(max_length=300)] = None,
    record_date: Annotated[date | None, Form()] = None,
    file: Annotated[UploadFile | None, File()] = None,
):
    d = await service.admin_add_document(db, user, settings, code, kind, title_en, title_mr or None, source_id, url or None,
                                         credit or None, record_date, file)
    return service.document_out(d, code.upper())


@admin.post("/projects/{code}/status", response_model=s.ProjectDetailOut)
def admin_status(code: Code, body: s.ProjectStatusChange, user: AdminUser, db: DB):
    service.admin_change_status(db, user, code, body)
    return service.project_detail(db, code)


@admin.post("/verify")
def admin_verify(body: s.VerifyRequest, user: AdminUser, db: DB):
    return service.admin_verify(db, user, body)


@admin.get("/audit", response_model=list[s.AuditOut])
def admin_audit(user: AdminUser, db: DB, limit: Annotated[int, Query(ge=1, le=200)] = 50):
    return service.audit_log(db, limit)
