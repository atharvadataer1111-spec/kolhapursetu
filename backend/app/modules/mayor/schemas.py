"""Requests to the Mayor Command Centre. Every body forbids unknown fields, and none carries a role,
an actor or a status: those come from the server-side session and the workflow rules."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.mayor.models import ANNOUNCEMENT_TYPES, AUDIENCES, PRIORITIES, TaskType

Priority = Literal[PRIORITIES]  # type: ignore[valid-type]
Lang = Literal["en", "mr"]
Ward = Annotated[int, Field(ge=1, le=99)]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SwitchIn(_In):
    """`profile_id` is one of the account's own authorisations; null returns to the citizen account."""

    profile_id: int | None


# ---------- complaints ----------

class PriorityIn(_In):
    priority: Priority
    monitoring: bool | None = None


class ReviewIn(_In):
    review_status: Literal["under_review", "clarification_requested", "reviewed"]
    note: str = Field(min_length=5, max_length=2000)


class GroupReviewIn(_In):
    review_status: Literal["suggested", "confirmed", "dismissed"] | None = None
    priority: Priority | None = None
    exclude: list[str] | None = Field(default=None, max_length=100)  # complaint references that do not belong
    include: list[str] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def _something(self):
        if not any(getattr(self, f) is not None for f in ("review_status", "priority", "exclude", "include")):
            raise ValueError("Nothing to change.")
        return self


# ---------- tasks ----------

class SurveyIn(_In):
    objective: str = Field(min_length=5, max_length=1000)
    questions: list[Annotated[str, Field(min_length=3, max_length=300)]] = Field(min_length=1, max_length=15)
    evidence_required: bool = False


class RelatedIn(_In):
    kind: Literal["complaint", "idea", "issue", "group"]
    ref: str = Field(min_length=1, max_length=20)


class TaskIn(_In):
    request_type: TaskType
    title: str = Field(min_length=5, max_length=200)
    instructions: str = Field(min_length=10, max_length=5000)
    recipient: str = Field(pattern=r"^(office|corporator|department):[A-Za-z0-9_-]{2,60}$")
    priority: Priority = "normal"
    due_date: date | None = None
    ward: Ward | None = None
    notes: str | None = Field(default=None, max_length=2000)
    related: RelatedIn | None = None
    survey: SurveyIn | None = None
    send: bool = True  # false = keep as a draft

    @model_validator(mode="after")
    def _survey(self):
        if (self.request_type == TaskType.WARD_SURVEY) != (self.survey is not None):
            raise ValueError("A survey request, and only a survey request, needs an objective and questions.")
        return self


class QuickRequestIn(_In):
    """One-click request about a known record: the server fills in everything that is omitted."""

    recipient: str | None = Field(default=None, pattern=r"^(office|corporator|department):[A-Za-z0-9_-]{2,60}$")
    instructions: str | None = Field(default=None, min_length=10, max_length=5000)
    due_date: date | None = None
    priority: Priority | None = None
    lang: Lang = "en"


class QuickTaskIn(QuickRequestIn):
    request_type: TaskType = TaskType.PLATFORM_TASK


class RemarksIn(_In):
    remarks: str | None = Field(default=None, max_length=2000)


class RemarksRequiredIn(_In):
    remarks: str = Field(min_length=5, max_length=2000)


class TaskPriorityIn(_In):
    """Only the Mayor's routes accept this: the recipient cannot change a task's priority."""

    priority: Priority
    remarks: str | None = Field(default=None, max_length=2000)


class ExtensionDecisionIn(_In):
    approve: bool
    due_date: date | None = None  # when approving: the new due date (default: the date that was asked for)
    remarks: str = Field(min_length=5, max_length=2000)


class SubmissionIn(_In):
    """What the Deputy Mayor sends to the Mayor about one existing record."""

    kind: Literal["observation", "recommendation", "priority_request", "feasibility_request", "clarification"]
    related: RelatedIn
    body: str = Field(min_length=10, max_length=5000)

    @model_validator(mode="after")
    def _fits(self):
        if self.kind == "feasibility_request" and self.related.kind != "idea":
            raise ValueError("A feasibility assessment is requested for an idea.")
        return self


class SubmissionRecordIn(_In):
    """One existing record: a complaint, idea, Jan Awaaz issue, recurring problem, department or fund project."""

    kind: Literal["complaint", "idea", "issue", "group", "department", "project"]
    ref: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")


class CommissionerSubmissionIn(_In):
    """What the Commissioner sends to the Mayor. It reports or asks; it approves, sanctions or changes nothing."""

    kind: Literal["observation", "recommendation", "finding", "verification_flag", "department_summary", "escalation", "clarification"]
    related: SubmissionRecordIn
    body: str = Field(min_length=10, max_length=5000)

    @model_validator(mode="after")
    def _fits(self):
        if self.kind == "verification_flag" and self.related.kind != "project":
            raise ValueError("A verification flag is raised on a fund project record.")
        if self.kind == "department_summary" and self.related.kind != "department":
            raise ValueError("A performance summary is about a department.")
        return self


class SubmissionReviewIn(_In):
    reply: str = Field(min_length=5, max_length=2000)

# ---------- ideas ----------

class LinkIn(_In):
    problem: RelatedIn
    note: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def _not_idea(self):
        if self.problem.kind == "idea":
            raise ValueError("An idea is linked to a complaint, a recurring problem or a Jan Awaaz issue.")
        return self


class ConsiderIn(_In):
    for_consideration: bool
    note: str | None = Field(default=None, max_length=1000)


# ---------- announcements ----------

class AnnouncementIn(_In):
    title: str = Field(min_length=5, max_length=150)
    message: str = Field(min_length=10, max_length=5000)
    type: Literal[ANNOUNCEMENT_TYPES]  # type: ignore[valid-type]
    priority: Literal["important", "urgent"]
    audience: Literal[AUDIENCES]  # type: ignore[valid-type]
    wards: list[Ward] | None = Field(default=None, min_length=1, max_length=30)  # null = citywide
    citizen_display: bool = False
    publish_at: datetime | None = None
    expires_at: datetime | None = None


class AnnouncementPatch(_In):
    title: str | None = Field(default=None, min_length=5, max_length=150)
    message: str | None = Field(default=None, min_length=10, max_length=5000)
    type: Literal[ANNOUNCEMENT_TYPES] | None = None  # type: ignore[valid-type]
    priority: Literal["important", "urgent"] | None = None
    audience: Literal[AUDIENCES] | None = None  # type: ignore[valid-type]
    wards: list[Ward] | None = Field(default=None, min_length=1, max_length=30)
    citizen_display: bool | None = None
    publish_at: datetime | None = None
    expires_at: datetime | None = None
