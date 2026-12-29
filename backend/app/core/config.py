"""Application settings, read from environment variables (prefix KS_) and backend/.env.

Nothing secret is hard-coded: the database URL must come from the environment / .env.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="KS_", env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    database_url: str
    test_database_url: str | None = None

    # One-time codes. There is no SMS gateway: with otp_demo_display the code is returned to the
    # client and shown in a clearly labelled "Demo SMS" box. Never allowed in production.
    otp_demo_display: bool = False
    otp_ttl_seconds: int = 300
    otp_max_attempts: int = 5
    otp_resend_cooldown_seconds: int = 30
    otp_max_per_hour: int = 5

    session_ttl_hours: int = 336
    cookie_name: str = "ks_session"
    cookie_secure: bool = False

    # Complaint attachments: stored outside any public web folder, served only through access checks.
    storage_dir: Path = Path("storage")
    max_upload_bytes: int = 5 * 1024 * 1024
    max_attachments: int = 3
    max_image_pixels: int = 40_000_000

    reference_data_path: Path = REPO_ROOT / "shared" / "representatives.json"

    # Fund transparency (Phase 2): official source files kept unmodified in the repository,
    # and supporting documents uploaded by an administrator (PDF or image).
    funds_sources_path: Path = BACKEND_DIR / "data" / "sources"
    max_document_bytes: int = 10 * 1024 * 1024

    # Idea Bank (Phase 3): submissions per citizen in a rolling 24 hours.
    ideas_per_day: int = 5

    # Jan Awaaz (Phase 4): new issues per citizen in a rolling 24 hours, and support/withdraw actions
    # per citizen per hour. The PDF font must cover Latin and Devanagari (Marathi); text is shaped
    # with HarfBuzz. A .ttc collection uses face 0 (regular) and 1 (bold).
    jan_awaaz_issues_per_day: int = 3
    jan_awaaz_support_actions_per_hour: int = 30
    pdf_font_path: Path = Path(r"C:\Windows\Fonts\Nirmala.ttc")

    # Mayor Command Centre. These are settings of this portal, not KMC rules or service deadlines:
    # a complaint counts as overdue when it is still open after this many days, and a recurring
    # problem needs this many matching complaints within the window.
    complaint_overdue_days: int = 30
    recurring_min_complaints: int = 3
    recurring_window_days: int = 180
    task_default_due_days: int = 7

    @property
    def mayor_path(self) -> Path:
        return self.storage_path / "mayor"

    @property
    def ideas_path(self) -> Path:
        return self.storage_path / "ideas"

    @property
    def civic_path(self) -> Path:
        return self.storage_path / "jan_awaaz"

    @property
    def funds_admin_enabled(self) -> bool:
        """Data administration is a development-only facility of this prototype."""
        return self.environment != "production"

    @property
    def funds_documents_path(self) -> Path:
        return self.storage_path / "funds"

    @model_validator(mode="after")
    def _guard_production(self) -> "Settings":
        if self.environment == "production" and self.otp_demo_display:
            raise ValueError("KS_OTP_DEMO_DISPLAY must be false in production (it bypasses SMS delivery).")
        return self

    @property
    def storage_path(self) -> Path:
        p = self.storage_dir if self.storage_dir.is_absolute() else BACKEND_DIR / self.storage_dir
        return p.resolve()

    @property
    def attachments_path(self) -> Path:
        return self.storage_path / "attachments"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
