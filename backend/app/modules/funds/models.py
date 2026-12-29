"""Municipal fund transparency (Phase 2).

Four financial measures are kept strictly apart and never added together:
  budgeted     — amount in a published budget estimate,
  approved     — administratively approved / sanctioned amount,
  released     — funds actually released,
  expenditure  — expenditure recorded in accounts.

Every financial record points to a DataSource. Demonstration records and official records can
never be mixed: each record carries `is_demo`, and a composite foreign key (source_id, is_demo)
forces it to use a source of the same kind (and likewise for a project's transactions/documents).
Demo records can never be marked verified.
"""

import uuid
from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, declared_attr, mapped_column, relationship

from app.database.base import Base, TimestampMixin
from app.modules.users.models import User
from app.modules.wards.models import Ward

MONEY = Numeric(18, 2)


class Measure(StrEnum):
    BUDGETED = "budgeted"
    APPROVED = "approved"
    RELEASED = "released"
    EXPENDITURE = "expenditure"


class ProjectCategory(StrEnum):
    ROADS = "roads"
    DRAINAGE = "drainage"
    WATER_SUPPLY = "water_supply"
    SANITATION = "sanitation"
    STREETLIGHTS = "streetlights"
    PUBLIC_INFRASTRUCTURE = "public_infrastructure"
    GARDENS_PUBLIC_SPACES = "gardens_public_spaces"
    OTHER = "other"


class ProjectStatus(StrEnum):
    PROPOSED = "proposed"
    APPROVED = "approved"
    TENDERED = "tendered"
    IN_PROGRESS = "in_progress"
    ON_HOLD = "on_hold"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


# Completed and cancelled are final. "completed" additionally needs an evidence document.
PROJECT_TRANSITIONS: dict[ProjectStatus, frozenset[ProjectStatus]] = {
    ProjectStatus.PROPOSED: frozenset({ProjectStatus.APPROVED, ProjectStatus.CANCELLED}),
    ProjectStatus.APPROVED: frozenset({ProjectStatus.TENDERED, ProjectStatus.IN_PROGRESS, ProjectStatus.ON_HOLD, ProjectStatus.CANCELLED}),
    ProjectStatus.TENDERED: frozenset({ProjectStatus.IN_PROGRESS, ProjectStatus.ON_HOLD, ProjectStatus.CANCELLED}),
    ProjectStatus.IN_PROGRESS: frozenset({ProjectStatus.ON_HOLD, ProjectStatus.COMPLETED, ProjectStatus.CANCELLED}),
    ProjectStatus.ON_HOLD: frozenset({ProjectStatus.IN_PROGRESS, ProjectStatus.CANCELLED}),
    ProjectStatus.COMPLETED: frozenset(),
    ProjectStatus.CANCELLED: frozenset(),
}


class Verification(StrEnum):
    VERIFIED = "verified"
    UNVERIFIED = "unverified"


class DocumentKind(StrEnum):
    OFFICIAL_DOCUMENT = "official_document"
    WORK_ORDER = "work_order"
    TENDER = "tender"
    COMPLETION_EVIDENCE = "completion_evidence"
    PHOTO = "photo"
    OTHER = "other"


class BudgetSide(StrEnum):
    RECEIPT = "receipt"
    EXPENDITURE = "expenditure"


