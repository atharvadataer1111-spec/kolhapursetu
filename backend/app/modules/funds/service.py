import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy import Select, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.errors import api_error
from app.modules.funds import schemas as s
from app.modules.funds.kmc_budget import OPENING_BALANCE_HEAD
from app.modules.funds.models import (
    PROJECT_TRANSITIONS,
    BudgetLine,
    DataSource,
    DevelopmentProject,
    DocumentKind,
    FinancialYear,
    FundAllocation,
    FundsAuditLog,
    Measure,
    ProjectDocument,
    ProjectStatus,
    ProjectStatusHistory,
    ProjectTransaction,
    Verification,
)
from app.modules.funds.seed import ensure_financial_year, fy_dates
from app.modules.users.models import User
from app.modules.wards.models import Ward

API_PREFIX = "/api/v1"


def is_demo(dataset: s.Dataset) -> bool:
    return dataset == "demo"


def get_year(db: Session, code: str) -> FinancialYear:
    fy = db.scalar(select(FinancialYear).where(FinancialYear.code == code))
    if fy is None:
        raise api_error(404, "year_not_found", f"No records for financial year {code}.")
    return fy


def source_out(src: DataSource) -> s.SourceOut:
    return s.SourceOut.model_validate(src)


def _sources(db: Session, ids) -> list[s.SourceOut]:
    ids = sorted(set(ids))
    if not ids:
        return []
    return [source_out(x) for x in db.scalars(select(DataSource).where(DataSource.id.in_(ids)).order_by(DataSource.id))]


# ---------- years / sources ----------

def list_years(db: Session) -> list[s.YearOut]:
    def counts(model, demo: bool, col):
        rows = db.execute(select(col, func.count()).where(model.is_demo == demo).group_by(col)).all()
        return dict(rows)

    lines = counts(BudgetLine, False, BudgetLine.financial_year_id)
    off_alloc = counts(FundAllocation, False, FundAllocation.financial_year_id)
    demo_alloc = counts(FundAllocation, True, FundAllocation.financial_year_id)
    off_proj = counts(DevelopmentProject, False, DevelopmentProject.financial_year_id)
    demo_proj = counts(DevelopmentProject, True, DevelopmentProject.financial_year_id)
    return [
        s.YearOut(code=fy.code, start_date=fy.start_date, end_date=fy.end_date, official_budget_lines=lines.get(fy.id, 0),
                  official_allocations=off_alloc.get(fy.id, 0), demo_allocations=demo_alloc.get(fy.id, 0),
                  official_projects=off_proj.get(fy.id, 0), demo_projects=demo_proj.get(fy.id, 0))
        for fy in db.scalars(select(FinancialYear).order_by(FinancialYear.start_date.desc()))
    ]


def list_sources(db: Session) -> list[s.SourceOut]:
    return [source_out(x) for x in db.scalars(select(DataSource).order_by(DataSource.is_demo, DataSource.code))]


# ---------- official budget ----------

def budget_summary(db: Session, fy_code: str) -> s.BudgetSummaryOut:
    fy = get_year(db, fy_code)
    lines = db.scalars(select(BudgetLine).where(BudgetLine.financial_year_id == fy.id, BudgetLine.is_demo.is_(False))
                       .order_by(BudgetLine.row_number)).all()
    if not lines:
        raise api_error(404, "budget_not_found", f"No official budget has been imported for {fy_code}.")
    source_ids = {ln.source_id for ln in lines}
    if len(source_ids) != 1:  # one published budget per year; never blend two documents
        raise api_error(409, "multiple_budget_sources", "More than one budget source for this year.")
    src = db.get(DataSource, source_ids.pop())
    receipts = sum((ln.amount for ln in lines if ln.side == "receipt"), Decimal(0))
    opening = sum((ln.amount for ln in lines if ln.side == "receipt" and ln.head_name_mr == OPENING_BALANCE_HEAD), Decimal(0))
    expenditure = sum((ln.amount for ln in lines if ln.side == "expenditure"), Decimal(0))
    groups: dict[str, list[BudgetLine]] = defaultdict(list)
    for ln in lines:
        groups[ln.group_code].append(ln)
    group_out = [
        s.BudgetGroupOut(group_code=code, side=g[0].side, lines=len(g), total=sum((x.amount for x in g), Decimal(0)),
                         first_heads=[x.head_name_mr for x in g[:3]])
        for code, g in groups.items()
    ]
    largest = sorted((ln for ln in lines if ln.side == "expenditure"), key=lambda x: x.amount, reverse=True)[:10]
    na = "Not published in the official sources found (only the budget estimate is published)."
    return s.BudgetSummaryOut(
        financial_year=fy.code, source=source_out(src), line_count=len(lines), receipts_total=receipts,
        opening_balance_total=opening, expenditure_total=expenditure,
        measures=[
            s.MeasureAvailability(measure=Measure.BUDGETED, available=True, total=expenditure,
                                  note="Sum of the expenditure heads in the published annual budget estimate."),
            s.MeasureAvailability(measure=Measure.APPROVED, available=False, total=None, note=na),
            s.MeasureAvailability(measure=Measure.RELEASED, available=False, total=None, note=na),
            s.MeasureAvailability(measure=Measure.EXPENDITURE, available=False, total=None, note=na),
        ],
        groups=group_out,
        largest_expenditure_lines=[s.BudgetLineOut.model_validate(x) for x in largest],
    )


