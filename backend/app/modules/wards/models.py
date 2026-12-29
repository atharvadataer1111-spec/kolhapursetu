"""Prabhags (wards), representatives and municipal offices.

Loaded from shared/representatives.json (the single source also used by the frontend) by
`python -m app.cli sync-reference-data`. A person appears once: the Mayor and Deputy Mayor are
*offices* held by an existing corporator row, not duplicate people.
"""

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, SmallInteger, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

REPRESENTATIVE_KINDS = ("corporator", "official")


class Ward(Base):
    __tablename__ = "wards"
    __table_args__ = (CheckConstraint("number > 0", name="number_positive"),)

    number: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    name_en: Mapped[str] = mapped_column(String(60), nullable=False)
    name_mr: Mapped[str] = mapped_column(String(60), nullable=False)


class Representative(Base):
    __tablename__ = "representatives"
    __table_args__ = (
        UniqueConstraint("ward_number", "seat", name="uq_representatives_ward_seat"),
        CheckConstraint(f"kind IN {REPRESENTATIVE_KINDS}", name="kind_valid"),
        CheckConstraint("kind <> 'corporator' OR (ward_number IS NOT NULL AND seat IS NOT NULL)", name="corporator_has_seat"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Stable public code shared with the frontend, e.g. "w10-d"; "official-commissioner".
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    ward_number: Mapped[int | None] = mapped_column(ForeignKey("wards.number", ondelete="RESTRICT"), index=True)
    seat: Mapped[str | None] = mapped_column(String(1))
    seat_mr: Mapped[str | None] = mapped_column(String(4))
    name_mr: Mapped[str] = mapped_column(String(160), nullable=False)
    name_en: Mapped[str] = mapped_column(String(160), nullable=False)
    photo_path: Mapped[str | None] = mapped_column(String(200))
    photo_source: Mapped[str | None] = mapped_column(String(200))
    # Kept (not deleted) when someone leaves office, so old complaints still show who they addressed.
    is_current: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    ward: Mapped[Ward | None] = relationship()


class Office(Base):
    """Mayor, Deputy Mayor, Municipal Commissioner. Code matches the frontend leader id."""

    __tablename__ = "offices"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    title_en: Mapped[str] = mapped_column(String(80), nullable=False)
    title_mr: Mapped[str] = mapped_column(String(80), nullable=False)
    holder_id: Mapped[int | None] = mapped_column(ForeignKey("representatives.id", ondelete="SET NULL"), index=True)
    # Display name of the holder in this capacity (e.g. with "Mrs." / "Dr. … (IAS)").
    holder_display_en: Mapped[str | None] = mapped_column(String(160))
    holder_display_mr: Mapped[str | None] = mapped_column(String(160))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    holder: Mapped[Representative | None] = relationship()