def _in(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


class DataSource(TimestampMixin, Base):
    """Where figures come from: an official publication (URL / file + checksum) or the demo set."""

    __tablename__ = "data_sources"
    __table_args__ = (
        UniqueConstraint("id", "is_demo", name="uq_data_sources_id_is_demo"),
        CheckConstraint("is_demo OR url IS NOT NULL OR file_name IS NOT NULL", name="official_has_reference"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    title_en: Mapped[str] = mapped_column(String(300), nullable=False)
    title_mr: Mapped[str | None] = mapped_column(String(300))
    publisher: Mapped[str] = mapped_column(String(200), nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False)
    url: Mapped[str | None] = mapped_column(String(500))
    file_name: Mapped[str | None] = mapped_column(String(200))
    file_sha256: Mapped[str | None] = mapped_column(String(64))
    published_on: Mapped[date | None] = mapped_column(Date)
    retrieved_on: Mapped[date | None] = mapped_column(Date)
    last_verified_on: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)


class FinancialYear(Base):
    """Indian financial year: 1 April – 31 March, code "2025-26"."""

    __tablename__ = "financial_years"
    __table_args__ = (
        CheckConstraint(r"code ~ '^[0-9]{4}-[0-9]{2}$'", name="code_format"),
        CheckConstraint("EXTRACT(MONTH FROM start_date) = 4 AND EXTRACT(DAY FROM start_date) = 1", name="starts_1_april"),
        CheckConstraint("end_date = (start_date + INTERVAL '1 year' - INTERVAL '1 day')::date", name="one_year"),
        CheckConstraint("code = to_char(start_date, 'YYYY') || '-' || to_char(end_date, 'YY')", name="code_matches_dates"),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    code: Mapped[str] = mapped_column(String(7), unique=True, nullable=False)
    start_date: Mapped[date] = mapped_column(Date, unique=True, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class SourcedRecord:
    """Columns every financial record carries: source, demo flag, verification, dates."""

    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False)
    source_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    verification_status: Mapped[str] = mapped_column(String(12), nullable=False, default=Verification.UNVERIFIED, server_default="unverified")
    last_verified_on: Mapped[date | None] = mapped_column(Date)
    # Date printed on / recorded in the source document, when known.
    record_date: Mapped[date | None] = mapped_column(Date)

    @declared_attr
    def source(cls) -> Mapped[DataSource]:
        return relationship(DataSource, primaryjoin=lambda: cls.source_id == DataSource.id, foreign_keys=lambda: [cls.source_id], viewonly=True)

    @classmethod
    def sourced_constraints(cls, table: str):
        return (
            ForeignKeyConstraint(["source_id", "is_demo"], ["data_sources.id", "data_sources.is_demo"],
                                 name=f"fk_{table}_source_same_dataset", ondelete="RESTRICT"),
            CheckConstraint(f"verification_status IN {_in(Verification)}", name="verification_valid"),
            CheckConstraint("NOT (is_demo AND verification_status = 'verified')", name="demo_never_verified"),
            CheckConstraint("verification_status <> 'verified' OR last_verified_on IS NOT NULL", name="verified_has_date"),
            CheckConstraint("record_date IS NULL OR record_date >= DATE '2000-01-01'", name="record_date_sane"),
        )


class BudgetLine(SourcedRecord, Base):
    """One line of a published annual budget estimate (as printed: code, head name, amount)."""

    __tablename__ = "budget_lines"
    __table_args__ = (
        *SourcedRecord.sourced_constraints("budget_lines"),
        UniqueConstraint("source_id", "row_number", name="uq_budget_lines_source_row"),
        CheckConstraint(f"side IN {_in(BudgetSide)}", name="side_valid"),
        CheckConstraint("amount >= 0", name="amount_non_negative"),
        Index("ix_budget_lines_year_side", "financial_year_id", "side"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    financial_year_id: Mapped[int] = mapped_column(ForeignKey("financial_years.id", ondelete="RESTRICT"), nullable=False)
    row_number: Mapped[int] = mapped_column(Integer, nullable=False)  # row in the source sheet, for traceability
    group_code: Mapped[str] = mapped_column(String(8), nullable=False)
    account_code: Mapped[int] = mapped_column(Integer, nullable=False)
    head_name_mr: Mapped[str] = mapped_column(Text, nullable=False)
    side: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[float] = mapped_column(MONEY, nullable=False)

    financial_year: Mapped[FinancialYear] = relationship()


class FundAllocation(SourcedRecord, TimestampMixin, Base):
    """One measure (budgeted/approved/released/expenditure) for a prabhag (or city-wide) and category."""

    __tablename__ = "fund_allocations"
    __table_args__ = (
        *SourcedRecord.sourced_constraints("fund_allocations"),
        UniqueConstraint("financial_year_id", "ward_number", "category", "measure", "source_id",
                         name="uq_fund_allocations_key", postgresql_nulls_not_distinct=True),
        CheckConstraint(f"measure IN {_in(Measure)}", name="measure_valid"),
        CheckConstraint(f"category IN {_in(ProjectCategory)}", name="category_valid"),
        CheckConstraint("amount >= 0", name="amount_non_negative"),
        Index("ix_fund_allocations_year_ward", "financial_year_id", "ward_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    financial_year_id: Mapped[int] = mapped_column(ForeignKey("financial_years.id", ondelete="RESTRICT"), nullable=False)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"))  # NULL = city-wide
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    measure: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[float] = mapped_column(MONEY, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)

    financial_year: Mapped[FinancialYear] = relationship()
    ward: Mapped[Ward | None] = relationship()


class DevelopmentProject(SourcedRecord, TimestampMixin, Base):
    __tablename__ = "development_projects"
    __table_args__ = (
        *SourcedRecord.sourced_constraints("development_projects"),
        UniqueConstraint("id", "is_demo", name="uq_development_projects_id_is_demo"),
        CheckConstraint(f"category IN {_in(ProjectCategory)}", name="category_valid"),
        CheckConstraint(f"status IN {_in(ProjectStatus)}", name="status_valid"),
        CheckConstraint("completion_date IS NULL OR start_date IS NULL OR completion_date >= start_date", name="dates_ordered"),
        CheckConstraint("completion_date IS NULL OR status = 'completed'", name="completion_date_only_when_completed"),
        CheckConstraint("progress_percent IS NULL OR (progress_percent BETWEEN 0 AND 100)", name="progress_range"),
        CheckConstraint("progress_percent IS NULL OR progress_reported_on IS NOT NULL", name="progress_has_date"),
        CheckConstraint(r"code ~ '^[A-Z0-9][A-Z0-9-]{2,31}$'", name="code_format"),
        Index("ix_development_projects_ward_year", "ward_number", "financial_year_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(200), nullable=False)
    name_mr: Mapped[str] = mapped_column(String(200), nullable=False)
    description_en: Mapped[str] = mapped_column(Text, nullable=False)
    description_mr: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"))  # NULL = city-wide
    location: Mapped[str] = mapped_column(String(300), nullable=False)
    financial_year_id: Mapped[int] = mapped_column(ForeignKey("financial_years.id", ondelete="RESTRICT"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    start_date: Mapped[date | None] = mapped_column(Date)  # only when verified in a source
    completion_date: Mapped[date | None] = mapped_column(Date)  # only with completion evidence
    progress_percent: Mapped[int | None] = mapped_column(SmallInteger)
    progress_reported_on: Mapped[date | None] = mapped_column(Date)

    financial_year: Mapped[FinancialYear] = relationship()
    ward: Mapped[Ward | None] = relationship()
    transactions: Mapped[list["ProjectTransaction"]] = relationship(
        back_populates="project", order_by="ProjectTransaction.transaction_date, ProjectTransaction.id",
        primaryjoin="ProjectTransaction.project_id == DevelopmentProject.id", foreign_keys="ProjectTransaction.project_id")
    documents: Mapped[list["ProjectDocument"]] = relationship(
        back_populates="project", order_by="ProjectDocument.created_at",
        primaryjoin="ProjectDocument.project_id == DevelopmentProject.id", foreign_keys="ProjectDocument.project_id")
    history: Mapped[list["ProjectStatusHistory"]] = relationship(back_populates="project", order_by="ProjectStatusHistory.id")


class ProjectDocument(SourcedRecord, Base):
    """An official document / photo for a project: an external official URL or a stored file."""

    __tablename__ = "project_documents"
    __table_args__ = (
        *SourcedRecord.sourced_constraints("project_documents"),
        ForeignKeyConstraint(["project_id", "is_demo"], ["development_projects.id", "development_projects.is_demo"],
                             name="fk_project_documents_project_same_dataset", ondelete="CASCADE"),
        CheckConstraint(f"kind IN {_in(DocumentKind)}", name="kind_valid"),
        CheckConstraint("url IS NOT NULL OR stored_name IS NOT NULL", name="has_content"),
        CheckConstraint("stored_name IS NULL OR (content_type IS NOT NULL AND size_bytes > 0 AND sha256 IS NOT NULL)", name="stored_file_complete"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    title_en: Mapped[str] = mapped_column(String(300), nullable=False)
    title_mr: Mapped[str | None] = mapped_column(String(300))
    url: Mapped[str | None] = mapped_column(String(500))
    stored_name: Mapped[str | None] = mapped_column(String(64), unique=True)
    original_name: Mapped[str | None] = mapped_column(String(120))
    content_type: Mapped[str | None] = mapped_column(String(40))
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    sha256: Mapped[str | None] = mapped_column(String(64))
    credit: Mapped[str | None] = mapped_column(String(300))  # photo credit / licence
    uploaded_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    project: Mapped[DevelopmentProject] = relationship(back_populates="documents", foreign_keys=[project_id],
                                                       primaryjoin="ProjectDocument.project_id == DevelopmentProject.id")


class ProjectTransaction(SourcedRecord, Base):
    """A single budgeted / approved / released / expenditure amount recorded for a project."""

    __tablename__ = "project_transactions"
    __table_args__ = (
        *SourcedRecord.sourced_constraints("project_transactions"),
        ForeignKeyConstraint(["project_id", "is_demo"], ["development_projects.id", "development_projects.is_demo"],
                             name="fk_project_transactions_project_same_dataset", ondelete="CASCADE"),
        CheckConstraint(f"kind IN {_in(Measure)}", name="kind_valid"),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("transaction_date >= DATE '2000-01-01'", name="date_sane"),
        Index("ix_project_transactions_project_kind", "project_id", "kind"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[float] = mapped_column(MONEY, nullable=False)
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False)
    reference_no: Mapped[str | None] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    document_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project_documents.id", ondelete="SET NULL"))
    recorded_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    project: Mapped[DevelopmentProject] = relationship(back_populates="transactions", foreign_keys=[project_id],
                                                       primaryjoin="ProjectTransaction.project_id == DevelopmentProject.id")


class ProjectStatusHistory(Base):
    __tablename__ = "project_status_history"
    __table_args__ = (
        CheckConstraint(f"to_status IN {_in(ProjectStatus)}", name="to_status_valid"),
        CheckConstraint(f"from_status IS NULL OR from_status IN {_in(ProjectStatus)}", name="from_status_valid"),
        CheckConstraint("to_status <> 'completed' OR evidence_document_id IS NOT NULL", name="completed_needs_evidence"),
        Index("ix_project_status_history_project", "project_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("development_projects.id", ondelete="CASCADE"), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str] = mapped_column(String(20), nullable=False)
    reported_on: Mapped[date | None] = mapped_column(Date)  # date the source reports this status
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    remarks: Mapped[str | None] = mapped_column(Text)
    evidence_document_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project_documents.id", ondelete="RESTRICT"))
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="RESTRICT"))

    project: Mapped[DevelopmentProject] = relationship(back_populates="history")
    changed_by: Mapped[User | None] = relationship()


class FundsAuditLog(Base):
    """Append-only record of every administrative change to fund data (who, when, before/after)."""

    __tablename__ = "funds_audit_log"
    __table_args__ = (
        CheckConstraint("action IN ('create', 'update', 'verify', 'unverify', 'status', 'import')", name="action_valid"),
        Index("ix_funds_audit_log_entity", "entity", "entity_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    entity: Mapped[str] = mapped_column(String(40), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(12), nullable=False)
    changes: Mapped[dict | None] = mapped_column(JSONB)
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