def budget_lines(db: Session, fy_code: str, q: str | None, side: str | None, group: str | None, limit: int, offset: int) -> s.BudgetLinesOut:
    fy = get_year(db, fy_code)
    base = select(BudgetLine).where(BudgetLine.financial_year_id == fy.id, BudgetLine.is_demo.is_(False))
    if side:
        base = base.where(BudgetLine.side == side)
    if group:
        base = base.where(BudgetLine.group_code == group.upper())
    if q and q.strip():
        base = base.where(BudgetLine.head_name_mr.icontains(q.strip(), autoescape=True))
    sub = base.subquery()
    total = db.scalar(select(func.count()).select_from(sub))
    amount_sum = db.scalar(select(func.coalesce(func.sum(sub.c.amount), 0)))
    rows = db.scalars(base.order_by(BudgetLine.row_number).limit(limit).offset(offset)).all()
    return s.BudgetLinesOut(items=[s.BudgetLineOut.model_validate(x) for x in rows], total=total, sum=amount_sum)


# ---------- allocations ----------

def _totals(rows) -> s.MeasureTotals:
    t: dict[str, Decimal] = {}
    for measure, amount in rows:
        t[measure] = t.get(measure, Decimal(0)) + amount
    return s.MeasureTotals(**t)


def wards_overview(db: Session, fy_code: str, dataset: s.Dataset) -> s.WardsOverviewOut:
    fy = get_year(db, fy_code)
    demo = is_demo(dataset)
    rows = db.execute(select(FundAllocation.ward_number, FundAllocation.measure, func.sum(FundAllocation.amount))
                      .where(FundAllocation.financial_year_id == fy.id, FundAllocation.is_demo == demo)
                      .group_by(FundAllocation.ward_number, FundAllocation.measure)).all()
    by_ward: dict[int | None, list] = defaultdict(list)
    for w, m, amt in rows:
        by_ward[w].append((m, amt))
    proj = dict(db.execute(select(DevelopmentProject.ward_number, func.count())
                           .where(DevelopmentProject.financial_year_id == fy.id, DevelopmentProject.is_demo == demo)
                           .group_by(DevelopmentProject.ward_number)).all())
    src_ids = db.scalars(select(FundAllocation.source_id).where(FundAllocation.financial_year_id == fy.id, FundAllocation.is_demo == demo).distinct()).all()
    cat_rows = db.execute(select(FundAllocation.category, FundAllocation.measure, func.sum(FundAllocation.amount))
                          .where(FundAllocation.financial_year_id == fy.id, FundAllocation.is_demo == demo)
                          .group_by(FundAllocation.category, FundAllocation.measure)).all()
    by_cat: dict[str, list] = defaultdict(list)
    for c, m, amt in cat_rows:
        by_cat[c].append((m, amt))
    wards = db.scalars(select(Ward).order_by(Ward.number)).all()
    return s.WardsOverviewOut(
        dataset=dataset, financial_year=fy.code,
        wards=[s.WardTotalsOut(ward=w.number, name_en=w.name_en, name_mr=w.name_mr, totals=_totals(by_ward.get(w.number, [])),
                               projects=proj.get(w.number, 0)) for w in wards],
        city_totals=_totals([r for rs in by_ward.values() for r in rs]),
        city_categories=[s.CategoryTotalsOut(category=c, totals=_totals(v)) for c, v in sorted(by_cat.items())],
        sources=_sources(db, src_ids),
    )


