"""Complaint photo storage (development: local disk, outside any public web folder).

Every upload is decoded with Pillow and RE-ENCODED, which
  - proves it really is a JPEG/PNG/WebP image (the extension and Content-Type are ignored),
  - strips EXIF/GPS and other metadata (citizens' location privacy),
  - neutralises polyglot files (image + script) — nothing uploaded is ever stored or served verbatim.
Files get random names, are written with exclusive-create, and are only served by the API after
an access check, as attachments with nosniff and a sandbox CSP. Nothing here executes them.
"""

import hashlib
import io
import re
import unicodedata
import uuid
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.errors import api_error

FORMATS = {"JPEG": ("image/jpeg", ".jpg"), "PNG": ("image/png", ".png"), "WEBP": ("image/webp", ".webp")}
STORED_NAME_RE = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp)$")


@dataclass
class ProcessedImage:
    data: bytes
    content_type: str
    extension: str
    width: int
    height: int
    original_name: str


def safe_display_name(name: str | None, fallback_ext: str) -> str:
    """The citizen's file name, for display only: no path, no control characters, limited length."""
    base = (name or "").replace("\\", "/").rsplit("/", 1)[-1]
    base = unicodedata.normalize("NFC", base)
    base = "".join(ch for ch in base if ch.isprintable() and ch not in '<>:"|?*')
    base = re.sub(r"\s+", " ", base).strip(" .")
    if not base:
        base = f"photo{fallback_ext}"
    return base[:100]


def process_image(raw: bytes, original_name: str | None, max_pixels: int) -> ProcessedImage:
    Image.MAX_IMAGE_PIXELS = max_pixels  # decompression-bomb guard
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            fmt = probe.format
            probe.verify()
        if fmt not in FORMATS:
            raise api_error(422, "attachment_type", "Only JPEG, PNG or WebP photos are allowed.", file=safe_display_name(original_name, ""))
        with Image.open(io.BytesIO(raw)) as img:
            img.load()
            img = ImageOps.exif_transpose(img)  # keep the visible orientation; EXIF itself is dropped
            out = io.BytesIO()
            if fmt == "JPEG":
                img.convert("RGB").save(out, "JPEG", quality=85, optimize=True)
            elif fmt == "PNG":
                keep = img if img.mode in ("RGB", "RGBA", "L", "LA", "P") else img.convert("RGBA")
                keep.save(out, "PNG", optimize=True)
            else:
                img.save(out, "WEBP", quality=85)
            width, height = img.size
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError, ValueError) as exc:
        if isinstance(exc, Image.DecompressionBombError):
            raise api_error(422, "attachment_too_large_image", "The photo's dimensions are too large.") from exc
        raise api_error(422, "attachment_type", "Only JPEG, PNG or WebP photos are allowed.", file=safe_display_name(original_name, "")) from exc
    content_type, ext = FORMATS[fmt]
    return ProcessedImage(out.getvalue(), content_type, ext, width, height, safe_display_name(original_name, ext))


def store(directory: Path, image: ProcessedImage) -> tuple[str, str]:
    """Write to a new random file name. Returns (stored_name, sha256)."""
    directory.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{image.extension}"
    with open(directory / stored_name, "xb") as fh:  # exclusive create: never overwrite
        fh.write(image.data)
    return stored_name, hashlib.sha256(image.data).hexdigest()


def resolve(directory: Path, stored_name: str) -> Path:
    """Path of a stored file; refuses anything that is not one of our generated names."""
    if not STORED_NAME_RE.fullmatch(stored_name):
        raise api_error(404, "not_found", "Attachment not found.")
    path = (directory / stored_name).resolve()
    if path.parent != directory.resolve() or not path.is_file():
        raise api_error(404, "not_found", "Attachment not found.")
    return path


def remove_quietly(directory: Path, stored_names: list[str]) -> None:
    for n in stored_names:
        try:
            (directory / n).unlink(missing_ok=True)
        except OSError:
            pass
