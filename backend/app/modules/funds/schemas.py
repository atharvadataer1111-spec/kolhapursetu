"""Fund transparency API shapes. Amounts are Decimal and travel as strings ("1234500.00"), so
no precision is lost to floating point. Every record exposes its source and demo/verification state."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.funds.models import DocumentKind, Measure, ProjectCategory, ProjectStatus, Verification

Dataset = Literal["official", "demo"]
Amount = Annotated[Decimal, Field(ge=0, max_digits=18, decimal_places=2)]
PositiveAmount = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=2)]
FYCode = Annotated[str, Field(pattern=r"^[0-9]{4}-[0-9]{2}$")]


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    title_en: str
    title_mr: str | None
    publisher: str
    is_demo: bool
    url: str | None
    file_name: str | None
    file_sha256: str | None
    published_on: date | None
    retrieved_on: date | None
    last_verified_on: date | None
    notes: str | None


class RecordMeta(BaseModel):
    """Provenance attached to every financial figure."""

    is_demo: bool
    verification_status: Verification
    last_verified_on: date | None
    record_date: date | None
    source_id: int


class YearOut(BaseModel):
    code: str
    start_date: date
    end_date: date
    official_budget_lines: int
    official_allocations: int
    demo_allocations: int
    official_projects: int
    demo_projects: int


# ---------- official budget ----------

class BudgetGroupOut(BaseModel):
    group_code: str
    side: Literal["receipt", "expenditure"]
    lines: int
    total: Decimal
    first_heads: list[str]


class BudgetLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    row_number: int
    group_code: str
    account_code: int
    head_name_mr: str
    side: Literal["receipt", "expenditure"]
    amount: Decimal
    verification_status: Verification
    last_verified_on: date | None


class MeasureAvailability(BaseModel):
    measure: Measure
    available: bool
    total: Decimal | None
    note: str


class BudgetSummaryOut(BaseModel):
    financial_year: str
    source: SourceOut
    line_count: int
    receipts_total: Decimal
    opening_balance_total: Decimal
    expenditure_total: Decimal
    measures: list[MeasureAvailability]
    groups: list[BudgetGroupOut]
    largest_expenditure_lines: list[BudgetLineOut]


class BudgetLinesOut(BaseModel):
    items: list[BudgetLineOut]
    total: int
    sum: Decimal


# ---------- allocations by prabhag ----------

class MeasureTotals(BaseModel):
    """None means "no record" — never shown as zero."""

    budgeted: Decimal | None = None
    approved: Decimal | None = None
    released: Decimal | None = None
    expenditure: Decimal | None = None


class WardTotalsOut(BaseModel):
    ward: int
    name_en: str
    name_mr: str
    totals: MeasureTotals
    projects: int


class WardsOverviewOut(BaseModel):
    dataset: Dataset
    financial_year: str
    wards: list[WardTotalsOut]
    city_totals: MeasureTotals
    city_categories: list["CategoryTotalsOut"]
    sources: list[SourceOut]


class CategoryTotalsOut(BaseModel):
    category: ProjectCategory
    totals: MeasureTotals


class YearTotalsOut(BaseModel):
    financial_year: str
    totals: MeasureTotals


class WardDetailOut(BaseModel):
    dataset: Dataset
    ward: int
    name_en: str
    name_mr: str
    financial_year: str
    totals: MeasureTotals
    categories: list[CategoryTotalsOut]
    years: list[YearTotalsOut]
    sources: list[SourceOut]
    last_verified_on: date | None


# ---------- projects ----------

class ProjectSummaryOut(BaseModel):
    code: str
    name_en: str
    name_mr: str
    category: ProjectCategory
    ward: int | None
    location: str
    financial_year: str
    status: ProjectStatus
    totals: MeasureTotals
    progress_percent: int | None
    is_demo: bool
    verification_status: Verification


class ProjectListOut(BaseModel):
    dataset: Dataset
    items: list[ProjectSummaryOut]
    total: int
    status_counts: dict[str, int]


class TransactionOut(BaseModel):
    id: int
    kind: Measure
    amount: Decimal
    transaction_date: date
    reference_no: str | None
    description: str | None
    document_id: uuid.UUID | None
    is_demo: bool
    verification_status: Verification
    last_verified_on: date | None
    source_id: int


class DocumentOut(BaseModel):
    id: uuid.UUID
    kind: DocumentKind
    title_en: str
    title_mr: str | None
    url: str | None  # external official URL
    file_url: str | None  # stored file, served by this API
    content_type: str | None
    size_bytes: int | None
    credit: str | None
    record_date: date | None
    is_demo: bool
    verification_status: Verification
    source_id: int


class StatusHistoryOut(BaseModel):
    from_status: ProjectStatus | None
    to_status: ProjectStatus
    reported_on: date | None
    changed_at: datetime
    remarks: str | None
    evidence_document_id: uuid.UUID | None


class RemainingOut(BaseModel):
    """Only filled when the records support the subtraction (see service.remaining_amounts)."""

    approved_not_spent: Decimal | None
    released_not_spent: Decimal | None
    reason: str | None


class ProjectDetailOut(ProjectSummaryOut):
    description_en: str
    description_mr: str
    ward_name_en: str | None
    ward_name_mr: str | None
    start_date: date | None
    completion_date: date | None
    progress_reported_on: date | None
    last_verified_on: date | None
    record_date: date | None
    remaining: RemainingOut
    transactions: list[TransactionOut]
    documents: list[DocumentOut]
    history: list[StatusHistoryOut]
    sources: list[SourceOut]


# ---------- administration (admin role only, development only) ----------

class _Admin(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class YearCreate(_Admin):
    code: FYCode


class SourceCreate(_Admin):
    code: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{2,59}$")
    title_en: str = Field(min_length=3, max_length=300)
    title_mr: str | None = Field(default=None, max_length=300)
    publisher: str = Field(min_length=2, max_length=200)
    is_demo: bool
    url: str | None = Field(default=None, max_length=500, pattern=r"^https://")
    file_name: str | None = Field(default=None, max_length=200)
    published_on: date | None = None
    retrieved_on: date | None = None
    last_verified_on: date | None = None
    notes: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _check(self):
        today = date.today()
        for f in ("published_on", "retrieved_on", "last_verified_on"):
            v = getattr(self, f)
            if v is not None and v > today:
                raise ValueError(f"{f} cannot be in the future")
        if not self.is_demo and not (self.url or self.file_name):
            raise ValueError("An official source needs a URL or a file name")
        return self


class _SourcedInput(_Admin):
    source_id: int
    record_date: date | None = None

    @field_validator("record_date")
    @classmethod
    def _not_future(cls, v: date | None):
        if v is not None and v > date.today():
            raise ValueError("record_date cannot be in the future")
        return v


class AllocationCreate(_SourcedInput):
    financial_year: FYCode
    ward: int | None = Field(default=None, ge=1, le=99)
    category: ProjectCategory
    measure: Measure
    amount: Amount
    notes: str | None = Field(default=None, max_length=2000)


class AllocationUpdate(_Admin):
    amount: Amount | None = None
    notes: str | None = Field(default=None, max_length=2000)
    record_date: date | None = None


class ProjectCreate(_SourcedInput):
    code: str = Field(pattern=r"^[A-Z0-9][A-Z0-9-]{2,31}$")
    name_en: str = Field(min_length=3, max_length=200)
    name_mr: str = Field(min_length=2, max_length=200)
    description_en: str = Field(min_length=10, max_length=8000)
    description_mr: str = Field(min_length=5, max_length=8000)
    category: ProjectCategory
    ward: int | None = Field(default=None, ge=1, le=99)
    location: str = Field(min_length=3, max_length=300)
    financial_year: FYCode
    start_date: date | None = None


class ProjectUpdate(_Admin):
    name_en: str | None = Field(default=None, min_length=3, max_length=200)
    name_mr: str | None = Field(default=None, min_length=2, max_length=200)
    description_en: str | None = Field(default=None, min_length=10, max_length=8000)
    description_mr: str | None = Field(default=None, min_length=5, max_length=8000)
    location: str | None = Field(default=None, min_length=3, max_length=300)
    start_date: date | None = None
    progress_percent: int | None = Field(default=None, ge=0, le=100)
    progress_reported_on: date | None = None

    @model_validator(mode="after")
    def _check(self):
        if (self.progress_percent is None) != (self.progress_reported_on is None):
            raise ValueError("progress_percent and progress_reported_on go together")
        if self.progress_reported_on and self.progress_reported_on > date.today():
            raise ValueError("progress_reported_on cannot be in the future")
        return self


class TransactionCreate(_SourcedInput):
    kind: Measure
    amount: PositiveAmount
    transaction_date: date
    reference_no: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    document_id: uuid.UUID | None = None

    @field_validator("transaction_date")
    @classmethod
    def _date(cls, v: date):
        if v > date.today() or v < date(2000, 1, 1):
            raise ValueError("transaction_date must be between 2000-01-01 and today")
        return v


class ProjectStatusChange(_Admin):
    to_status: ProjectStatus
    reported_on: date | None = None
    remarks: str | None = Field(default=None, max_length=2000)
    evidence_document_id: uuid.UUID | None = None
    completion_date: date | None = None


class VerifyRequest(_Admin):
    entity: Literal["allocation", "project", "transaction", "document"]
    id: str = Field(min_length=1, max_length=64)
    status: Verification
    verified_on: date | None = None


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    entity: str
    entity_id: str
    action: str
    changes: dict | None
    changed_at: datetime
