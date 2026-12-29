"""Who a request can be addressed to: existing office-holders, corporators and departments only.

No contact details exist in this platform, so none are shown. `has_access` says whether an authorised
account exists that can actually open and answer the request here."""

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.errors import api_error
from app.modules.jan_awaaz.models import CivicDepartment
from app.modules.mayor.common import CIVIC_OF_COMPLAINT
from app.modules.mayor.models import OFFICE_OF_PROFILE, PlatformTask, ProfileAuthorization, ProfileType
from app.modules.mayor.profiles import is_valid
from app.modules.wards.models import Office, Representative

MAYOR_OFFICE = OFFICE_OF_PROFILE[ProfileType.MAYOR]


def reachable(db: Session, settings: Settings) -> set[str]:
    """Recipient ids ("office:commissioner", "corporator:w10-d") with a valid authorised account."""
    rows = db.scalars(select(ProfileAuthorization).where(ProfileAuthorization.revoked_at.is_(None))
                      .options(joinedload(ProfileAuthorization.representative), joinedload(ProfileAuthorization.office),
                               joinedload(ProfileAuthorization.department), joinedload(ProfileAuthorization.user))).all()

    def rid(a: ProfileAuthorization) -> str:
        if a.department_id is not None:
            return f"department:{a.department.code}"
        return f"office:{a.office_code}" if a.office_code else f"corporator:{a.representative.code}"

    return {rid(a) for a in rows if a.user.is_active and is_valid(a, settings)}


def department_desks(db: Session, settings: Settings) -> dict[str, int]:
    """Department code -> number of valid desk authorisations (all demonstration access until verified)."""
    out: dict[str, int] = {}
    rows = db.scalars(select(ProfileAuthorization).where(ProfileAuthorization.revoked_at.is_(None), ProfileAuthorization.department_id.is_not(None))
                      .options(joinedload(ProfileAuthorization.department), joinedload(ProfileAuthorization.user))).all()
    for a in rows:
        if a.user.is_active and is_valid(a, settings):
            out[a.department.code] = out.get(a.department.code, 0) + 1
    return out


def _office(o: Office) -> dict:
    return {"id": f"office:{o.code}", "type": "office", "code": o.code, "name_en": o.holder_display_en or o.holder.name_en,
            "name_mr": o.holder_display_mr or o.holder.name_mr, "title_en": o.title_en, "title_mr": o.title_mr, "ward": None, "seat": None,
            "seat_mr": None, "is_verified": True}


def _corporator(r: Representative) -> dict:
    return {"id": f"corporator:{r.code}", "type": "corporator", "code": r.code, "name_en": r.name_en, "name_mr": r.name_mr, "title_en": None,
            "title_mr": None, "ward": r.ward_number, "seat": r.seat, "seat_mr": r.seat_mr, "is_verified": True}


def _department(d: CivicDepartment) -> dict:
    return {"id": f"department:{d.code}", "type": "department", "code": d.code, "name_en": d.name_en, "name_mr": d.name_mr, "title_en": None,
            "title_mr": None, "ward": None, "seat": None, "seat_mr": None, "is_verified": d.is_verified}


def directory(db: Session, settings: Settings) -> list[dict]:
    can = reachable(db, settings)
    mayor = db.get(Office, MAYOR_OFFICE)
    out = [_office(o) for o in db.scalars(select(Office).where(Office.code != MAYOR_OFFICE, Office.holder_id.is_not(None)).order_by(Office.code.desc()))
           if o.holder.is_current]
    out += [_corporator(r) for r in db.scalars(select(Representative).where(
        Representative.kind == "corporator", Representative.is_current.is_(True), Representative.id != (mayor.holder_id if mayor and mayor.holder_id else 0))
        .order_by(Representative.ward_number, Representative.seat))]
    out += [_department(d) for d in db.scalars(select(CivicDepartment).where(CivicDepartment.is_active.is_(True))
                                               .order_by(CivicDepartment.position, CivicDepartment.id))]
    return [{**r, "has_access": r["id"] in can} for r in out]


