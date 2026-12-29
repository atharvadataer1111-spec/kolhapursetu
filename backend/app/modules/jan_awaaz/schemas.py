"""Jan Awaaz request and response shapes.

Requests carry no author, status, count, threshold or recipient fields: those come from the session,
the configuration and the escalation engine. Unknown form fields are ignored; JSON bodies forbid them."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.jan_awaaz.models import DISPATCH_METHODS, Category


def _one_line(v):
    return " ".join(v.split()) if isinstance(v, str) else v


def _trim(v):
    return v.strip() if isinstance(v, str) else v


def _blank_none(v):
    v = _trim(v)
    return None if v == "" else v


class IssueCreate(BaseModel):
    """Multipart form fields (photos are separate parts)."""

    title: str = Field(min_length=10, max_length=120)
    description: str = Field(min_length=40, max_length=5000)
    category: Category
    scope: Literal["prabhag", "citywide"] = "prabhag"
    ward: int | None = Field(default=None, ge=1, le=99)
    location: str = Field(min_length=3, max_length=200)
    location_details: str | None = Field(default=None, max_length=500)
    community_impact: str = Field(min_length=20, max_length=2000)
    requested_action: str = Field(min_length=20, max_length=2000)
    supporting_info: str | None = Field(default=None, max_length=2000)

    @field_validator("title", "location", "location_details", mode="before")
    @classmethod
    def _single(cls, v):
        return _one_line(v)

    @field_validator("description", "community_impact", "requested_action", mode="before")
    @classmethod
    def _trimmed(cls, v):
        return _trim(v)

    @field_validator("ward", "location_details", "supporting_info", mode="before")
    @classmethod
    def _blank(cls, v):
        return _blank_none(v)

    @model_validator(mode="after")
    def _scope(self):
        if self.scope == "prabhag" and self.ward is None:
            raise ValueError("Choose the affected prabhag, or mark the issue as citywide.")
        if self.scope == "citywide":
            self.ward = None
        # Refuse text that is only punctuation/digits (e.g. "..........") presented as an issue.
        for name in ("title", "description", "community_impact", "requested_action"):
            if sum(ch.isalpha() for ch in getattr(self, name)) < 5:
                raise ValueError(f"{name} must contain words")
        return self


class AttachmentOut(BaseModel):
    id: str
    content_type: str
    width: int
    height: int
    url: str


class IssueSummary(BaseModel):
    reference: str
    title: str
    summary: str
    category: str
    scope: str
    ward: int | None
    location: str
    created_at: datetime
    support_count: int
    threshold_required: int
    remaining: int
    progress_percent: int
    support_status: str
    verification_status: str
    priority: str
    stage: str
    dispatch_status: str | None
    photo_url: str | None
    supported_by_me: bool
    is_mine: bool
    is_published: bool


class HistoryOut(BaseModel):
    event: str
    from_value: str | None
    to_value: str | None
    actor_role: str
    reason: str | None
    data: dict | None
    created_at: datetime


class RecipientOut(BaseModel):
    position: int
    recipient_type: str
    identifier: str
    name_en: str | None
    name_mr: str | None
    designation_en: str
    designation_mr: str
    ward: int | None
    seat: str | None
    reasons: list[str]
    is_verified: bool
    source_note: str | None


class DispatchOut(BaseModel):
    kind: str
    attempt: int
    method: str
    occurred_on: date
    reference: str
    recipient_positions: list[int] | None
    created_at: datetime


class ResponseOut(BaseModel):
    kind: str
    attempt: int
    received_on: date
    from_office: str
    official_reference: str
    summary: str
    created_at: datetime


class EscalationOut(BaseModel):
    dispatch_status: str
    attempt: int
    threshold_reached_at: datetime
    support_at_threshold: int
    recipients: list[RecipientOut]
    recipient_notes: list[dict]
    representation_version: int
    representation_kind: str
    representation_generated_at: datetime
    dispatch_records: list[DispatchOut]
    responses: list[ResponseOut]


class IssueDetail(IssueSummary):
    description: str
    location_details: str | None
    community_impact: str
    requested_action: str
    supporting_info: str | None
    updated_at: datetime
    threshold_reached_at: datetime | None
    support_at_threshold: int | None
    attachments: list[AttachmentOut]
    history: list[HistoryOut]
    escalation: EscalationOut | None
    duplicate_of: str | None
    can_support: bool
    can_provide_info: bool
    support_closed: bool


class IssueList(BaseModel):
    items: list[IssueSummary]
    total: int
    counts: dict[str, int]  # per category for the current search/filters ("all" included)


class SupportState(BaseModel):
    reference: str
    supported: bool
    support_count: int
    threshold_required: int
    support_status: str
    threshold_reached: bool


class Stats(BaseModel):
    total_issues: int
    unique_supporters: int
    gaining_support: int
    threshold_reached: int
    verified: int
    under_action_or_resolved: int


class Overview(BaseModel):
    stats: Stats
    featured: list[IssueSummary]


class ThresholdPreview(BaseModel):
    category: str
    scope: str
    ward: int | None
    required_supporters: int


class InformationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    information: str = Field(min_length=20, max_length=2000)

    @field_validator("information", mode="before")
    @classmethod
    def _t(cls, v):
        return _trim(v)


class NotificationOut(BaseModel):
    id: int
    kind: str
    key: str
    params: dict | None
    reference: str
    title: str
    created_at: datetime
    read: bool


class MyActivity(BaseModel):
    raised: list[IssueSummary]
    supported: list[IssueSummary]
    notifications: list[NotificationOut]
    unread: int


class MarkRead(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[int] | None = Field(default=None, max_length=200)
    all: bool = False


# ---------- administration ----------

class _Admin(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ReasonIn(_Admin):
    reason: str = Field(min_length=10, max_length=2000)


class StartReviewIn(_Admin):
    remarks: str | None = Field(default=None, max_length=2000)


class VerifyIn(_Admin):
    """Every check must be confirmed; verification is a deliberate, recorded decision."""

    location_checked: bool
    prabhag_checked: bool
    duplicates_checked: bool
    content_checked: bool
    support_integrity_checked: bool
    remarks: str | None = Field(default=None, max_length=2000)


class DuplicateIn(_Admin):
    original_reference: str = Field(min_length=3, max_length=20, pattern=r"^[A-Za-z0-9-]+$")
    reason: str = Field(min_length=10, max_length=2000)


class IssueThresholdIn(_Admin):
    required_supporters: int = Field(ge=1, le=1_000_000)
    reason: str = Field(min_length=10, max_length=2000)


class DispatchIn(_Admin):
    kind: Literal["submitted", "delivery_confirmed", "unable_to_deliver"]
    method: Literal[DISPATCH_METHODS]  # type: ignore[valid-type]
    occurred_on: date
    reference: str = Field(min_length=3, max_length=200)
    evidence_note: str = Field(min_length=10, max_length=2000)
    recipient_positions: list[int] | None = Field(default=None, max_length=200)


class ResponseIn(_Admin):
    kind: Literal["acknowledged", "action_initiated", "resolved", "returned_for_information", "declined", "other"]
    received_on: date
    from_office: str = Field(min_length=3, max_length=200)
    official_reference: str = Field(min_length=3, max_length=300)
    summary: str = Field(min_length=10, max_length=4000)


class ThresholdIn(_Admin):
    category: Category | None = None
    scope: Literal["prabhag", "citywide"]
    ward: int | None = Field(default=None, ge=1, le=99)
    required_supporters: int = Field(ge=1, le=1_000_000)
    effective_from: date | None = None
    reason: str = Field(min_length=10, max_length=2000)


class ThresholdPatch(_Admin):
    required_supporters: int | None = Field(default=None, ge=1, le=1_000_000)
    is_active: bool | None = None
    reason: str = Field(min_length=10, max_length=2000)


class ThresholdOut(BaseModel):
    id: int
    category: str | None
    scope: str
    ward: int | None
    required_supporters: int
    effective_from: date
    is_active: bool
    reason: str
    created_by: str | None
    updated_by: str | None
    created_at: datetime
    updated_at: datetime


class DepartmentIn(_Admin):
    code: str = Field(pattern=r"^[a-z0-9][a-z0-9_]{2,39}$")
    name_en: str = Field(min_length=3, max_length=200)
    name_mr: str = Field(min_length=2, max_length=200)
    categories: list[Category] = Field(min_length=1, max_length=15)
    is_verified: bool = False
    source_url: str | None = Field(default=None, max_length=500, pattern=r"^https://")
    notes: str | None = Field(default=None, max_length=2000)
    reason: str = Field(min_length=10, max_length=2000)


class DepartmentPatch(_Admin):
    name_en: str | None = Field(default=None, min_length=3, max_length=200)
    name_mr: str | None = Field(default=None, min_length=2, max_length=200)
    categories: list[Category] | None = Field(default=None, min_length=1, max_length=15)
    is_verified: bool | None = None
    source_url: str | None = Field(default=None, max_length=500, pattern=r"^https://")
    notes: str | None = Field(default=None, max_length=2000)
    is_active: bool | None = None
    reason: str = Field(min_length=10, max_length=2000)


class DepartmentOut(BaseModel):
    id: int
    code: str
    name_en: str
    name_mr: str
    categories: list[str]
    is_verified: bool
    source_url: str | None
    notes: str | None
    is_active: bool
    position: int


class AdminSummary(IssueSummary):
    threshold_reached_at: datetime | None
    below_threshold_now: bool


class AdminIssueList(BaseModel):
    items: list[AdminSummary]
    total: int


class AdminOverview(BaseModel):
    threshold_reached: int
    awaiting_verification: int
    verified: int
    awaiting_dispatch: int
    submitted: int
    delivery_confirmed: int
    acknowledged: int
    action_initiated: int
    resolved: int
    other_outcomes: int
    moderation_open: int  # below-threshold issues not yet reviewed (moderation can still act)


class AdminHistoryOut(HistoryOut):
    actor_name: str | None  # administrators only; citizens are never named


class SupportIntegrity(BaseModel):
    supporters: int
    support_events: int
    withdrawals: int
    supporters_in_issue_prabhag: int
    supporters_with_new_accounts: int  # accounts created within 7 days before supporting
    events_last_24h: int
    by_day: list[dict]


class DispatchAdminOut(DispatchOut):
    evidence_note: str
    recorded_by: str | None


class RepresentationVersion(BaseModel):
    version: int
    kind: str
    created_at: datetime


class AdminIssueDetail(BaseModel):
    issue: IssueDetail
    history: list[AdminHistoryOut]
    integrity: SupportIntegrity
    duplicate_candidates: list[IssueSummary]
    representations: list[RepresentationVersion]
    dispatch_records: list[DispatchAdminOut]
    allowed_dispatch_events: list[str]
    allowed_verification: list[str]
    author_home_ward: int | None
    author_account_days: int


class RepresentationOut(BaseModel):
    version: int
    kind: str
    created_at: datetime
    content: dict
    versions: list[RepresentationVersion]


class AuditOut(BaseModel):
    id: int
    entity: str
    entity_id: str
    action: str
    before: dict | None
    after: dict | None
    reason: str
    actor: str | None
    created_at: datetime
