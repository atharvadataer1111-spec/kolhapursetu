import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.complaints.models import ComplaintCategory, ComplaintStatus

RECIPIENT_PATTERN = r"^(general|mayor|deputyMayor|commissioner|w\d{2}-[a-e])$"


def _clean_line(v: str) -> str:
    return " ".join(v.split())


class ComplaintCreate(BaseModel):
    """Sent as multipart form fields (photos are separate file parts).

    There is deliberately no citizen, status or date field: those come from the session and the
    server clock. Unknown form fields (e.g. a client-sent citizen_id) are ignored, never used.
    """

    title: str = Field(min_length=5, max_length=150)
    description: str = Field(min_length=20, max_length=4000)
    category: ComplaintCategory
    ward: int = Field(ge=1, le=99)
    location: str = Field(min_length=3, max_length=200)
    # "general" (KMC grievance cell), an office code, or a corporator code like "w10-d".
    recipient: str = Field(default="general", pattern=RECIPIENT_PATTERN)

    @field_validator("title", "location", mode="before")
    @classmethod
    def _single_line(cls, v):
        return _clean_line(v) if isinstance(v, str) else v

    @field_validator("description", mode="before")
    @classmethod
    def _trim(cls, v):
        return v.strip() if isinstance(v, str) else v


class StatusChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    to_status: ComplaintStatus
    remarks: str | None = Field(default=None, max_length=1000)


class RecipientOut(BaseModel):
    kind: Literal["general", "office", "corporator"]
    code: str
    office_code: str | None = None
    name_en: str | None = None
    name_mr: str | None = None
    ward: int | None = None
    seat: str | None = None
    seat_mr: str | None = None


class AttachmentOut(BaseModel):
    id: uuid.UUID
    original_name: str
    content_type: str
    size_bytes: int
    width: int
    height: int
    url: str


class HistoryOut(BaseModel):
    from_status: ComplaintStatus | None
    to_status: ComplaintStatus
    changed_at: datetime
    # Role of whoever made the change — never their personal details.
    changed_by: Literal["citizen", "admin", "official", "system"]
    remarks: str | None


class ComplaintSummary(BaseModel):
    reference: str
    title: str
    category: ComplaintCategory
    ward: int
    status: ComplaintStatus
    created_at: datetime
    updated_at: datetime
    recipient: RecipientOut
    attachment_count: int
    is_demo: bool


class ComplaintDetail(ComplaintSummary):
    description: str
    location: str
    attachments: list[AttachmentOut]
    history: list[HistoryOut]


class ComplaintList(BaseModel):
    items: list[ComplaintSummary]
    total: int
    counts: dict[str, int]  # per status, for the citizen's own complaints ("all" included)


class ComplaintMeta(BaseModel):
    categories: list[str]
    statuses: list[str]
    max_attachments: int
    max_upload_bytes: int
    accepted_types: list[str]
