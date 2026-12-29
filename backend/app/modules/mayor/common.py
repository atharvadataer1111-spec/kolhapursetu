"""Small helpers shared by the Mayor Command Centre services."""

from datetime import UTC, date, datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import Date, cast, func

from app.core.config import Settings
from app.core.errors import api_error
from app.modules.funds import documents
from app.modules.jan_awaaz.models import Category as CivicCategory
from app.storage import files

API = "/api/v1"
IST = timezone(timedelta(hours=5, minutes=30))  # dates in this workspace are calendar days in Kolhapur
PRIORITY_RANK = {"urgent": 0, "high": 1, "important": 2, "normal": 3}
MAX_FILES = 5
FILE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox"}

# Complaint categories -> Jan Awaaz categories, which carry the (proposed) department routing.
CIVIC_OF_COMPLAINT = {
    "roads": CivicCategory.ROADS_POTHOLES, "water_supply": CivicCategory.WATER_SUPPLY, "drainage": CivicCategory.DRAINAGE_SEWAGE,
    "garbage_sanitation": CivicCategory.GARBAGE_MANAGEMENT, "streetlights": CivicCategory.STREETLIGHTS,
    "public_health": CivicCategory.PUBLIC_HEALTH, "public_facilities": CivicCategory.INFRASTRUCTURE,
    "traffic_infrastructure": CivicCategory.TRAFFIC_ROAD_SAFETY,
}


def now() -> datetime:
    return datetime.now(UTC)


def today() -> date:
    return datetime.now(IST).date()


def local_date(column):
    """Calendar day in Kolhapur of a timestamptz column."""
    return cast(func.timezone("Asia/Kolkata", column), Date)


def days_since(ts: datetime) -> int:
    return max(0, (today() - ts.astimezone(IST).date()).days)


async def read_files(uploads: list[UploadFile], settings: Settings) -> list[tuple[bytes, str | None]]:
    uploads = [u for u in uploads if u.filename or (u.size or 0) > 0]
    if len(uploads) > MAX_FILES:
        raise api_error(422, "too_many_files", f"At most {MAX_FILES} files are allowed.", n=MAX_FILES)
    out = []
    for u in uploads:
        raw = await u.read(settings.max_document_bytes + 1)
        if len(raw) > settings.max_document_bytes:
            raise api_error(413, "document_too_large", "The file is too large.")
        out.append((raw, u.filename))
    return out


def store_all(raws: list[tuple[bytes, str | None]], settings: Settings) -> list[documents.StoredDocument]:
    """PDF or photo; photos are re-encoded (EXIF/GPS removed). All or nothing."""
    done: list[documents.StoredDocument] = []
    try:
        for raw, name in raws:
            done.append(documents.store_document(settings.mayor_path, raw, name, settings.max_document_bytes, settings.max_image_pixels))
    except Exception:
        files.remove_quietly(settings.mayor_path, [d.stored_name for d in done])
        raise
    return done


def file_response(settings: Settings, stored_name: str, content_type: str, original_name: str) -> FileResponse:
    path = documents.resolve(settings.mayor_path, stored_name)
    disposition = "inline" if content_type.startswith("image/") else "attachment"  # PDFs are always downloaded
    return FileResponse(path, media_type=content_type, headers={
        **FILE_HEADERS, "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(original_name)}", "Cache-Control": "private, no-store"})
