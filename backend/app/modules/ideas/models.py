"""Idea Bank (Phase 3): constructive proposals by citizens, supported by other citizens.

Kept separate from complaints (Phase 1) and from the future Jan Awaaz community-issues module
(Phase 4): no shared tables or workflows. Ideas live only in Kolhapur Setu's own database;
nothing is sent to KMC.
"""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin
from app.modules.users.models import User
from app.modules.wards.models import Ward


class IdeaCategory(StrEnum):
    ROADS_INFRASTRUCTURE = "roads_infrastructure"
    PUBLIC_TRANSPORT = "public_transport"
    WATER_CONSERVATION = "water_conservation"
    WASTE_MANAGEMENT = "waste_management"
    ENVIRONMENT_CLEANLINESS = "environment_cleanliness"
    PARKS_PUBLIC_SPACES = "parks_public_spaces"
    EDUCATION = "education"
    PUBLIC_HEALTH = "public_health"
    HERITAGE_TOURISM = "heritage_tourism"
    DIGITAL_GOVERNANCE = "digital_governance"
    OTHER = "other"


class IdeaStatus(StrEnum):
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    SHORTLISTED = "shortlisted"
    FORWARDED = "forwarded"  # "Forwarded for consideration"
    ACCEPTED = "accepted"
    IN_PROGRESS = "in_progress"
    IMPLEMENTED = "implemented"
    NOT_ACCEPTED = "not_accepted"


# Statuses that describe a decision or action by KMC. They may only be recorded together with a
# reference to verifiable official information (never because a moderator thinks so).
OFFICIAL_DECISION_STATUSES = frozenset({IdeaStatus.ACCEPTED, IdeaStatus.IN_PROGRESS, IdeaStatus.IMPLEMENTED})

IDEA_TRANSITIONS: dict[IdeaStatus, frozenset[IdeaStatus]] = {
    IdeaStatus.SUBMITTED: frozenset({IdeaStatus.UNDER_REVIEW, IdeaStatus.NOT_ACCEPTED}),
    IdeaStatus.UNDER_REVIEW: frozenset({IdeaStatus.SHORTLISTED, IdeaStatus.NOT_ACCEPTED}),
    IdeaStatus.SHORTLISTED: frozenset({IdeaStatus.FORWARDED, IdeaStatus.NOT_ACCEPTED}),
    IdeaStatus.FORWARDED: frozenset({IdeaStatus.ACCEPTED, IdeaStatus.NOT_ACCEPTED}),
    IdeaStatus.ACCEPTED: frozenset({IdeaStatus.IN_PROGRESS, IdeaStatus.IMPLEMENTED}),
    IdeaStatus.IN_PROGRESS: frozenset({IdeaStatus.IMPLEMENTED}),
    IdeaStatus.IMPLEMENTED: frozenset(),
    IdeaStatus.NOT_ACCEPTED: frozenset(),
}

_CATEGORIES = tuple(c.value for c in IdeaCategory)
_STATUSES = tuple(s.value for s in IdeaStatus)
_OFFICIAL = tuple(sorted(s.value for s in OFFICIAL_DECISION_STATUSES))


class Idea(TimestampMixin, Base):
    __tablename__ = "ideas"
    __table_args__ = (
        CheckConstraint(f"category IN {_CATEGORIES}", name="category_valid"),
        CheckConstraint(f"status IN {_STATUSES}", name="status_valid"),
        CheckConstraint("support_count >= 0", name="support_count_non_negative"),
        CheckConstraint("char_length(title) BETWEEN 10 AND 120", name="title_length"),
        Index("ix_ideas_published_created", "is_published", "created_at"),
        Index("ix_ideas_published_support", "is_published", "support_count", "created_at"),
        Index("ix_ideas_author_created", "author_id", "created_at"),
        Index("ix_ideas_ward_category", "ward_number", "category"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    reference: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    # Never shown publicly: ideas are displayed without the author's name or mobile number.
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    expected_benefit: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"))  # NULL = citywide
    location: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=IdeaStatus.SUBMITTED, server_default="submitted", index=True)
    # Number of rows in idea_supports for this idea, maintained atomically with each insert/delete.
    support_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Moderation: an administrator can unpublish an idea (e.g. abusive content); history records why.
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    # Prototype data: stored in Kolhapur Setu's own database only, never delivered to KMC.
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    author: Mapped[User] = relationship()
    ward: Mapped[Ward | None] = relationship()
    attachments: Mapped[list["IdeaAttachment"]] = relationship(back_populates="idea", cascade="all, delete-orphan", order_by="IdeaAttachment.created_at")
    history: Mapped[list["IdeaStatusHistory"]] = relationship(back_populates="idea", cascade="all, delete-orphan", order_by="IdeaStatusHistory.id")


class IdeaAttachment(Base):
    __tablename__ = "idea_attachments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    idea_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), nullable=False, index=True)
    stored_name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    original_name: Mapped[str] = mapped_column(String(120), nullable=False)
    content_type: Mapped[str] = mapped_column(String(30), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    idea: Mapped[Idea] = relationship(back_populates="attachments")


class IdeaSupport(Base):
    """One row per (citizen, idea). The unique constraint makes a second support impossible even
    under concurrent requests; withdrawing deletes the row."""

    __tablename__ = "idea_supports"
    __table_args__ = (
        UniqueConstraint("idea_id", "user_id", name="uq_idea_supports_idea_user"),
        Index("ix_idea_supports_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    idea_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class IdeaStatusHistory(Base):
    """Audit trail: every status change and every moderation action, with who and why."""

    __tablename__ = "idea_status_history"
    __table_args__ = (
        CheckConstraint(f"to_status IN {_STATUSES}", name="to_status_valid"),
        CheckConstraint(f"from_status IS NULL OR from_status IN {_STATUSES}", name="from_status_valid"),
        CheckConstraint("action IN ('created', 'status', 'edited', 'unpublished', 'republished')", name="action_valid"),
        # A KMC decision is never recorded without a reference to verifiable official information.
        CheckConstraint(f"action <> 'status' OR to_status NOT IN {_OFFICIAL} OR official_reference IS NOT NULL",
                        name="official_status_needs_reference"),
        CheckConstraint("action NOT IN ('unpublished', 'republished') OR remarks IS NOT NULL", name="moderation_needs_remarks"),
        Index("ix_idea_status_history_idea_changed", "idea_id", "changed_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    idea_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), nullable=False)
    action: Mapped[str] = mapped_column(String(20), nullable=False, default="status", server_default="status")
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str] = mapped_column(String(20), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    remarks: Mapped[str | None] = mapped_column(Text)
    # Link to or citation of the official KMC information behind a decision status.
    official_reference: Mapped[str | None] = mapped_column(String(500))

    idea: Mapped[Idea] = relationship(back_populates="history")
    changed_by: Mapped[User | None] = relationship()