def ward_detail(db: Session, ward: int, fy_code: str, dataset: s.Dataset) -> s.WardDetailOut:
    w = db.get(Ward, ward)
    if w is None:
        raise api_error(404, "ward_not_found", "Prabhag not found.")
    fy = get_year(db, fy_code)
    demo = is_demo(dataset)
    allocs = db.scalars(select(FundAllocation).where(FundAllocation.ward_number == ward, FundAllocation.is_demo == demo)).all()
    this_year = [a for a in allocs if a.financial_year_id == fy.id]
    cats: dict[str, list] = defaultdict(list)
    for a in this_year:
        cats[a.category].append((a.measure, a.amount))
    years: dict[int, list] = defaultdict(list)
    for a in allocs:
        years[a.financial_year_id].append((a.measure, a.amount))
    fys = {x.id: x for x in db.scalars(select(FinancialYear).where(FinancialYear.id.in_(list(years) or [-1])))}
    verified = [a.last_verified_on for a in this_year if a.last_verified_on]
    return s.WardDetailOut(
        dataset=dataset, ward=w.number, name_en=w.name_en, name_mr=w.name_mr, financial_year=fy.code,
        totals=_totals([r for rs in cats.values() for r in rs]),
        categories=[s.CategoryTotalsOut(category=c, totals=_totals(v)) for c, v in sorted(cats.items())],
        # Each year is totalled on its own; years are listed side by side, never added together.
        years=[s.YearTotalsOut(financial_year=fys[i].code, totals=_totals(v)) for i, v in sorted(years.items(), key=lambda kv: fys[kv[0]].start_date)],
        sources=_sources(db, {a.source_id for a in this_year}),
        last_verified_on=min(verified) if verified else None,
    )


# ---------- projects ----------

def _project_totals(p: DevelopmentProject) -> s.MeasureTotals:
    return _totals([(t.kind, t.amount) for t in p.transactions])


def to_project_summary(p: DevelopmentProject) -> s.ProjectSummaryOut:
    return s.ProjectSummaryOut(
        code=p.code, name_en=p.name_en, name_mr=p.name_mr, category=p.category, ward=p.ward_number, location=p.location,
        financial_year=p.financial_year.code, status=p.status, totals=_project_totals(p), progress_percent=p.progress_percent,
        is_demo=p.is_demo, verification_status=p.verification_status,
    )


def list_projects(db: Session, dataset: s.Dataset, q: str | None, ward: int | None, category: str | None, status: str | None,
                  fy_code: str | None, limit: int, offset: int) -> s.ProjectListOut:
    base: Select = select(DevelopmentProject).where(DevelopmentProject.is_demo == is_demo(dataset))
    if ward is not None:
        base = base.where(DevelopmentProject.ward_number == ward)
    if category:
        base = base.where(DevelopmentProject.category == category)
    if fy_code:
        base = base.where(DevelopmentProject.financial_year_id == get_year(db, fy_code).id)
    if q and q.strip():
        term = q.strip()
        cols = (DevelopmentProject.name_en, DevelopmentProject.name_mr, DevelopmentProject.code, DevelopmentProject.location,
                DevelopmentProject.description_en)
        base = base.where(or_(*(c.icontains(term, autoescape=True) for c in cols)))
    sub = base.subquery()  # counts per status for the current search/filters (before the status filter)
    status_counts = dict(db.execute(select(sub.c.status, func.count()).group_by(sub.c.status)).all())
    if status:
        base = base.where(DevelopmentProject.status == status)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.scalars(base.options(selectinload(DevelopmentProject.transactions), selectinload(DevelopmentProject.financial_year))
                      .order_by(DevelopmentProject.ward_number.nulls_last(), DevelopmentProject.code).limit(limit).offset(offset)).all()
    return s.ProjectListOut(dataset=dataset, items=[to_project_summary(p) for p in rows], total=total, status_counts=status_counts)


