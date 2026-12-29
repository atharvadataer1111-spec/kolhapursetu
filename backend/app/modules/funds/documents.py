"""Supporting documents for projects: PDF (checked, stored as-is, always downloaded) or images
(re-encoded through the complaint photo pipeline, which strips EXIF/GPS). Random file names,
exclusive create, served only through the API with nosniff and a sandbox CSP."""

import hashlib
import io
import re
import uuid
from dataclasses import dataclass
from pathlib import Path

from app.core.errors import api_error
from app.storage import files

STORED_RE = re.compile(r"^[0-9a-f]{32}\.(pdf|jpg|png|webp)$")


@dataclass
class StoredDocument:
    stored_name: str
    content_type: str
    size_bytes: int
    sha256: str
    original_name: str


def _write(directory: Path, data: bytes, ext: str) -> str:
    directory.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    with open(directory / name, "xb") as fh:
        fh.write(data)
    return name


def store_document(directory: Path, raw: bytes, filename: str | None, max_bytes: int, max_pixels: int) -> StoredDocument:
    if not raw:
        raise api_error(422, "document_empty", "The file is empty.")
    if len(raw) > max_bytes:
        raise api_error(413, "document_too_large", f"Documents must be at most {max_bytes // (1024 * 1024)} MB.")
    if raw.startswith(b"%PDF-"):
        if b"%%EOF" not in raw[-2048:]:
            raise api_error(422, "document_type", "The PDF file is incomplete or damaged.")
        name = _write(directory, raw, ".pdf")
        return StoredDocument(name, "application/pdf", len(raw), hashlib.sha256(raw).hexdigest(), files.safe_display_name(filename, ".pdf"))
    try:
        img = files.process_image(raw, filename, max_pixels)
    except Exception as exc:  # HTTPException from process_image → our own error code
        raise api_error(422, "document_type", "Only PDF, JPEG, PNG or WebP files are accepted.") from exc
    name = _write(directory, img.data, img.extension)
    return StoredDocument(name, img.content_type, len(img.data), hashlib.sha256(img.data).hexdigest(), img.original_name)


def resolve(directory: Path, stored_name: str) -> Path:
    if not STORED_RE.fullmatch(stored_name):
        raise api_error(404, "not_found", "Document not found.")
    path = (directory / stored_name).resolve()
    if path.parent != directory.resolve() or not path.is_file():
        raise api_error(404, "not_found", "Document not found.")
    return path


def demo_placeholder_png(title: str) -> bytes:
    """A plainly labelled placeholder image for demo records (never presented as a real document)."""
    from PIL import Image, ImageDraw

    img = Image.new("RGB", (800, 500), (255, 241, 229))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, 799, 499), outline=(245, 130, 32), width=12)
    d.rectangle((40, 40, 760, 120), fill=(176, 78, 12))
    d.text((60, 62), "DEMO DATA - NOT A REAL KMC DOCUMENT", fill=(255, 255, 255), font_size=34)
    d.text((60, 180), "Kolhapur Setu demonstration placeholder", fill=(41, 41, 41), font_size=28)
    d.text((60, 240), title[:60], fill=(41, 41, 41), font_size=24)
    out = io.BytesIO()
    img.save(out, "PNG", optimize=True)
    return out.getvalue()