def columns_for(db: Session, recipient: str) -> dict:
    """Validated foreign keys for a recipient id sent by the browser."""
    kind, code = recipient.split(":", 1)
    if kind == "office" and code != MAYOR_OFFICE:
        o = db.get(Office, code)
        if o is not None and o.holder is not None and o.holder.is_current:
            return {"recipient_type": "office", "office_code": o.code, "representative_id": o.holder_id, "department_id": None}
    elif kind == "corporator":
        r = db.scalar(select(Representative).where(Representative.code == code, Representative.kind == "corporator", Representative.is_current.is_(True)))
        if r is not None:
            return {"recipient_type": "corporator", "office_code": None, "representative_id": r.id, "department_id": None}
    elif kind == "department":
        d = db.scalar(select(CivicDepartment).where(CivicDepartment.code == code, CivicDepartment.is_active.is_(True)))
        if d is not None:
            return {"recipient_type": "department", "office_code": None, "representative_id": None, "department_id": d.id}
    raise api_error(422, "recipient_unknown", "Unknown recipient.")


def of_task(t: PlatformTask) -> dict:
    if t.recipient_type == "office":
        o = _office(t.office)
        if t.office.holder_id != t.representative_id:  # office changed hands: keep naming the person it was sent to
            o["name_en"], o["name_mr"] = t.representative.name_en, t.representative.name_mr
        return o
    return _department(t.department) if t.recipient_type == "department" else _corporator(t.representative)


def for_complaint(db: Session, c) -> str:
    """The person the citizen addressed, unless that is the Mayor or nobody in particular: then the Commissioner."""
    if c.recipient_office_code and c.recipient_office_code != MAYOR_OFFICE:
        return f"office:{c.recipient_office_code}"
    rep = c.recipient_representative
    mayor = db.get(Office, MAYOR_OFFICE)
    if not c.recipient_office_code and rep is not None and rep.is_current and rep.kind == "corporator" and (mayor is None or rep.id != mayor.holder_id):
        return f"corporator:{rep.code}"
    return "office:commissioner"


def corporator_of_ward(db: Session, ward: int | None) -> str:
    """First seat of the prabhag (the form lets the Mayor pick another); the Commissioner when citywide."""
    if ward is not None:
        mayor = db.get(Office, MAYOR_OFFICE)
        r = db.scalars(select(Representative).where(Representative.kind == "corporator", Representative.is_current.is_(True),
                                                    Representative.ward_number == ward, Representative.id != (mayor.holder_id or 0 if mayor else 0))
                       .order_by(Representative.seat).limit(1)).first()
        if r is not None:
            return f"corporator:{r.code}"
    return "office:commissioner"


def directory_for(db: Session, settings: Settings, sender: str) -> list[dict]:
    """The recipients a sender's workspace may address (tasks.SENDER_RULES enforces the same on the server)."""
    people = directory(db, settings)
    if sender == "deputy_mayor":
        return [r for r in people if r["id"] == "office:commissioner"]
    if sender == "commissioner":
        return [r for r in people if r["type"] == "department"]
    return people


def department_for(db: Session, kind: str | None, row) -> str | None:
    """The department a record's category maps to (PROPOSED routing unless the department is verified)."""
    if row is None:
        return None
    if kind in ("complaint", "group"):
        d = departments_by_category(db).get(row.category)
        return f"department:{d['code']}" if d else None
    if kind == "issue":
        d = db.scalars(select(CivicDepartment).where(CivicDepartment.is_active.is_(True), CivicDepartment.categories.contains([row.category]))
                       .order_by(CivicDepartment.position, CivicDepartment.id)).first()
        return f"department:{d.code}" if d else None
    return None


def departments_by_category(db: Session) -> dict[str, dict]:
    """Complaint category -> first active department mapped to it (PROPOSED routing unless verified)."""
    depts = db.scalars(select(CivicDepartment).where(CivicDepartment.is_active.is_(True)).order_by(CivicDepartment.position, CivicDepartment.id)).all()
    out = {}
    for cat, civic in CIVIC_OF_COMPLAINT.items():
        d = next((x for x in depts if civic.value in x.categories), None)
        if d is not None:
            out[cat] = {"code": d.code, "name_en": d.name_en, "name_mr": d.name_mr, "is_verified": d.is_verified}
    return out