def get_project(db: Session, code: str) -> DevelopmentProject:
    p = db.scalar(select(DevelopmentProject).where(DevelopmentProject.code == code.upper()).options(
        selectinload(DevelopmentProject.transactions), selectinload(DevelopmentProject.documents),
        selectinload(DevelopmentProject.history), selectinload(DevelopmentProject.financial_year), selectinload(DevelopmentProject.ward)))
    if p is None:
        raise api_error(404, "not_found", "Project not found.")
    return p


def remaining_amounts(p: DevelopmentProject) -> s.RemainingOut:
    """A difference is shown only when it is meaningful:
    - both amounts exist for this project, from the same dataset (guaranteed by the schema),
    - every record involved has the same verification state (no verified-minus-unverified),
    - the result is not negative (a negative would mean incomplete or inconsistent records).
    """
    by_kind: dict[str, list[ProjectTransaction]] = defaultdict(list)
    for t in p.transactions:
        by_kind[t.kind].append(t)

    def diff(a: str, b: str) -> Decimal | None:
        xa, xb = by_kind.get(a), by_kind.get(b)
        if not xa or not xb:
            return None
        if len({t.verification_status for t in xa + xb}) != 1:
            return None
        d = sum((t.amount for t in xa), Decimal(0)) - sum((t.amount for t in xb), Decimal(0))
        return d if d >= 0 else None

    approved = diff(Measure.APPROVED, Measure.EXPENDITURE)
    released = diff(Measure.RELEASED, Measure.EXPENDITURE)
    reason = None
    if approved is None and released is None:
        reason = "not_computable"
    return s.RemainingOut(approved_not_spent=approved, released_not_spent=released, reason=reason)


def document_out(d: ProjectDocument, project_code: str) -> s.DocumentOut:
    return s.DocumentOut(
        id=d.id, kind=d.kind, title_en=d.title_en, title_mr=d.title_mr, url=d.url,
        file_url=f"{API_PREFIX}/funds/projects/{project_code}/documents/{d.id}" if d.stored_name else None,
        content_type=d.content_type, size_bytes=d.size_bytes, credit=d.credit, record_date=d.record_date,
        is_demo=d.is_demo, verification_status=d.verification_status, source_id=d.source_id,
    )


def project_detail(db: Session, code: str) -> s.ProjectDetailOut:
    p = get_project(db, code)
    summary = to_project_summary(p)
    src_ids = {p.source_id} | {t.source_id for t in p.transactions} | {d.source_id for d in p.documents} | {h.source_id for h in p.history if h.source_id}
    return s.ProjectDetailOut(
        **summary.model_dump(), description_en=p.description_en, description_mr=p.description_mr,
        ward_name_en=p.ward.name_en if p.ward else None, ward_name_mr=p.ward.name_mr if p.ward else None,
        start_date=p.start_date, completion_date=p.completion_date, progress_reported_on=p.progress_reported_on,
        last_verified_on=p.last_verified_on, record_date=p.record_date, remaining=remaining_amounts(p),
        transactions=[s.TransactionOut(id=t.id, kind=t.kind, amount=t.amount, transaction_date=t.transaction_date, reference_no=t.reference_no,
                                       description=t.description, document_id=t.document_id, is_demo=t.is_demo,
                                       verification_status=t.verification_status, last_verified_on=t.last_verified_on, source_id=t.source_id)
                      for t in p.transactions],
        documents=[document_out(d, p.code) for d in p.documents],
        history=[s.StatusHistoryOut(from_status=h.from_status, to_status=h.to_status, reported_on=h.reported_on, changed_at=h.changed_at,
                                    remarks=h.remarks, evidence_document_id=h.evidence_document_id) for h in p.history],
        sources=_sources(db, src_ids),
    )


def project_document(db: Session, code: str, doc_id) -> ProjectDocument:
    p = get_project(db, code)
    for d in p.documents:
        if d.id == doc_id and d.stored_name:
            return d
    raise api_error(404, "not_found", "Document not found.")


# ---------- administration ----------

