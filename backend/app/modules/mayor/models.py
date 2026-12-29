"""Mayor Command Centre tables.

Complaints, ideas, Jan Awaaz issues, representatives, offices, departments and users are REFERENCED,
never copied: this module stores only what is new (who may use which official profile, the Mayor's
marks, coordination tasks and their responses, announcements, links, notifications, audit).

A task is a *platform coordination request*. Nothing here is a formal municipal order and nothing is
sent outside Kolhapur Setu.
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
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin
from app.modules.complaints.models import Complaint
from app.modules.funds.models import DevelopmentProject
from app.modules.ideas.models import Idea
from app.modules.jan_awaaz.models import CivicDepartment, CivicIssue
from app.modules.users.models import User
from app.modules.wards.models import Office, Representative


# Python None is stored as SQL NULL, never as the JSON value null (constraints and queries rely on it).
OptionalJSON = JSONB(none_as_null=True)


def _in(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


class ProfileType(StrEnum):
    MAYOR = "mayor"
    DEPUTY_MAYOR = "deputy_mayor"
    COMMISSIONER = "commissioner"
    NAGARSEVAK = "nagarsevak"
    # A department desk: answers the tasks addressed to ONE department (civic_departments). It names no
    # person. Until real departmental accounts are verified, every such authorisation is demonstration access.
    DEPARTMENT = "department"


# Office codes are those of the existing offices table.
OFFICE_OF_PROFILE = {ProfileType.MAYOR: "mayor", ProfileType.DEPUTY_MAYOR: "deputyMayor", ProfileType.COMMISSIONER: "commissioner"}
PROFILE_TYPES = tuple(p.value for p in ProfileType)
# Who can send a task. Existing tasks were all sent from the Mayor's workspace.
SENDER_PROFILES = ("mayor", "deputy_mayor", "commissioner")

PRIORITIES = ("normal", "important", "high", "urgent")
REVIEW_STATUSES = ("not_reviewed", "under_review", "clarification_requested", "reviewed")


class TaskType(StrEnum):
    PLATFORM_TASK = "platform_task"
    EXPLANATION = "explanation_request"
    PROGRESS_REPORT = "progress_report_request"
    INSPECTION = "inspection_request"
    WARD_SURVEY = "ward_survey_request"
    DEPARTMENT_COORDINATION = "department_coordination"
    COORDINATION_MESSAGE = "coordination_message"
    FEASIBILITY = "feasibility_assessment"
    # Task categories of the Commissioner's departmental assignments.
    COMPLAINT_INVESTIGATION = "complaint_investigation"
    FIELD_INSPECTION = "field_inspection"
    MAINTENANCE = "maintenance_work"
    PUBLIC_HEALTH = "public_health_work"
    WATER_SUPPLY = "water_supply_work"
    DRAINAGE = "drainage_work"
    ROAD_REPAIR = "road_repair"
    SANITATION = "sanitation_work"
    STREET_LIGHTING = "street_lighting_work"
    DEPARTMENT_REPORT = "department_report"
    DEPARTMENT_SURVEY = "department_survey"
    ADMIN_COORDINATION = "admin_coordination"


T_ = TaskType
MAYOR_TASK_TYPES = (T_.PLATFORM_TASK, T_.EXPLANATION, T_.PROGRESS_REPORT, T_.INSPECTION, T_.WARD_SURVEY, T_.DEPARTMENT_COORDINATION,
                    T_.COORDINATION_MESSAGE, T_.FEASIBILITY)
DEPUTY_TASK_TYPES = (T_.PLATFORM_TASK, T_.EXPLANATION, T_.PROGRESS_REPORT, T_.INSPECTION, T_.DEPARTMENT_COORDINATION,
                     T_.COORDINATION_MESSAGE, T_.FEASIBILITY)
COMMISSIONER_TASK_TYPES = (T_.COMPLAINT_INVESTIGATION, T_.FIELD_INSPECTION, T_.MAINTENANCE, T_.PUBLIC_HEALTH, T_.WATER_SUPPLY, T_.DRAINAGE,
                           T_.ROAD_REPAIR, T_.SANITATION, T_.STREET_LIGHTING, T_.DEPARTMENT_REPORT, T_.DEPARTMENT_SURVEY, T_.ADMIN_COORDINATION)


class TaskStatus(StrEnum):
    DRAFT = "draft"
    CREATED = "created"
    AWAITING_RESPONSE = "awaiting_response"
    ACCEPTED = "accepted"
    IN_PROGRESS = "in_progress"
    INFO_REQUESTED = "info_requested"
    RESPONSE_SUBMITTED = "response_submitted"
    COMPLETED = "completed"
    CLOSED = "closed"
    CANCELLED = "cancelled"


T = TaskStatus
# Who may move a task where. Everything else is refused with 409.
MAYOR_TRANSITIONS: dict[TaskStatus, frozenset[TaskStatus]] = {
    T.DRAFT: frozenset({T.CREATED, T.CANCELLED}),
    T.CREATED: frozenset({T.AWAITING_RESPONSE, T.CANCELLED}),
    T.AWAITING_RESPONSE: frozenset({T.CANCELLED}),
    T.ACCEPTED: frozenset({T.CANCELLED}),
    T.IN_PROGRESS: frozenset({T.CANCELLED}),
    T.INFO_REQUESTED: frozenset({T.AWAITING_RESPONSE, T.CANCELLED}),
    T.RESPONSE_SUBMITTED: frozenset({T.COMPLETED, T.AWAITING_RESPONSE, T.CANCELLED}),
    T.COMPLETED: frozenset({T.CLOSED}),
}
RECIPIENT_TRANSITIONS: dict[TaskStatus, frozenset[TaskStatus]] = {
    T.AWAITING_RESPONSE: frozenset({T.ACCEPTED, T.IN_PROGRESS, T.INFO_REQUESTED, T.RESPONSE_SUBMITTED}),
    T.ACCEPTED: frozenset({T.IN_PROGRESS, T.INFO_REQUESTED, T.RESPONSE_SUBMITTED}),
    T.IN_PROGRESS: frozenset({T.IN_PROGRESS, T.INFO_REQUESTED, T.RESPONSE_SUBMITTED}),
}
# Open = still needs somebody's action; "active" excludes drafts.
ACTIVE_STATUSES = (T.CREATED, T.AWAITING_RESPONSE, T.ACCEPTED, T.IN_PROGRESS, T.INFO_REQUESTED, T.RESPONSE_SUBMITTED)
# The recipient still owes something (used for "pending responses" and "overdue").
PENDING_RESPONSE_STATUSES = (T.CREATED, T.AWAITING_RESPONSE, T.ACCEPTED, T.IN_PROGRESS)

RESPONSE_KINDS = ("explanation", "progress_update", "completion_report", "survey_response", "information_request", "observation", "extension_request")
RECIPIENT_TYPES = ("office", "corporator", "department")
# delegated = the recipient created a linked task for a department; escalated = the sender raised an overdue task.
TASK_EVENTS = ("created", "status", "response", "attachment", "note", "acknowledged", "priority", "extension", "delegated", "escalated")

ANNOUNCEMENT_TYPES = ("general", "service_update", "public_safety", "public_health", "event")
ANNOUNCEMENT_PRIORITIES = ("important", "urgent")
AUDIENCES = ("nagarsevaks", "officers", "citizens", "everyone")

NOTIFICATION_CATEGORIES = (
    "vimp_issue", "urgent_complaint", "overdue_complaint", "recurring_problem", "task_response", "task_overdue",
    "new_idea", "relevant_idea", "survey_response", "announcement", "deputy_submission",
)
# The Deputy Mayor's own notifications: what the Mayor did on a task addressed to the Deputy Mayor.
DEPUTY_NOTIFICATION_CATEGORIES = (
    "task_assigned", "task_urgent", "task_deadline", "task_returned", "task_reviewed", "task_instruction", "task_answer", "extension_decision",
    "announcement",
)
# The Commissioner's: tasks received from the Mayor or Deputy Mayor, answers of the departments, and real events.
COMMISSIONER_NOTIFICATION_CATEGORIES = (
    "task_assigned", "task_urgent", "task_deadline", "task_returned", "task_reviewed", "task_instruction", "task_answer", "extension_decision",
    "task_response", "task_overdue", "urgent_complaint", "recurring_problem", "vimp_issue", "announcement",
)
ALL_NOTIFICATION_CATEGORIES = tuple(dict.fromkeys(NOTIFICATION_CATEGORIES + DEPUTY_NOTIFICATION_CATEGORIES + COMMISSIONER_NOTIFICATION_CATEGORIES))
AUDIENCE_MAYOR, AUDIENCE_DEPUTY, AUDIENCE_COMMISSIONER = "mayor", "deputy_mayor", "commissioner"
NOTIFICATION_AUDIENCES = (AUDIENCE_MAYOR, AUDIENCE_DEPUTY, AUDIENCE_COMMISSIONER)
# Categories each workspace lists. The Deputy Mayor also hears about answers to the tasks it sent.
CATEGORIES_OF_AUDIENCE = {
    AUDIENCE_MAYOR: NOTIFICATION_CATEGORIES,
    AUDIENCE_DEPUTY: DEPUTY_NOTIFICATION_CATEGORIES + ("task_response",),
    AUDIENCE_COMMISSIONER: COMMISSIONER_NOTIFICATION_CATEGORIES,
}
SUBMISSION_KINDS = ("observation", "recommendation", "priority_request", "feasibility_request", "clarification",
                    "finding", "verification_flag", "department_summary", "escalation")
SUBMISSION_SENDERS = ("deputy_mayor", "commissioner")


# ---------- access: which account may act in which official capacity ----------

class ProfileAuthorization(Base):
    """An account's authorisation for ONE official profile. Written only by the command line
    (app.cli authorize-profile); there is no API that creates or widens one.

    An office authorisation is tied to the person who held the office when it was granted: it stops
    working by itself when the office changes hands (see profiles.is_valid)."""

    __tablename__ = "profile_authorizations"
    __table_args__ = (
        CheckConstraint(f"profile_type IN {_in(PROFILE_TYPES)}", name="profile_type_valid"),
        CheckConstraint("(profile_type IN ('nagarsevak', 'department')) = (office_code IS NULL)", name="office_matches_type"),
        # A department desk names a department and no person; every other profile names a person.
        CheckConstraint("(profile_type = 'department') = (department_id IS NOT NULL)", name="department_matches_type"),
        CheckConstraint("(profile_type = 'department') = (representative_id IS NULL)", name="person_matches_type"),
        # Anything that is not backed by an official reference is demonstration access, and says so.
        CheckConstraint("is_demo OR official_reference IS NOT NULL", name="official_needs_reference"),
        Index("uq_profile_authorizations_active", "user_id", "profile_type", "representative_id", "department_id", unique=True,
              postgresql_where=text("revoked_at IS NULL"), postgresql_nulls_not_distinct=True),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    profile_type: Mapped[str] = mapped_column(String(20), nullable=False)
    office_code: Mapped[str | None] = mapped_column(ForeignKey("offices.code", ondelete="RESTRICT"))
    representative_id: Mapped[int | None] = mapped_column(ForeignKey("representatives.id", ondelete="RESTRICT"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("civic_departments.id", ondelete="RESTRICT"))
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    official_reference: Mapped[str | None] = mapped_column(String(300))
    note: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoke_note: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship()
    representative: Mapped[Representative | None] = relationship()
    office: Mapped[Office | None] = relationship()
    department: Mapped[CivicDepartment | None] = relationship()


class SessionProfile(Base):
    """The profile a login session is currently using. Kept on the server; the browser only asks."""

    __tablename__ = "session_profiles"

    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_sessions.id", ondelete="CASCADE"), primary_key=True)
    authorization_id: Mapped[int | None] = mapped_column(ForeignKey("profile_authorizations.id", ondelete="RESTRICT"))
    previous_authorization_id: Mapped[int | None] = mapped_column(ForeignKey("profile_authorizations.id", ondelete="RESTRICT"))
    switched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class MayorAuditLog(Base):
    """Append-only (database trigger): every action in an official profile, including switching."""

    __tablename__ = "mayor_action_audit_logs"
    __table_args__ = (Index("ix_mayor_action_audit_logs_entity", "entity", "entity_ref", "id"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    authorization_id: Mapped[int | None] = mapped_column(ForeignKey("profile_authorizations.id", ondelete="RESTRICT"))
    profile_type: Mapped[str | None] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    entity: Mapped[str] = mapped_column(String(20), nullable=False)
    entity_ref: Mapped[str] = mapped_column(String(40), nullable=False)
    before: Mapped[dict | None] = mapped_column(OptionalJSON)
    after: Mapped[dict | None] = mapped_column(OptionalJSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


# ---------- complaints: the Mayor's marks and recurring-problem groups ----------

class ComplaintMark(TimestampMixin, Base):
    """Priority, monitoring and resolution review of a complaint. Separate from the complaint row, so
    none of this can change the complaint's own status or history."""

    __tablename__ = "mayor_complaint_marks"
    __table_args__ = (
        CheckConstraint(f"priority IN {_in(PRIORITIES)}", name="priority_valid"),
        CheckConstraint(f"review_status IN {_in(REVIEW_STATUSES)}", name="review_status_valid"),
    )

    complaint_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("complaints.id", ondelete="CASCADE"), primary_key=True)
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="normal", server_default="normal")
    monitoring: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    review_status: Mapped[str] = mapped_column(String(25), nullable=False, default="not_reviewed", server_default="not_reviewed")
    review_note: Mapped[str | None] = mapped_column(Text)
    updated_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)


