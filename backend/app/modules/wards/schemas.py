from pydantic import BaseModel, ConfigDict


class WardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    number: int
    name_en: str
    name_mr: str


class RepresentativeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    code: str
    kind: str
    ward_number: int | None
    seat: str | None
    seat_mr: str | None
    name_en: str
    name_mr: str
    photo_path: str | None


class OfficeOut(BaseModel):
    code: str
    title_en: str
    title_mr: str
    holder_code: str | None
    holder_display_en: str | None
    holder_display_mr: str | None
