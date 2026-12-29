"""Public, read-only reference data (no personal information)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database.session import get_db
from app.modules.wards.models import Office, Representative, Ward
from app.modules.wards.schemas import OfficeOut, RepresentativeOut, WardOut

router = APIRouter(tags=["reference data"])
DB = Annotated[Session, Depends(get_db)]


@router.get("/wards", response_model=list[WardOut])
def list_wards(db: DB):
    return db.scalars(select(Ward).order_by(Ward.number)).all()


@router.get("/representatives", response_model=list[RepresentativeOut])
def list_representatives(db: DB, ward: Annotated[int | None, Query(ge=1)] = None):
    q = select(Representative).where(Representative.is_current.is_(True)).order_by(Representative.ward_number, Representative.seat)
    if ward is not None:
        q = q.where(Representative.ward_number == ward)
    return db.scalars(q).all()


@router.get("/offices", response_model=list[OfficeOut])
def list_offices(db: DB):
    rows = db.scalars(select(Office).options(selectinload(Office.holder)).order_by(Office.code)).all()
    return [
        OfficeOut(
            code=o.code, title_en=o.title_en, title_mr=o.title_mr, holder_code=o.holder.code if o.holder else None,
            holder_display_en=o.holder_display_en, holder_display_mr=o.holder_display_mr,
        )
        for o in rows
    ]