class ProblemGroup(TimestampMixin, Base):
    """A recurring problem detected from real complaints (see recurring.py). `suggested` until reviewed."""

    __tablename__ = "mayor_problem_groups"
    __table_args__ = (
        CheckConstraint("review_status IN ('suggested', 'confirmed', 'dismissed')", name="review_status_valid"),
        CheckConstraint(f"priority IN {_in(PRIORITIES)}", name="priority_valid"),
        Index("ix_mayor_problem_groups_category_ward", "category", "ward_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    ward_number: Mapped[int] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"), nullable=False)
    location: Mapped[str] = mapped_column(String(200), nullable=False)  # the earliest complaint's wording
    review_status: Mapped[str] = mapped_column(String(10), nullable=False, default="suggested", server_default="suggested")
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="normal", server_default="normal")
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))

    members: Mapped[list["ProblemGroupMember"]] = relationship(back_populates="group", cascade="all, delete-orphan")


class ProblemGroupMember(Base):
    __tablename__ = "mayor_problem_group_members"
    __table_args__ = (
        # A complaint counts in at most one group; an excluded row remembers the reviewer's decision.
        Index("uq_mayor_problem_group_members_complaint", "complaint_id", unique=True, postgresql_where=text("NOT excluded")),
    )

    group_id: Mapped[int] = mapped_column(ForeignKey("mayor_problem_groups.id", ondelete="CASCADE"), primary_key=True)
    complaint_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("complaints.id", ondelete="CASCADE"), primary_key=True)
    excluded: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    group: Mapped[ProblemGroup] = relationship(back_populates="members")
    complaint: Mapped[Complaint] = relationship()


