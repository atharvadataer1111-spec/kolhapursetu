"""Jan Awaaz (Phase 4): community civic issues, collective support and threshold escalation.

Separate from complaints (individual grievances) and the Idea Bank (proposals): no shared tables.
Existing users, wards, representatives and offices are referenced, never copied, except where a
*snapshot* is required by design (recipients and representation content frozen at escalation time,
so later directory changes cannot silently rewrite history).

Three independent state dimensions are kept apart on purpose:
  - support_status       submitted -> gaining_support -> threshold_reached (community support)
  - verification_status  Kolhapur Setu's review of the issue (threshold reached != verified)
  - dispatch_status      (on the escalation) what is *recorded with evidence* about delivery
Reaching the threshold is an eligibility event, never proof that any office received anything.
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
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin
from app.modules.users.models import User


class Category(StrEnum):
    ROADS_POTHOLES = "roads_potholes"
    WATER_SUPPLY = "water_supply"
    DRAINAGE_SEWAGE = "drainage_sewage"
    GARBAGE_MANAGEMENT = "garbage_management"
    PUBLIC_SANITATION = "public_sanitation"
    STREETLIGHTS = "streetlights"
    PUBLIC_TRANSPORT = "public_transport"
    TRAFFIC_ROAD_SAFETY = "traffic_road_safety"
    PUBLIC_HEALTH = "public_health"
    PARKS_PUBLIC_SPACES = "parks_public_spaces"
    ENVIRONMENT = "environment"
    ENCROACHMENT = "encroachment_public_spaces"
    INFRASTRUCTURE = "infrastructure_facilities"
    HERITAGE_TOURISM = "heritage_tourism"
    OTHER = "other"


class Scope(StrEnum):
    PRABHAG = "prabhag"
    CITYWIDE = "citywide"


class SupportStatus(StrEnum):
    SUBMITTED = "submitted"
    GAINING_SUPPORT = "gaining_support"
    THRESHOLD_REACHED = "threshold_reached"


class Verification(StrEnum):
    NOT_REVIEWED = "not_reviewed"  # below threshold: no review yet (moderation can still reject)
    AWAITING_REVIEW = "awaiting_review"
    UNDER_VERIFICATION = "under_verification"
    VERIFIED = "verified"
    INFO_REQUIRED = "info_required"
    DUPLICATE = "duplicate"
    REJECTED = "rejected"


VERIFICATION_TRANSITIONS: dict[Verification, frozenset[Verification]] = {
    Verification.NOT_REVIEWED: frozenset({Verification.REJECTED, Verification.DUPLICATE}),
    Verification.AWAITING_REVIEW: frozenset({Verification.UNDER_VERIFICATION, Verification.VERIFIED, Verification.INFO_REQUIRED,
                                             Verification.REJECTED, Verification.DUPLICATE}),
    Verification.UNDER_VERIFICATION: frozenset({Verification.VERIFIED, Verification.INFO_REQUIRED, Verification.REJECTED, Verification.DUPLICATE}),
    # The author answers a request for information -> back to the queue (see service.provide_information).
    Verification.INFO_REQUIRED: frozenset({Verification.AWAITING_REVIEW, Verification.REJECTED, Verification.DUPLICATE}),
    Verification.VERIFIED: frozenset(),
    Verification.DUPLICATE: frozenset(),
    Verification.REJECTED: frozenset(),
}
CLOSED_VERIFICATION = frozenset({Verification.REJECTED, Verification.DUPLICATE})


class Dispatch(StrEnum):
    PENDING_VERIFICATION = "pending_verification"  # threshold reached, representation is a draft
    AWAITING_DISPATCH = "awaiting_dispatch"  # verified; no authorised dispatch channel recorded yet
    SUBMITTED = "submitted"  # an administrator recorded an actual submission, with evidence
    DELIVERY_CONFIRMED = "delivery_confirmed"
    ACKNOWLEDGED = "acknowledged"
    ACTION_INITIATED = "action_initiated"
    RESOLVED = "resolved"
    RETURNED_FOR_INFORMATION = "returned_for_information"
    UNABLE_TO_DELIVER = "unable_to_deliver"
    DECLINED = "declined"  # the authority's recorded refusal
    CLOSED = "closed"  # the issue was rejected or marked duplicate by Kolhapur Setu


# Which recorded event moves the escalation where. Dispatch records and official responses are the
# ONLY ways out of awaiting_dispatch, and each needs a reference and an evidence note.
DISPATCH_EVENTS: dict[str, tuple[frozenset[Dispatch], Dispatch]] = {
    # dispatch records
    "submitted": (frozenset({Dispatch.AWAITING_DISPATCH, Dispatch.RETURNED_FOR_INFORMATION, Dispatch.UNABLE_TO_DELIVER}), Dispatch.SUBMITTED),
    "delivery_confirmed": (frozenset({Dispatch.SUBMITTED}), Dispatch.DELIVERY_CONFIRMED),
    "unable_to_deliver": (frozenset({Dispatch.SUBMITTED}), Dispatch.UNABLE_TO_DELIVER),
    # official responses
    "acknowledged": (frozenset({Dispatch.SUBMITTED, Dispatch.DELIVERY_CONFIRMED}), Dispatch.ACKNOWLEDGED),
    "action_initiated": (frozenset({Dispatch.DELIVERY_CONFIRMED, Dispatch.ACKNOWLEDGED}), Dispatch.ACTION_INITIATED),
    "resolved": (frozenset({Dispatch.DELIVERY_CONFIRMED, Dispatch.ACKNOWLEDGED, Dispatch.ACTION_INITIATED}), Dispatch.RESOLVED),
    "returned_for_information": (frozenset({Dispatch.SUBMITTED, Dispatch.DELIVERY_CONFIRMED, Dispatch.ACKNOWLEDGED}), Dispatch.RETURNED_FOR_INFORMATION),
    "declined": (frozenset({Dispatch.SUBMITTED, Dispatch.DELIVERY_CONFIRMED, Dispatch.ACKNOWLEDGED}), Dispatch.DECLINED),
}
DISPATCH_RECORD_KINDS = ("submitted", "delivery_confirmed", "unable_to_deliver")
RESPONSE_KINDS = ("acknowledged", "action_initiated", "resolved", "returned_for_information", "declined", "other")
DISPATCH_METHODS = ("in_person", "post", "email", "official_portal", "other")
# No more supports once the matter is finished either way.
SUPPORT_CLOSED_DISPATCH = frozenset({Dispatch.RESOLVED, Dispatch.DECLINED, Dispatch.CLOSED})

HISTORY_EVENTS = (
    "created", "support_started", "support_milestone", "threshold_reached", "escalation_created", "representation_generated",
    "review_started", "verified", "info_requested", "info_provided", "rejected", "duplicate", "threshold_changed",
    "dispatch_recorded", "response_recorded",
)
ACTOR_ROLES = ("author", "citizen", "admin", "system")
NOTIFICATION_KINDS = (
    "support_milestone", "threshold_reached", "verification_started", "verification_completed", "info_requested",
    "representation_prepared", "dispatch_status_changed", "official_response",
)
RECIPIENT_TYPES = ("office", "corporator", "department")


def _in(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


CATEGORIES = tuple(c.value for c in Category)


class CivicIssue(TimestampMixin, Base):
    __tablename__ = "civic_issues"
    __table_args__ = (
        CheckConstraint(f"category IN {_in(CATEGORIES)}", name="category_valid"),
        CheckConstraint(f"scope IN {_in(s.value for s in Scope)}", name="scope_valid"),
        CheckConstraint("(scope = 'prabhag') = (ward_number IS NOT NULL)", name="scope_matches_ward"),
        CheckConstraint(f"support_status IN {_in(s.value for s in SupportStatus)}", name="support_status_valid"),
        CheckConstraint(f"verification_status IN {_in(v.value for v in Verification)}", name="verification_status_valid"),
        CheckConstraint("priority IN ('normal', 'high')", name="priority_valid"),
        CheckConstraint("support_count >= 0", name="support_count_non_negative"),
        CheckConstraint("threshold_required BETWEEN 1 AND 1000000", name="threshold_range"),
        CheckConstraint("char_length(title) BETWEEN 10 AND 120", name="title_length"),
        # The threshold dimension is self-consistent and only ever moves forward.
        CheckConstraint("(support_status = 'threshold_reached') = (threshold_reached_at IS NOT NULL)", name="threshold_time_consistent"),
        CheckConstraint("(support_status = 'threshold_reached') = (priority = 'high')", name="high_priority_iff_threshold"),
        CheckConstraint("(verification_status = 'duplicate') = (duplicate_of_id IS NOT NULL)", name="duplicate_has_original"),
        CheckConstraint("duplicate_of_id IS NULL OR duplicate_of_id <> id", name="not_own_duplicate"),
        Index("ix_civic_issues_published_created", "is_published", "created_at"),
        Index("ix_civic_issues_published_support", "is_published", "support_count"),
        Index("ix_civic_issues_author_created", "author_id", "created_at"),
        Index("ix_civic_issues_ward_category", "ward_number", "category"),
        Index("ix_civic_issues_verification", "verification_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    reference: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    # Never shown publicly: issues appear without the author's name or mobile number.
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    scope: Mapped[str] = mapped_column(String(10), nullable=False)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"))
    location: Mapped[str] = mapped_column(String(200), nullable=False)
    location_details: Mapped[str | None] = mapped_column(String(500))
    community_impact: Mapped[str] = mapped_column(Text, nullable=False)
    requested_action: Mapped[str] = mapped_column(Text, nullable=False)
    supporting_info: Mapped[str | None] = mapped_column(Text)

    # Number of rows in civic_issue_supports, recomputed under a row lock on every change.
    support_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # The threshold that applied when the issue was raised (frozen; see service.change_issue_threshold).
    threshold_required: Mapped[int] = mapped_column(Integer, nullable=False)
    threshold_config_id: Mapped[int | None] = mapped_column(ForeignKey("civic_threshold_configs.id", ondelete="RESTRICT"))
    support_status: Mapped[str] = mapped_column(String(20), nullable=False, default=SupportStatus.SUBMITTED, server_default="submitted")
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="normal", server_default="normal")
    threshold_reached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    support_at_threshold: Mapped[int | None] = mapped_column(Integer)
    # Highest support milestone (25/50/75 % of the threshold) already announced to the author.
    milestone_notified: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0, server_default="0")

    verification_status: Mapped[str] = mapped_column(String(20), nullable=False, default=Verification.NOT_REVIEWED, server_default="not_reviewed")
    duplicate_of_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"))
    # False after rejection: visible only to the author and administrators.
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    attachments: Mapped[list["CivicIssueAttachment"]] = relationship(back_populates="issue", order_by="CivicIssueAttachment.position")
    escalation: Mapped["CivicEscalation | None"] = relationship(back_populates="issue", uselist=False)
    history: Mapped[list["CivicIssueHistory"]] = relationship(back_populates="issue", order_by="CivicIssueHistory.id")
    duplicate_of: Mapped["CivicIssue | None"] = relationship(remote_side=[id])


class CivicIssueAttachment(Base):
    __tablename__ = "civic_issue_attachments"
    __table_args__ = (UniqueConstraint("issue_id", "position", name="uq_civic_issue_attachments_issue_position"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    stored_name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    original_name: Mapped[str] = mapped_column(String(120), nullable=False)
    content_type: Mapped[str] = mapped_column(String(30), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    issue: Mapped[CivicIssue] = relationship(back_populates="attachments")


class CivicIssueSupport(Base):
    """One row per (citizen, issue): the unique constraint makes a second support impossible,
    even under concurrent requests. Withdrawing deletes the row; civic_support_events keeps the history."""

    __tablename__ = "civic_issue_supports"
    __table_args__ = (
        UniqueConstraint("issue_id", "user_id", name="uq_civic_issue_supports_issue_user"),
        Index("ix_civic_issue_supports_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class CivicSupportEvent(Base):
    """Append-only history of support and withdrawal (also the basis of the rate limit)."""

    __tablename__ = "civic_support_events"
    __table_args__ = (
        CheckConstraint("action IN ('support', 'withdraw')", name="action_valid"),
        Index("ix_civic_support_events_issue_created", "issue_id", "created_at"),
        Index("ix_civic_support_events_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    action: Mapped[str] = mapped_column(String(10), nullable=False)
    count_after: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class CivicIssueHistory(Base):
    """Immutable timeline and audit trail (a database trigger refuses UPDATE and DELETE).
    The public timeline shows only the actor's ROLE; actor_id is for administrators' audit."""

    __tablename__ = "civic_issue_history"
    __table_args__ = (
        CheckConstraint(f"event IN {_in(HISTORY_EVENTS)}", name="event_valid"),
        CheckConstraint(f"actor_role IN {_in(ACTOR_ROLES)}", name="actor_role_valid"),
        CheckConstraint("event NOT IN ('rejected', 'info_requested', 'threshold_changed') OR reason IS NOT NULL", name="reason_required"),
        Index("ix_civic_issue_history_issue_id", "issue_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), nullable=False)
    event: Mapped[str] = mapped_column(String(30), nullable=False)
    from_value: Mapped[str | None] = mapped_column(String(40))
    to_value: Mapped[str | None] = mapped_column(String(40))
    actor_role: Mapped[str] = mapped_column(String(10), nullable=False)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reason: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    issue: Mapped[CivicIssue] = relationship(back_populates="history")
    actor: Mapped[User | None] = relationship()


class CivicThresholdConfig(Base):
    """Required number of unique supporters, by category and prabhag / citywide scope.
    NULL category = every category; NULL ward = every prabhag. The most specific active
    configuration whose effective date has passed applies (service.resolve_threshold)."""

    __tablename__ = "civic_threshold_configs"
    __table_args__ = (
        CheckConstraint(f"category IS NULL OR category IN {_in(CATEGORIES)}", name="category_valid"),
        CheckConstraint("scope IN ('prabhag', 'citywide')", name="scope_valid"),
        CheckConstraint("scope = 'prabhag' OR ward_number IS NULL", name="citywide_has_no_ward"),
        CheckConstraint("required_supporters BETWEEN 1 AND 1000000", name="required_range"),
        Index("uq_civic_threshold_configs_active_key", text("coalesce(category, '')"), "scope", text("coalesce(ward_number, 0)"),
              "effective_from", unique=True, postgresql_where=text("is_active")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    category: Mapped[str | None] = mapped_column(String(40))
    scope: Mapped[str] = mapped_column(String(10), nullable=False)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"))
    required_supporters: Mapped[int] = mapped_column(Integer, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class CivicThresholdEvent(Base):
    """The single moment an issue first reached its threshold. UNIQUE(issue_id): never twice."""

    __tablename__ = "civic_threshold_events"
    __table_args__ = (CheckConstraint("trigger IN ('support', 'threshold_change')", name="trigger_valid"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), unique=True, nullable=False)
    threshold_required: Mapped[int] = mapped_column(Integer, nullable=False)
    support_count: Mapped[int] = mapped_column(Integer, nullable=False)
    trigger: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class CivicEscalation(TimestampMixin, Base):
    """High-priority collective issue. One per issue; never deleted when support later drops."""

    __tablename__ = "civic_escalations"
    __table_args__ = (
        CheckConstraint(f"dispatch_status IN {_in(d.value for d in Dispatch)}", name="dispatch_status_valid"),
        CheckConstraint("attempt >= 1", name="attempt_positive"),
        Index("ix_civic_escalations_dispatch_status", "dispatch_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), unique=True, nullable=False)
    threshold_event_id: Mapped[int] = mapped_column(ForeignKey("civic_threshold_events.id", ondelete="RESTRICT"), unique=True, nullable=False)
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="high", server_default="high")
    dispatch_status: Mapped[str] = mapped_column(String(30), nullable=False, default=Dispatch.PENDING_VERIFICATION)
    # Delivery attempt number: a new submission after "returned" / "unable to deliver" is attempt 2, etc.
    attempt: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1, server_default="1")
    # Offices or departments that could NOT be included, and why (never silently dropped).
    recipient_notes: Mapped[list | None] = mapped_column(JSONB)

    issue: Mapped[CivicIssue] = relationship(back_populates="escalation")
    recipients: Mapped[list["CivicEscalationRecipient"]] = relationship(back_populates="escalation", order_by="CivicEscalationRecipient.position")
    representations: Mapped[list["CivicRepresentation"]] = relationship(back_populates="escalation", order_by="CivicRepresentation.version")
    dispatch_records: Mapped[list["CivicDispatchRecord"]] = relationship(back_populates="escalation", order_by="CivicDispatchRecord.id")
    responses: Mapped[list["CivicOfficialResponse"]] = relationship(back_populates="escalation", order_by="CivicOfficialResponse.id")


class CivicEscalationRecipient(Base):
    """Snapshot of an intended recipient at escalation time. Names and designations are copied so
    later changes to the representatives directory do not rewrite who the representation addressed."""

    __tablename__ = "civic_escalation_recipients"
    __table_args__ = (
        UniqueConstraint("escalation_id", "position", name="uq_civic_escalation_recipients_position"),
        CheckConstraint(f"recipient_type IN {_in(RECIPIENT_TYPES)}", name="recipient_type_valid"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    escalation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_escalations.id", ondelete="RESTRICT"), nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    recipient_type: Mapped[str] = mapped_column(String(12), nullable=False)
    identifier: Mapped[str] = mapped_column(String(60), nullable=False)  # office code, representative code or department code
    representative_id: Mapped[int | None] = mapped_column(ForeignKey("representatives.id", ondelete="SET NULL"))
    office_code: Mapped[str | None] = mapped_column(ForeignKey("offices.code", ondelete="SET NULL"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("civic_departments.id", ondelete="SET NULL"))
    name_en: Mapped[str | None] = mapped_column(String(160))
    name_mr: Mapped[str | None] = mapped_column(String(160))
    designation_en: Mapped[str] = mapped_column(String(200), nullable=False)
    designation_mr: Mapped[str] = mapped_column(String(200), nullable=False)
    ward_number: Mapped[int | None] = mapped_column(SmallInteger)
    seat: Mapped[str | None] = mapped_column(String(1))
    reasons: Mapped[list] = mapped_column(JSONB, nullable=False)
    # True for KMC office-holders and corporators from the verified directory; departments are
    # proposed routing categories unless an administrator recorded an official source.
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False)
    source_note: Mapped[str | None] = mapped_column(String(300))

    escalation: Mapped[CivicEscalation] = relationship(back_populates="recipients")


class CivicRepresentation(Base):
    """Versioned, frozen content of the collective civic representation (rendered to HTML and PDF)."""

    __tablename__ = "civic_representations"
    __table_args__ = (
        UniqueConstraint("escalation_id", "version", name="uq_civic_representations_version"),
        CheckConstraint("kind IN ('draft', 'final')", name="kind_valid"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    escalation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_escalations.id", ondelete="RESTRICT"), nullable=False)
    version: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    content: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    escalation: Mapped[CivicEscalation] = relationship(back_populates="representations")


class CivicDispatchRecord(Base):
    """An administrator's record of an actual submission / delivery outcome, with evidence."""

    __tablename__ = "civic_dispatch_records"
    __table_args__ = (
        CheckConstraint(f"kind IN {_in(DISPATCH_RECORD_KINDS)}", name="kind_valid"),
        CheckConstraint(f"method IN {_in(DISPATCH_METHODS)}", name="method_valid"),
        # One record of each kind per delivery attempt: a repeated request cannot duplicate it.
        UniqueConstraint("escalation_id", "attempt", "kind", name="uq_civic_dispatch_records_attempt_kind"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    escalation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_escalations.id", ondelete="RESTRICT"), nullable=False)
    attempt: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    method: Mapped[str] = mapped_column(String(20), nullable=False)
    occurred_on: Mapped[date] = mapped_column(Date, nullable=False)
    reference: Mapped[str] = mapped_column(String(200), nullable=False)
    evidence_note: Mapped[str] = mapped_column(Text, nullable=False)
    recipient_positions: Mapped[list | None] = mapped_column(JSONB)  # None = the whole recipient list
    recorded_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    escalation: Mapped[CivicEscalation] = relationship(back_populates="dispatch_records")


class CivicOfficialResponse(Base):
    """A response received from an office, recorded with its official reference."""

    __tablename__ = "civic_official_responses"
    __table_args__ = (
        CheckConstraint(f"kind IN {_in(RESPONSE_KINDS)}", name="kind_valid"),
        Index("uq_civic_official_responses_attempt_kind", "escalation_id", "attempt", "kind", unique=True,
              postgresql_where=text("kind <> 'other'")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    escalation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_escalations.id", ondelete="RESTRICT"), nullable=False)
    attempt: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    received_on: Mapped[date] = mapped_column(Date, nullable=False)
    from_office: Mapped[str] = mapped_column(String(200), nullable=False)
    official_reference: Mapped[str] = mapped_column(String(300), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    escalation: Mapped[CivicEscalation] = relationship(back_populates="responses")


class CivicNotification(Base):
    """In-app notification. (user, issue, kind, key) is unique, so an event is announced once."""

    __tablename__ = "civic_notifications"
    __table_args__ = (
        CheckConstraint(f"kind IN {_in(NOTIFICATION_KINDS)}", name="kind_valid"),
        UniqueConstraint("user_id", "issue_id", "kind", "key", name="uq_civic_notifications_once"),
        Index("ix_civic_notifications_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"), nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    key: Mapped[str] = mapped_column(String(40), nullable=False, default="", server_default="")
    params: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CivicDepartment(Base):
    """Administrator-managed routing directory. The seeded rows are PROPOSED routing categories
    (is_verified = false, no contact details); they are not verified KMC department names or
    jurisdictions. An administrator may mark one verified only with an official https:// source."""

    __tablename__ = "civic_departments"
    __table_args__ = (
        CheckConstraint("NOT is_verified OR source_url IS NOT NULL", name="verified_needs_source"),
        CheckConstraint("source_url IS NULL OR source_url LIKE 'https://%'", name="source_https"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(200), nullable=False)
    name_mr: Mapped[str] = mapped_column(String(200), nullable=False)
    categories: Mapped[list] = mapped_column(JSONB, nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    source_url: Mapped[str | None] = mapped_column(String(500))
    notes: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0, server_default="0")
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class CivicAdminAudit(Base):
    """Immutable log of configuration changes (thresholds, departments): who, when, before/after, why."""

    __tablename__ = "civic_admin_audit"
    __table_args__ = (
        CheckConstraint("entity IN ('threshold_config', 'department')", name="entity_valid"),
        CheckConstraint("action IN ('create', 'update')", name="action_valid"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    entity: Mapped[str] = mapped_column(String(20), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(40), nullable=False)
    action: Mapped[str] = mapped_column(String(10), nullable=False)
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
