"""Reference data: load shared/representatives.json into wards / representatives / offices.

Idempotent upsert keyed on stable codes. Nobody is deleted: people no longer in the file are
marked is_current = false so complaints addressed to them keep their meaning.
"""

import json
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.wards.models import Office, Representative, Ward

COMMISSIONER_CODE = "official-commissioner"
DEVANAGARI_DIGITS = str.maketrans("0123456789", "०१२३४५६७८९")

OFFICE_TITLES = {
    "mayor": ("Mayor, Kolhapur Municipal Corporation", "महापौर, कोल्हापूर महानगरपालिका"),
    "deputyMayor": ("Deputy Mayor, Kolhapur Municipal Corporation", "उप-महापौर, कोल्हापूर महानगरपालिका"),
    "commissioner": ("Municipal Commissioner, Kolhapur Municipal Corporation", "आयुक्त, कोल्हापूर महानगरपालिका"),
}


@dataclass
class SyncResult:
    wards: int
    corporators: int
    officials: int
    offices: int
    retired: int


def load_reference_file(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    members = data["wardMembers"]
    if len({m["id"] for m in members}) != len(members):
        raise ValueError("Duplicate ward member ids in reference data")
    if len({(m["ward"], m["seat"]) for m in members}) != len(members):
        raise ValueError("Duplicate ward/seat in reference data")
    return data


def sync_reference_data(db: Session, path: Path) -> SyncResult:
    data = load_reference_file(path)
    members = data["wardMembers"]
    leaders = data["leadership"]

    # Wards
    existing_wards = {w.number: w for w in db.scalars(select(Ward))}
    for n in sorted({m["ward"] for m in members}):
        w = existing_wards.get(n) or Ward(number=n)
        w.name_en = f"Prabhag {n}"
        w.name_mr = f"प्रभाग क्र. {str(n).translate(DEVANAGARI_DIGITS)}"
        db.add(w)
    db.flush()

    reps = {r.code: r for r in db.scalars(select(Representative))}
    seen: set[str] = set()

    def upsert(code: str, **fields) -> Representative:
        r = reps.get(code) or Representative(code=code)
        for k, v in fields.items():
            setattr(r, k, v)
        r.is_current = True
        db.add(r)
        reps[code] = r
        seen.add(code)
        return r

    for m in members:
        upsert(
            m["id"], kind="corporator", ward_number=m["ward"], seat=m["seat"], seat_mr=m["seatMr"],
            name_mr=m["nameMr"], name_en=m["nameEn"], photo_path=m["photo"], photo_source=m["photoSource"],
        )

    officials = 0
    offices = {o.code: o for o in db.scalars(select(Office))}
    for leader in leaders:
        code = leader["id"]
        if code not in OFFICE_TITLES:
            raise ValueError(f"Unknown office {code!r} in reference data")
        if leader.get("wardMemberId"):
            holder = reps.get(leader["wardMemberId"])
            if holder is None:
                raise ValueError(f"{code}: ward member {leader['wardMemberId']} not found")
        else:
            # Appointed official (not an elected corporator), e.g. the Municipal Commissioner.
            holder = upsert(
                COMMISSIONER_CODE if code == "commissioner" else f"official-{code}",
                kind="official", ward_number=None, seat=None, seat_mr=None,
                name_mr=leader["nameMr"], name_en=leader["nameEn"], photo_path=leader["photo"], photo_source=leader["photoSource"],
            )
            officials += 1
        db.flush()
        o = offices.get(code) or Office(code=code)
        o.title_en, o.title_mr = OFFICE_TITLES[code]
        o.holder_id = holder.id
        o.holder_display_en = leader["nameEn"]
        o.holder_display_mr = leader["nameMr"]
        db.add(o)

    retired = 0
    for code, r in reps.items():
        if code not in seen and r.is_current:
            r.is_current = False
            retired += 1
    db.commit()
    return SyncResult(
        wards=len({m["ward"] for m in members}), corporators=len(members), officials=officials, offices=len(leaders), retired=retired
    )