def audit(db: Session, user: User, entity: str, entity_id, action: str, changes: dict | None = None) -> None:
    db.add(FundsAuditLog(entity=entity, entity_id=str(entity_id), action=action, changes=changes, changed_by_id=user.id))


def _jsonable(d: dict) -> dict:
    return {k: (str(v) if isinstance(v, (Decimal, date)) else v) for k, v in d.items()}


def _source_for(db: Session, source_id: int) -> DataSource:
    src = db.get(DataSource, source_id)
    if src is None:
        raise api_error(422, "source_unknown", "Unknown data source.")
    return src


def _commit(db: Session, conflict_message: str):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise api_error(409, "conflict", conflict_message, detail=str(exc.orig).split("\n")[0]) from exc


def _flush(db: Session, conflict_message: str):
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise api_error(409, "conflict", conflict_message, detail=str(exc.orig).split("\n")[0]) from exc


def admin_create_year(db: Session, user: User, body: s.YearCreate) -> FinancialYear:
    try:
        fy_dates(body.code)
    except ValueError as exc:
        raise api_error(422, "year_invalid", "A financial year looks like 2025-26 (consecutive years).") from exc
    if db.scalar(select(FinancialYear).where(FinancialYear.code == body.code)):
        raise api_error(409, "conflict", "This financial year already exists.")
    fy = ensure_financial_year(db, body.code)
    audit(db, user, "financial_year", fy.id, "create", {"code": body.code})
    _commit(db, "This financial year already exists.")
    return fy


def admin_create_source(db: Session, user: User, body: s.SourceCreate) -> DataSource:
    src = DataSource(**body.model_dump())
    db.add(src)
    _flush(db, "A source with this code already exists.")
    audit(db, user, "data_source", src.id, "create", _jsonable(body.model_dump()))
    _commit(db, "A source with this code already exists.")
    return src


def admin_create_allocation(db: Session, user: User, body: s.AllocationCreate) -> FundAllocation:
    src = _source_for(db, body.source_id)
    fy = get_year(db, body.financial_year)
    if body.ward is not None and db.get(Ward, body.ward) is None:
        raise api_error(422, "ward_unknown", "This prabhag does not exist.")
    a = FundAllocation(financial_year_id=fy.id, ward_number=body.ward, category=body.category, measure=body.measure,
                       amount=body.amount, notes=body.notes, record_date=body.record_date, source_id=src.id, is_demo=src.is_demo,
                       verification_status=Verification.UNVERIFIED)
    msg = "An allocation for this year, prabhag, category, measure and source already exists."
    db.add(a)
    _flush(db, msg)
    audit(db, user, "allocation", a.id, "create", _jsonable(body.model_dump()))
    _commit(db, msg)
    return a


def admin_update_allocation(db: Session, user: User, alloc_id: int, body: s.AllocationUpdate) -> FundAllocation:
    a = db.get(FundAllocation, alloc_id)
    if a is None:
        raise api_error(404, "not_found", "Allocation not found.")
    changes = body.model_dump(exclude_unset=True)
    before = {k: getattr(a, k) for k in changes}
    for k, v in changes.items():
        setattr(a, k, v)
    if changes and a.verification_status == Verification.VERIFIED:
        a.verification_status = Verification.UNVERIFIED  # an edited figure must be re-verified
    audit(db, user, "allocation", a.id, "update", {"before": _jsonable(before), "after": _jsonable(changes)})
    _commit(db, "Update conflicts with an existing record.")
    return a


def admin_create_project(db: Session, user: User, body: s.ProjectCreate) -> DevelopmentProject:
    src = _source_for(db, body.source_id)
    fy = get_year(db, body.financial_year)
    if body.ward is not None and db.get(Ward, body.ward) is None:
        raise api_error(422, "ward_unknown", "This prabhag does not exist.")
    if body.start_date and body.start_date > date.today():
        raise api_error(422, "date_invalid", "A start date cannot be in the future.")
    data = body.model_dump(exclude={"source_id", "financial_year", "ward"})
    p = DevelopmentProject(**data, ward_number=body.ward, financial_year_id=fy.id, source_id=src.id, is_demo=src.is_demo,
                           status=ProjectStatus.PROPOSED, verification_status=Verification.UNVERIFIED)
    db.add(p)
    _flush(db, "A project with this code already exists.")
    db.add(ProjectStatusHistory(project_id=p.id, from_status=None, to_status=ProjectStatus.PROPOSED, changed_by_id=user.id,
                                source_id=src.id, reported_on=body.record_date))
    audit(db, user, "project", p.code, "create", _jsonable(body.model_dump()))
    _commit(db, "A project with this code already exists.")
    return p


