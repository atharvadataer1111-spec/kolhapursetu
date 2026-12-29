"""Individual citizen complaints (Phase 1).

Community issues with supporters and thresholds (Jan Awaaz, Phase 4) are a separate module with
their own tables; they must not be stored here.
"""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin
from app.modules.users.models import User
from app.modules.wards.models import Office, Representative, Ward


class ComplaintCategory(StrEnum):
    ROADS = "roads"
    WATER_SUPPLY = "water_supply"
    DRAINAGE = "drainage"
    GARBAGE_SANITATION = "garbage_sanitation"
    STREETLIGHTS = "streetlights"
    PUBLIC_HEALTH = "public_health"
    PUBLIC_FACILITIES = "public_facilities"
    TRAFFIC_INFRASTRUCTURE = "traffic_infrastructure"
    OTHER = "other"


class ComplaintStatus(StrEnum):
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    IN_PROGRESS = "in_progress"
    RESOLVED = "resolved"
    REJECTED = "rejected"


# Allowed status changes. Resolved and Rejected are final.
STATUS_TRANSITIONS: dict[ComplaintStatus, frozenset[ComplaintStatus]] = {
    ComplaintStatus.SUBMITTED: frozenset({ComplaintStatus.UNDER_REVIEW, ComplaintStatus.REJECTED}),
    ComplaintStatus.UNDER_REVIEW: frozenset({ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED, ComplaintStatus.REJECTED}),
    ComplaintStatus.IN_PROGRESS: frozenset({ComplaintStatus.RESOLVED, ComplaintStatus.REJECTED}),
    ComplaintStatus.RESOLVED: frozenset(),
    ComplaintStatus.REJECTED: frozenset(),
}

_CATEGORIES = tuple(c.value for c in ComplaintCategory)
_STATUSES = tuple(s.value for s in ComplaintStatus)


class Complaint(TimestampMixin, Base):
    __tablename__ = "complaints"
    __table_args__ = (
        CheckConstraint(f"category IN {_CATEGORIES}", name="category_valid"),
        CheckConstraint(f"status IN {_STATUSES}", name="status_valid"),
        Index("ix_complaints_citizen_created", "citizen_id", "created_at"),
        Index("ix_complaints_ward_status", "ward_number", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    reference: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    citizen_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    ward_number: Mapped[int] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"), nullable=False)
    location: Mapped[str] = mapped_column(String(200), nullable=False)
    # Intended recipient. Both NULL = general grievance cell. When addressed to an office, the
    # holder at the time is recorded too, so the complaint keeps its meaning after a change of office.
    recipient_representative_id: Mapped[int | None] = mapped_column(ForeignKey("representatives.id", ondelete="RESTRICT"), index=True)
    recipient_office_code: Mapped[str | None] = mapped_column(ForeignKey("offices.code", ondelete="RESTRICT"))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=ComplaintStatus.SUBMITTED, server_default="submitted", index=True)
    # Every complaint in this prototype is demonstration data: never delivered to KMC.
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    citizen: Mapped[User] = relationship()
    ward: Mapped[Ward] = relationship()
    recipient_representative: Mapped[Representative | None] = relationship()
    recipient_office: Mapped[Office | None] = relationship()
    attachments: Mapped[list["ComplaintAttachment"]] = relationship(
        back_populates="complaint", cascade="all, delete-orphan", order_by="ComplaintAttachment.created_at"
    )
    history: Mapped[list["ComplaintStatusHistory"]] = relationship(
        back_populates="complaint", cascade="all, delete-orphan", order_by="ComplaintStatusHistory.id"
    )


class ComplaintAttachment(Base):
    __tablename__ = "complaint_attachments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    complaint_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("complaints.id", ondelete="CASCADE"), nullable=False, index=True)
    # Random server-side file name; the citizen's file name is kept only for display.
    stored_name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    original_name: Mapped[str] = mapped_column(String(120), nullable=False)
    content_type: Mapped[str] = mapped_column(String(30), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    complaint: Mapped[Complaint] = relationship(back_populates="attachments")


class ComplaintStatusHistory(Base):
    __tablename__ = "complaint_status_history"
    __table_args__ = (
        CheckConstraint(f"to_status IN {_STATUSES}", name="to_status_valid"),
        CheckConstraint(f"from_status IS NULL OR from_status IN {_STATUSES}", name="from_status_valid"),
        Index("ix_complaint_status_history_complaint_changed", "complaint_id", "changed_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    complaint_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("complaints.id", ondelete="CASCADE"), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str] = mapped_column(String(20), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    remarks: Mapped[str | None] = mapped_column(Text)

    complaint: Mapped[Complaint] = relationship(back_populates="history")
    changed_by: Mapped[User | None] = relationship()