# ---------- coordination tasks ----------

class PlatformTask(TimestampMixin, Base):
    """One request to one recipient. Surveys are tasks whose `survey` holds the objective and questions."""

    __tablename__ = "mayor_platform_tasks"
    __table_args__ = (
        CheckConstraint(f"request_type IN {_in(t.value for t in TaskType)}", name="request_type_valid"),
        CheckConstraint(f"status IN {_in(s.value for s in TaskStatus)}", name="status_valid"),
        CheckConstraint(f"priority IN {_in(PRIORITIES)}", name="priority_valid"),
        CheckConstraint(f"recipient_type IN {_in(RECIPIENT_TYPES)}", name="recipient_type_valid"),
        CheckConstraint("(recipient_type = 'department') = (department_id IS NOT NULL)", name="department_recipient"),
        CheckConstraint("(recipient_type = 'office') = (office_code IS NOT NULL)", name="office_recipient"),
        CheckConstraint("recipient_type = 'department' OR representative_id IS NOT NULL", name="person_recipient"),
        CheckConstraint("(request_type = 'ward_survey_request') = (survey IS NOT NULL)", name="survey_has_questions"),
        CheckConstraint("num_nonnulls(complaint_id, idea_id, issue_id, group_id) <= 1", name="one_related_record"),
        CheckConstraint(f"sender_profile IN {_in(SENDER_PROFILES)}", name="sender_profile_valid"),
        CheckConstraint("parent_task_id IS NULL OR parent_task_id <> id", name="parent_not_self"),
        Index("ix_mayor_platform_tasks_status_due", "status", "due_date"),
        Index("ix_mayor_platform_tasks_representative", "representative_id", "status"),
        Index("ix_mayor_platform_tasks_complaint", "complaint_id"),
        Index("ix_mayor_platform_tasks_sender", "sender_profile", "status"),
        Index("ix_mayor_platform_tasks_parent", "parent_task_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    reference: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    request_type: Mapped[str] = mapped_column(String(30), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="normal", server_default="normal")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=TaskStatus.DRAFT, server_default="draft")
    due_date: Mapped[date | None] = mapped_column(Date)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"), index=True)  # NULL = citywide
    notes: Mapped[str | None] = mapped_column(Text)  # the Mayor's own notes: never shown to the recipient
    survey: Mapped[dict | None] = mapped_column(OptionalJSON)

    complaint_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("complaints.id", ondelete="RESTRICT"))
    idea_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("ideas.id", ondelete="RESTRICT"))
    issue_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"))
    group_id: Mapped[int | None] = mapped_column(ForeignKey("mayor_problem_groups.id", ondelete="RESTRICT"))

    recipient_type: Mapped[str] = mapped_column(String(12), nullable=False)
    office_code: Mapped[str | None] = mapped_column(ForeignKey("offices.code", ondelete="RESTRICT"))
    representative_id: Mapped[int | None] = mapped_column(ForeignKey("representatives.id", ondelete="RESTRICT"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("civic_departments.id", ondelete="RESTRICT"))

    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    # The workspace that sent the task, and the authorisation it was sent with. Never changed after creation.
    sender_profile: Mapped[str] = mapped_column(String(20), nullable=False, default="mayor", server_default="mayor")
    sender_authorization_id: Mapped[int | None] = mapped_column(ForeignKey("profile_authorizations.id", ondelete="RESTRICT"))
    # A departmental task the Commissioner created to carry out a task received from the Mayor or Deputy Mayor.
    parent_task_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("mayor_platform_tasks.id", ondelete="RESTRICT"))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the recipient confirmed receipt

    sender_authorization: Mapped[ProfileAuthorization | None] = relationship()
    parent: Mapped["PlatformTask | None"] = relationship(remote_side="PlatformTask.id", back_populates="children")
    children: Mapped[list["PlatformTask"]] = relationship(back_populates="parent", order_by="PlatformTask.created_at")
    complaint: Mapped[Complaint | None] = relationship()
    idea: Mapped[Idea | None] = relationship()
    issue: Mapped[CivicIssue | None] = relationship()
    group: Mapped[ProblemGroup | None] = relationship()
    office: Mapped[Office | None] = relationship()
    representative: Mapped[Representative | None] = relationship()
    department: Mapped[CivicDepartment | None] = relationship()
    events: Mapped[list["TaskEvent"]] = relationship(order_by="TaskEvent.id")
    responses: Mapped[list["TaskResponse"]] = relationship(order_by="TaskResponse.id")
    files: Mapped[list["TaskFile"]] = relationship(order_by="TaskFile.created_at")


