import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MOBILE_PATTERN = r"^[6-9]\d{9}$"


class OtpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a client-sent role/user id is rejected outright
    mobile: str = Field(pattern=MOBILE_PATTERN)
    purpose: Literal["login", "register"]
    # Registration only:
    name: str | None = Field(default=None, min_length=2, max_length=120)
    home_ward: int | None = Field(default=None, ge=1, le=99)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return " ".join(v.split()) if v else v


class OtpRequestOut(BaseModel):
    challenge_id: uuid.UUID
    expires_in: int
    resend_in: int
    # Only when KS_OTP_DEMO_DISPLAY is on (development without an SMS gateway).
    demo_code: str | None = None


class OtpVerify(BaseModel):
    model_config = ConfigDict(extra="forbid")
    challenge_id: uuid.UUID
    code: str = Field(pattern=r"^\d{6}$")


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    mobile: str
    home_ward: int | None = Field(validation_alias="home_ward_number")
    role: str
    created_at: datetime


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=120)
    home_ward: int | None = Field(default=None, ge=1, le=99)
