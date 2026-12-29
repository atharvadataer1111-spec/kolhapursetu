import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.ideas.models import IdeaCategory, IdeaStatus


def _single_line(v):
    return " ".join(v.split()) if isinstance(v, str) else v


def _trim(v):
    return v.strip() if isinstance(v, str) else v


class IdeaCreate(BaseModel):
    """Multipart form fields (photos are separate parts). No author, status, count or date
    fields exist: those come from the session and the server. Unknown fields are ignored."""

    title: str = Field(min_length=10, max_length=120)
    description: str = Field(min_length=40, max_length=5000)
    expected_benefit: str = Field(min_length=20, max_length=2000)
    category: IdeaCategory
    ward: int | None = Field(default=None, ge=1, le=99)  # empty = citywide
    location: str | None = Field(default=None, max_length=200)

    @field_validator("title", "location", mode="before")
    @classmethod
    def _one_line(cls, v):
        return _single_line(v)

    @field_validator("description", "expected_benefit", mode="before")
    @classmethod
    def _trimmed(cls, v):
        return _trim(v)

    @field_validator("ward", mode="before")
    @classmethod
    def _blank_ward(cls, v):
        return None if v in ("", None) else v

    @field_validator("location")
    @classmethod
    def _blank_location(cls, v):
        if v is not None and v == "":
            return None
        if v is not None and len(v) < 3:
            raise ValueError("Location must be at least 3 characters, or left empty.")
        return v


class IdeaUpdate(BaseModel):
    """Author edits while the idea is still 'submitted' (before any review)."""

    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=10, max_length=120)
    description: str | None = Field(default=None, min_length=40, max_length=5000)
    expected_benefit: str | None = Field(default=None, min_length=20, max_length=2000)
    category: IdeaCategory | None = None
    ward: int | None = Field(default=None, ge=1, le=99)
    location: str | None = Field(default=None, max_length=200)

    @field_validator("title", "location", mode="before")
    @classmethod
    def _one_line(cls, v):
        return _single_line(v)

    @field_validator("description", "expected_benefit", mode="before")
    @classmethod
    def _trimmed(cls, v):
        return _trim(v)


class StatusChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    to_status: IdeaStatus
    remarks: str | None = Field(default=None, max_length=1000)
    official_reference: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _clean(self):
        self.remarks = (self.remarks or "").strip() or None
        self.official_reference = (self.official_reference or "").strip() or None
        return self


class VisibilityChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    published: bool
    remarks: str = Field(min_length=5, max_length=1000)


class AttachmentOut(BaseModel):
    id: uuid.UUID
    content_type: str
    width: int
    height: int
    url: str


class HistoryOut(BaseModel):
    action: Literal["created", "status", "edited", "unpublished", "republished"]
    from_status: IdeaStatus | None
    to_status: IdeaStatus
    changed_at: datetime
    # Role only — never a person's name or number.
    changed_by: Literal["author", "admin", "system"]
    remarks: str | None
    official_reference: str | None


class IdeaSummary(BaseModel):
    reference: str
    title: str
    summary: str
    category: IdeaCategory
    ward: int | None
    status: IdeaStatus
    support_count: int
    created_at: datetime
    photo_url: str | None
    supported_by_me: bool
    is_mine: bool
    is_published: bool
    is_demo: bool


class IdeaDetail(IdeaSummary):
    description: str
    expected_benefit: str
    location: str | None
    updated_at: datetime
    attachments: list[AttachmentOut]
    history: list[HistoryOut]
    can_edit: bool
    can_support: bool


class IdeaList(BaseModel):
    items: list[IdeaSummary]
    total: int
    counts: dict[str, int]  # per category for the current search and prabhag ("all" included)


class SupportState(BaseModel):
    reference: str
    supported: bool
    support_count: int


class IdeaMeta(BaseModel):
    categories: list[str]
    statuses: list[str]
    official_decision_statuses: list[str]
    max_attachments: int
    max_upload_bytes: int
    accepted_types: list[str]
    ideas_per_day: int