class TaskEvent(Base):
    """Append-only history of a task: every transition, who (in which capacity) and when."""

    __tablename__ = "mayor_task_events"
    __table_args__ = (
        CheckConstraint(f"kind IN {_in(TASK_EVENTS)}", name="kind_valid"),
        Index("ix_mayor_task_events_task", "task_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("mayor_platform_tasks.id", ondelete="RESTRICT"), nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str | None] = mapped_column(String(20))
    actor_profile: Mapped[str] = mapped_column(String(20), nullable=False)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    remarks: Mapped[str | None] = mapped_column(Text)
    details: Mapped[dict | None] = mapped_column(OptionalJSON)  # e.g. {"from": "normal", "to": "urgent"} for a priority change
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class TaskResponse(Base):
    """Append-only: what the authorised recipient profile actually submitted."""

    __tablename__ = "mayor_task_responses"
    __table_args__ = (
        CheckConstraint(f"kind IN {_in(RESPONSE_KINDS)}", name="kind_valid"),
        Index("ix_mayor_task_responses_task", "task_id", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("mayor_platform_tasks.id", ondelete="RESTRICT"), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    answers: Mapped[list | None] = mapped_column(OptionalJSON)
    expected_completion: Mapped[date | None] = mapped_column(Date)
    authorization_id: Mapped[int] = mapped_column(ForeignKey("profile_authorizations.id", ondelete="RESTRICT"), nullable=False)
    submitted_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    authorization: Mapped[ProfileAuthorization] = relationship()


class TaskFile(Base):
    __tablename__ = "mayor_task_files"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("mayor_platform_tasks.id", ondelete="RESTRICT"), nullable=False, index=True)
    response_id: Mapped[int | None] = mapped_column(ForeignKey("mayor_task_responses.id", ondelete="RESTRICT"))  # NULL = with the request
    stored_name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    original_name: Mapped[str] = mapped_column(String(120), nullable=False)
    content_type: Mapped[str] = mapped_column(String(30), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


# ---------- ideas ----------

class IdeaMark(TimestampMixin, Base):
    """"Marked for consideration" is a note in this workspace: it does not change the idea's status."""

    __tablename__ = "mayor_idea_marks"

    idea_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), primary_key=True)
    for_consideration: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    note: Mapped[str | None] = mapped_column(Text)
    updated_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)


class IdeaProblemLink(Base):
    """A link the Mayor confirmed between an idea and a real problem. Suggestions are never stored here."""

    __tablename__ = "mayor_idea_problem_links"
    __table_args__ = (
        CheckConstraint("num_nonnulls(complaint_id, group_id, issue_id) = 1", name="one_problem"),
        Index("uq_mayor_idea_problem_links_complaint", "idea_id", "complaint_id", unique=True, postgresql_where=text("removed_at IS NULL")),
        Index("uq_mayor_idea_problem_links_group", "idea_id", "group_id", unique=True, postgresql_where=text("removed_at IS NULL")),
        Index("uq_mayor_idea_problem_links_issue", "idea_id", "issue_id", unique=True, postgresql_where=text("removed_at IS NULL")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    idea_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), nullable=False)
    complaint_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("complaints.id", ondelete="CASCADE"))
    group_id: Mapped[int | None] = mapped_column(ForeignKey("mayor_problem_groups.id", ondelete="CASCADE"))
    issue_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("civic_issues.id", ondelete="CASCADE"))
    note: Mapped[str | None] = mapped_column(Text)
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    idea: Mapped[Idea] = relationship()
    complaint: Mapped[Complaint | None] = relationship()
    group: Mapped[ProblemGroup | None] = relationship()
    issue: Mapped[CivicIssue | None] = relationship()