def admin_update_project(db: Session, user: User, code: str, body: s.ProjectUpdate) -> DevelopmentProject:
    p = get_project(db, code)
    changes = body.model_dump(exclude_unset=True)
    if changes.get("start_date") and changes["start_date"] > date.today():
        raise api_error(422, "date_invalid", "A start date cannot be in the future.")
    before = {k: getattr(p, k) for k in changes}
    for k, v in changes.items():
        setattr(p, k, v)
    if changes and p.verification_status == Verification.VERIFIED:
        p.verification_status = Verification.UNVERIFIED
    audit(db, user, "project", p.code, "update", {"before": _jsonable(before), "after": _jsonable(changes)})
    _commit(db, "Update conflicts with the project's rules (e.g. dates).")
    return p


def admin_add_transaction(db: Session, user: User, code: str, body: s.TransactionCreate) -> ProjectTransaction:
    p = get_project(db, code)
    src = _source_for(db, body.source_id)
    if src.is_demo != p.is_demo:
        raise api_error(422, "dataset_mismatch", "Demo and official records cannot be mixed.")
    if body.document_id and not any(d.id == body.document_id for d in p.documents):
        raise api_error(422, "document_unknown", "The document does not belong to this project.")
    t = ProjectTransaction(project_id=p.id, **body.model_dump(exclude={"source_id"}), source_id=src.id, is_demo=src.is_demo,
                           recorded_by_id=user.id, verification_status=Verification.UNVERIFIED)
    db.add(t)
    db.flush()
    audit(db, user, "transaction", t.id, "create", _jsonable({**body.model_dump(), "project": p.code}))
    _commit(db, "The transaction could not be saved.")
    return t


async def admin_add_document(db: Session, user: User, settings, code: str, kind: DocumentKind, title_en: str, title_mr: str | None,
                             source_id: int, url: str | None, credit: str | None, record_date: date | None, upload) -> ProjectDocument:
    from app.modules.funds import documents

    p = get_project(db, code)
    src = _source_for(db, source_id)
    if src.is_demo != p.is_demo:
        raise api_error(422, "dataset_mismatch", "Demo and official records cannot be mixed.")
    if record_date and record_date > date.today():
        raise api_error(422, "date_invalid", "The document date cannot be in the future.")
    if url is not None and not url.startswith("https://"):
        raise api_error(422, "url_invalid", "Document links must use https://")
    stored = None
    if upload is not None and (upload.filename or (upload.size or 0) > 0):
        raw = await upload.read(settings.max_document_bytes + 1)
        stored = documents.store_document(settings.funds_documents_path, raw, upload.filename, settings.max_document_bytes, settings.max_image_pixels)
    if stored is None and url is None:
        raise api_error(422, "document_missing", "Provide an official URL or upload a file.")
    d = ProjectDocument(project_id=p.id, kind=kind, title_en=title_en, title_mr=title_mr, url=url, credit=credit, record_date=record_date,
                        source_id=src.id, is_demo=src.is_demo, uploaded_by_id=user.id, verification_status=Verification.UNVERIFIED)
    if stored:
        d.stored_name, d.content_type, d.size_bytes, d.sha256, d.original_name = (
            stored.stored_name, stored.content_type, stored.size_bytes, stored.sha256, stored.original_name)
    db.add(d)
    db.flush()
    audit(db, user, "document", d.id, "create", {"project": p.code, "kind": kind, "title_en": title_en, "url": url,
                                                 "sha256": d.sha256})
    try:
        db.commit()
    except Exception:
        db.rollback()
        if stored:
            (settings.funds_documents_path / stored.stored_name).unlink(missing_ok=True)
        raise
    return d