# ---------- announcements ----------

class Announcement(TimestampMixin, Base):
    __tablename__ = "mayor_announcements"
    __table_args__ = (
        CheckConstraint(f"type IN {_in(ANNOUNCEMENT_TYPES)}", name="type_valid"),
        CheckConstraint(f"priority IN {_in(ANNOUNCEMENT_PRIORITIES)}", name="priority_valid"),
        CheckConstraint(f"audience IN {_in(AUDIENCES)}", name="audience_valid"),
        CheckConstraint("status IN ('draft', 'published', 'archived')", name="status_valid"),
        CheckConstraint("status = 'draft' OR publish_at IS NOT NULL OR status = 'archived'", name="published_has_date"),
        # Citizen pages show an announcement only after this separate, explicit authorisation.
        CheckConstraint("NOT citizen_display OR audience IN ('citizens', 'everyone')", name="citizen_display_audience"),
        Index("ix_mayor_announcements_status_publish", "status", "publish_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    priority: Mapped[str] = mapped_column(String(10), nullable=False)
    audience: Mapped[str] = mapped_column(String(15), nullable=False)
    wards: Mapped[list | None] = mapped_column(OptionalJSON)  # NULL = citywide
    citizen_display: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="draft", server_default="draft")
    publish_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    file_stored_name: Mapped[str | None] = mapped_column(String(64), unique=True)
    file_original_name: Mapped[str | None] = mapped_column(String(120))
    file_content_type: Mapped[str | None] = mapped_column(String(30))


# ---------- notifications ----------

class MayorNotification(Base):
    """In-app notification for the Mayor's workspace. `dedupe_key` is unique, so one event is announced
    once however often the workspace is opened. Reading one never hides an active VIMP alert: that is
    computed from the issue itself (see civic.vimp_condition)."""

    __tablename__ = "mayor_notifications"
    __table_args__ = (
        CheckConstraint(f"category IN {_in(ALL_NOTIFICATION_CATEGORIES)}", name="category_valid"),
        CheckConstraint(f"priority IN {_in(PRIORITIES)}", name="priority_valid"),
        CheckConstraint(f"audience IN {_in(NOTIFICATION_AUDIENCES)}", name="audience_valid"),
        UniqueConstraint("dedupe_key", name="uq_mayor_notifications_dedupe_key"),
        Index("ix_mayor_notifications_unread", "read_at", "id"),
        Index("ix_mayor_notifications_audience_unread", "audience", "read_at", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    dedupe_key: Mapped[str] = mapped_column(String(100), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="normal", server_default="normal")
    params: Mapped[dict] = mapped_column(JSONB, nullable=False)
    link: Mapped[str] = mapped_column(String(200), nullable=False)
    audience: Mapped[str] = mapped_column(String(15), nullable=False, default=AUDIENCE_MAYOR, server_default=AUDIENCE_MAYOR)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------- submissions to the Mayor (Deputy Mayor and Commissioner) ----------

class DeputySubmission(Base):
    """An observation, recommendation, finding or request the Deputy Mayor or the Commissioner sends to the Mayor
    about ONE existing record (the table keeps its first name; `sender_profile` says who sent it).

    It asks; it decides nothing: a verification flag on a fund record changes no figure and approves nothing.
    The Mayor may reply and may then use the ordinary task workflow. The text that was sent is never changed
    afterwards; only the Mayor's review is added."""

    __tablename__ = "deputy_submissions"
    __table_args__ = (
        CheckConstraint(f"kind IN {_in(SUBMISSION_KINDS)}", name="kind_valid"),
        CheckConstraint("status IN ('submitted', 'reviewed')", name="status_valid"),
        CheckConstraint("num_nonnulls(complaint_id, idea_id, issue_id, group_id, department_id, project_id) = 1", name="one_record"),
        CheckConstraint("(status = 'reviewed') = (reviewed_at IS NOT NULL)", name="reviewed_has_date"),
        CheckConstraint(f"sender_profile IN {_in(SUBMISSION_SENDERS)}", name="sender_profile_valid"),
        Index("ix_deputy_submissions_status", "status", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    complaint_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("complaints.id", ondelete="RESTRICT"))
    idea_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("ideas.id", ondelete="RESTRICT"))
    issue_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("civic_issues.id", ondelete="RESTRICT"))
    group_id: Mapped[int | None] = mapped_column(ForeignKey("mayor_problem_groups.id", ondelete="RESTRICT"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("civic_departments.id", ondelete="RESTRICT"))
    project_id: Mapped[int | None] = mapped_column(ForeignKey("development_projects.id", ondelete="RESTRICT"))
    sender_profile: Mapped[str] = mapped_column(String(20), nullable=False, default="deputy_mayor", server_default="deputy_mayor")
    body: Mapped[str] = mapped_column(Text, nullable=False)
    authorization_id: Mapped[int] = mapped_column(ForeignKey("profile_authorizations.id", ondelete="RESTRICT"), nullable=False)
    submitted_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="submitted", server_default="submitted")
    mayor_reply: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    complaint: Mapped[Complaint | None] = relationship()
    idea: Mapped[Idea | None] = relationship()
    issue: Mapped[CivicIssue | None] = relationship()
    group: Mapped[ProblemGroup | None] = relationship()
    department: Mapped[CivicDepartment | None] = relationship()
    project: Mapped[DevelopmentProject | None] = relationship()
    authorization: Mapped[ProfileAuthorization] = relationship()