def admin_change_status(db: Session, user: User, code: str, body: s.ProjectStatusChange) -> DevelopmentProject:
    p = db.scalar(select(DevelopmentProject).where(DevelopmentProject.code == code.upper()).with_for_update())
    if p is None:
        raise api_error(404, "not_found", "Project not found.")
    current = ProjectStatus(p.status)
    if body.to_status not in PROJECT_TRANSITIONS[current]:
        raise api_error(409, "invalid_transition", f"Cannot change status from {current.value} to {body.to_status.value}.",
                        allowed=sorted(x.value for x in PROJECT_TRANSITIONS[current]))
    evidence = None
    if body.to_status == ProjectStatus.COMPLETED:
        # Never claim completion without supporting evidence attached to this project.
        if body.evidence_document_id is None:
            raise api_error(422, "evidence_required", "Completion needs a supporting document (completion evidence).")
        evidence = db.get(ProjectDocument, body.evidence_document_id)
        if evidence is None or evidence.project_id != p.id or evidence.kind not in (DocumentKind.COMPLETION_EVIDENCE, DocumentKind.OFFICIAL_DOCUMENT):
            raise api_error(422, "evidence_invalid", "The evidence must be a completion or official document of this project.")
        if body.completion_date is None:
            raise api_error(422, "completion_date_required", "Give the completion date stated in the evidence.")
        if body.completion_date > date.today() or (p.start_date and body.completion_date < p.start_date):
            raise api_error(422, "date_invalid", "The completion date is not valid.")
        p.completion_date = body.completion_date
        p.progress_percent, p.progress_reported_on = 100, body.reported_on or body.completion_date
    elif body.completion_date is not None:
        raise api_error(422, "date_invalid", "A completion date is only recorded when completing a project.")
    if body.reported_on and body.reported_on > date.today():
        raise api_error(422, "date_invalid", "The reported date cannot be in the future.")
    p.status = body.to_status
    db.add(ProjectStatusHistory(project_id=p.id, from_status=current, to_status=body.to_status, reported_on=body.reported_on,
                                changed_by_id=user.id, remarks=body.remarks, evidence_document_id=evidence.id if evidence else None))
    audit(db, user, "project", p.code, "status", _jsonable({"from": current.value, "to": body.to_status.value,
                                                             "evidence": str(evidence.id) if evidence else None}))
    _commit(db, "The status change conflicts with the project's rules.")
    return p


def admin_verify(db: Session, user: User, body: s.VerifyRequest):
    model = {"allocation": FundAllocation, "project": DevelopmentProject, "transaction": ProjectTransaction, "document": ProjectDocument}[body.entity]
    if body.entity == "project":
        obj = db.scalar(select(DevelopmentProject).where(DevelopmentProject.code == body.id.upper()))
    else:
        try:
            key = int(body.id) if body.entity in ("allocation", "transaction") else uuid.UUID(body.id)
        except ValueError as exc:
            raise api_error(404, "not_found", "Record not found.") from exc
        obj = db.get(model, key)
    if obj is None:
        raise api_error(404, "not_found", "Record not found.")
    if body.status == Verification.VERIFIED:
        if obj.is_demo:
            raise api_error(422, "demo_cannot_be_verified", "Demonstration records can never be marked verified.")
        src = db.get(DataSource, obj.source_id)
        if not (src.url or src.file_name):
            raise api_error(422, "source_reference_required", "Verification needs a source with a URL or document.")
        when = body.verified_on or date.today()
        if when > date.today():
            raise api_error(422, "date_invalid", "The verification date cannot be in the future.")
        obj.verification_status, obj.last_verified_on = Verification.VERIFIED, when
    else:
        obj.verification_status = Verification.UNVERIFIED
    audit(db, user, body.entity, body.id, "verify" if body.status == Verification.VERIFIED else "unverify",
          {"verified_on": str(obj.last_verified_on) if obj.last_verified_on else None})
    _commit(db, "Verification could not be saved.")
    return {"entity": body.entity, "id": body.id, "verification_status": obj.verification_status, "last_verified_on": obj.last_verified_on}


def audit_log(db: Session, limit: int) -> list[FundsAuditLog]:
    return db.scalars(select(FundsAuditLog).order_by(FundsAuditLog.id.desc()).limit(limit)).all()
