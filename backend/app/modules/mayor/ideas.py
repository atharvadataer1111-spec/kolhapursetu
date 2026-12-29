"""Idea Bank Command Centre and problem–idea mapping.

Suggestions are computed and explained on request, never stored and never confirmed automatically.
Linking an idea, or marking it for consideration, does not change the idea's own status: an acceptance
is recorded only in the Idea Bank, with an official reference."""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.security import normalise_reference_query
from app.modules.complaints.models import Complaint
from app.modules.ideas import service as ideas
from app.modules.ideas.models import Idea, IdeaStatus
from app.modules.jan_awaaz.models import CLOSED_VERIFICATION, CivicIssue
from app.modules.mayor import tasks
from app.modules.mayor.common import now
from app.modules.mayor.complaints import OPEN, list_groups
from app.modules.mayor.models import IdeaMark, IdeaProblemLink, PlatformTask, ProblemGroup
from app.modules.mayor.profiles import Actor, audit
from app.modules.mayor.schemas import RelatedIn
from app.modules.mayor.similarity import Described, jaccard

# Idea category -> the complaint / Jan Awaaz categories it can plausibly address.
RELATED_CATEGORIES: dict[str, frozenset[str]] = {
    "roads_infrastructure": frozenset({"roads", "traffic_infrastructure", "public_facilities", "roads_potholes", "traffic_road_safety", "infrastructure_facilities"}),
    "public_transport": frozenset({"traffic_infrastructure", "public_transport", "traffic_road_safety"}),
    "water_conservation": frozenset({"water_supply", "drainage", "drainage_sewage"}),
    "waste_management": frozenset({"garbage_sanitation", "garbage_management", "public_sanitation"}),
    "environment_cleanliness": frozenset({"garbage_sanitation", "drainage", "garbage_management", "public_sanitation", "environment", "drainage_sewage"}),
    "parks_public_spaces": frozenset({"public_facilities", "parks_public_spaces", "encroachment_public_spaces"}),
    "public_health": frozenset({"public_health", "public_sanitation"}),
    "heritage_tourism": frozenset({"heritage_tourism"}),
}
MIN_SCORE = 40
LINK_COLUMN = {"complaint": "complaint_id", "group": "group_id", "issue": "issue_id"}


def score(idea: Idea, idea_words: Described, category: str, ward: int | None, words: Described) -> tuple[int, list[dict]]:
    """0–100 with the reasons, so a reviewer can judge the suggestion. Category or wording must
    support it: being in the same prabhag alone never makes a match."""
    points, reasons = 0, []
    if category in RELATED_CATEGORIES.get(idea.category, frozenset()):
        points += 40
        reasons.append({"code": "category"})
    shared = sorted(idea_words.text & words.text)
    if len(shared) >= 2:
        points += min(30, 8 * len(shared)) + round(10 * jaccard(idea_words.text, words.text))
        reasons.append({"code": "words", "words": shared[:6]})
    if not points:
        return 0, []
    if ward is not None and idea.ward_number == ward:
        points += 15
        reasons.append({"code": "prabhag"})
    place = sorted(idea_words.place & words.place)
    if place:
        points += 10
        reasons.append({"code": "location", "words": place[:4]})
    return min(100, points), reasons


def _words(i: Idea) -> Described:
    return Described.of(i.title, f"{i.description} {i.expected_benefit}", i.location or "")


def _published():
    return select(Idea).where(Idea.is_published.is_(True))


def row_out(i: Idea, mark: IdeaMark | None = None, links: int = 0) -> dict:
    s = ideas.to_summary(i, None, set())
    return {**s.model_dump(exclude={"supported_by_me", "is_mine"}), "for_consideration": bool(mark and mark.for_consideration), "link_count": links}


def _rows(db: Session, rows: list[Idea]) -> list[dict]:
    ids = [i.id for i in rows]
    marks = {m.idea_id: m for m in db.scalars(select(IdeaMark).where(IdeaMark.idea_id.in_(ids)))} if ids else {}
    links = dict(db.execute(select(IdeaProblemLink.idea_id, func.count()).where(IdeaProblemLink.idea_id.in_(ids), IdeaProblemLink.removed_at.is_(None))
                            .group_by(IdeaProblemLink.idea_id)).all()) if ids else {}
    return [row_out(i, marks.get(i.id), links.get(i.id, 0)) for i in rows]


def list_ideas(db: Session, *, q: str | None, category: str | None, ward: int | None, status: str | None, considered: bool, sort: str, limit: int,
               offset: int) -> dict:
    found = _published()
    if q and q.strip():
        term, norm = q.strip(), normalise_reference_query(q)
        conds = [Idea.title.icontains(term, autoescape=True), Idea.description.icontains(term, autoescape=True)]
        if len(norm) >= 3:
            conds.append(func.replace(Idea.reference, "-", "").contains(norm, autoescape=True))
        found = found.where(or_(*conds))
    if category:
        found = found.where(Idea.category == category)
    if ward:
        found = found.where(Idea.ward_number == ward)
    if considered:
        found = found.where(Idea.id.in_(select(IdeaMark.idea_id).where(IdeaMark.for_consideration.is_(True))))
    sub = found.subquery()
    counts = {s.value: 0 for s in IdeaStatus} | dict(db.execute(select(sub.c.status, func.count()).group_by(sub.c.status)).all())
    counts["all"] = sum(counts.values())
    if status:
        found = found.where(Idea.status == status)
    total = db.scalar(select(func.count()).select_from(found.subquery()))
    order = (Idea.support_count.desc(), Idea.created_at.desc()) if sort == "supported" else (Idea.created_at.desc(),)
    rows = list(db.scalars(found.options(selectinload(Idea.attachments)).order_by(*order, Idea.id).limit(limit).offset(offset)))
    return {"items": _rows(db, rows), "total": total, "counts": counts}


def get(db: Session, reference: str) -> Idea:
    i = db.scalar(ideas._with_relations(_published().where(Idea.reference == reference.upper())))
    if i is None:
        raise api_error(404, "not_found", "Idea not found.")
    return i


def _problem_out(kind: str, row) -> dict:
    if kind == "group":
        return {"kind": "group", "ref": str(row.id), "title": row.location, "category": row.category, "ward": row.ward_number, "location": row.location,
                "status": row.review_status}
    status = row.status if kind == "complaint" else row.verification_status
    return {"kind": kind, "ref": row.reference, "title": row.title, "category": row.category, "ward": row.ward_number, "location": row.location,
            "status": status}


def _link_out(x: IdeaProblemLink) -> dict:
    kind = "complaint" if x.complaint else "group" if x.group else "issue"
    return {"id": x.id, "problem": _problem_out(kind, x.complaint or x.group or x.issue), "note": x.note, "created_at": x.created_at}


def detail(db: Session, settings: Settings, reference: str, sender: str | None = "mayor") -> dict:
    i = get(db, reference)
    full = ideas.to_detail(db, i, None)
    links = db.scalars(select(IdeaProblemLink).where(IdeaProblemLink.idea_id == i.id, IdeaProblemLink.removed_at.is_(None)).order_by(IdeaProblemLink.id)).all()
    found = select(PlatformTask).where(PlatformTask.idea_id == i.id)
    found = found if sender is None else found.where(tasks.by_sender(sender))
    related = db.scalars(tasks.loaded(found).order_by(PlatformTask.created_at.desc())).unique()
    mark = db.get(IdeaMark, i.id)
    return {
        **row_out(i, mark, len(links)), "description": i.description, "expected_benefit": i.expected_benefit, "location": i.location,
        # The Idea Bank promises authors that their name is not shown, so there is no public name to give.
        "author_display": None, "consideration_note": mark.note if mark else None,
        **full.model_dump(include={"attachments", "history"}), "links": [_link_out(x) for x in links], "tasks": [tasks.row_out(t) for t in related],
        "suggestions": problems_for(db, settings, i, {_linked(x) for x in links}),
    }


def _linked(x: IdeaProblemLink) -> tuple:
    return ("complaint", x.complaint_id) if x.complaint_id else ("group", x.group_id) if x.group_id else ("issue", x.issue_id)


# ---------- suggestions ----------

def problems_for(db: Session, settings: Settings, idea: Idea, linked: set, limit: int = 8) -> list[dict]:
    """Open complaints, recurring problems and Jan Awaaz issues this idea might address."""
    mine = _words(idea)
    out = []
    groups = {g.id: g for g in db.scalars(select(ProblemGroup))}
    for g in list_groups(db, settings):
        row = groups[g["id"]]
        text = " ".join(f"{m.complaint.title} {m.complaint.description}" for m in row.members if not m.excluded)
        out.append(("group", row, *score(idea, mine, row.category, row.ward_number, Described.of("", text, row.location))))
    for c in db.scalars(select(Complaint).where(Complaint.status.in_(OPEN)).order_by(Complaint.created_at.desc()).limit(500)):
        out.append(("complaint", c, *score(idea, mine, c.category, c.ward_number, Described.of(c.title, c.description, c.location))))
    for i in db.scalars(select(CivicIssue).where(CivicIssue.verification_status.not_in(tuple(CLOSED_VERIFICATION))).order_by(CivicIssue.created_at.desc()).limit(300)):
        out.append(("issue", i, *score(idea, mine, i.category, i.ward_number, Described.of(i.title, i.description, i.location))))
    out = [x for x in out if x[2] >= MIN_SCORE and (x[0], x[1].id) not in linked]
    rank = {"group": 0, "issue": 1, "complaint": 2}
    out.sort(key=lambda x: (-x[2], rank[x[0]]))
    return [{"problem": _problem_out(k, row), "score": s, "reasons": why} for k, row, s, why in out[:limit]]


def problem_row(db: Session, p: RelatedIn):
    if p.kind == "complaint":
        row = db.scalar(select(Complaint).where(Complaint.reference == p.ref.upper()))
    elif p.kind == "issue":
        row = db.scalar(select(CivicIssue).where(CivicIssue.reference == p.ref.upper()))
    else:
        row = db.get(ProblemGroup, int(p.ref)) if p.ref.isdigit() and len(p.ref) < 10 else None
    if row is None:
        raise api_error(422, "related_unknown", "The related record was not found.")
    return row


def ideas_for(db: Session, p: RelatedIn, limit: int = 8) -> dict:
    """Published ideas that might address one problem."""
    row = problem_row(db, p)
    if p.kind == "group":
        words = Described.of("", " ".join(f"{m.complaint.title} {m.complaint.description}" for m in row.members if not m.excluded), row.location)
    else:
        words = Described.of(row.title, row.description, row.location)
    linked = set(db.scalars(select(IdeaProblemLink.idea_id).where(getattr(IdeaProblemLink, LINK_COLUMN[p.kind]) == row.id, IdeaProblemLink.removed_at.is_(None))))
    found = []
    for i in db.scalars(_published().where(Idea.status != IdeaStatus.NOT_ACCEPTED).options(selectinload(Idea.attachments))):
        s, why = score(i, _words(i), row.category, row.ward_number, words)
        if s >= MIN_SCORE and i.id not in linked:
            found.append((s, i, why))
    found.sort(key=lambda x: (-x[0], -x[1].support_count))
    return {"problem": _problem_out(p.kind, row), "ideas": [{"idea": row_out(i), "score": s, "reasons": why} for s, i, why in found[:limit]]}


# ---------- actions ----------

def link(db: Session, settings: Settings, actor: Actor, reference: str, problem: RelatedIn, note: str | None) -> dict:
    i = get(db, reference)
    row = problem_row(db, problem)
    column = LINK_COLUMN[problem.kind]
    db.scalar(select(Idea.id).where(Idea.id == i.id).with_for_update())
    if db.scalar(select(IdeaProblemLink.id).where(IdeaProblemLink.idea_id == i.id, getattr(IdeaProblemLink, column) == row.id,
                                                  IdeaProblemLink.removed_at.is_(None))) is not None:
        raise api_error(409, "already_linked", "This idea is already linked to that problem.")
    db.add(IdeaProblemLink(idea_id=i.id, note=note or None, created_by_id=actor.user.id, **{column: row.id}))
    audit(db, actor, "idea_linked", "idea", i.reference, after={**problem.model_dump(), "note": note})
    db.commit()
    db.expire_all()
    return detail(db, settings, reference)


def unlink(db: Session, settings: Settings, actor: Actor, reference: str, link_id: int) -> dict:
    i = get(db, reference)
    x = db.scalar(select(IdeaProblemLink).where(IdeaProblemLink.id == link_id, IdeaProblemLink.idea_id == i.id, IdeaProblemLink.removed_at.is_(None))
                  .with_for_update())
    if x is None:
        raise api_error(404, "not_found", "Link not found.")
    x.removed_at = now()
    audit(db, actor, "idea_unlinked", "idea", i.reference, before={"link_id": link_id})
    db.commit()
    db.expire_all()
    return detail(db, settings, reference)


def consider(db: Session, settings: Settings, actor: Actor, reference: str, value: bool, note: str | None) -> dict:
    i = get(db, reference)
    db.scalar(select(Idea.id).where(Idea.id == i.id).with_for_update())
    m = db.get(IdeaMark, i.id)
    before = {"for_consideration": bool(m and m.for_consideration)}
    if m is None:
        m = IdeaMark(idea_id=i.id, updated_by_id=actor.user.id)
        db.add(m)
    m.for_consideration, m.note, m.updated_by_id = value, note or None, actor.user.id
    audit(db, actor, "idea_consideration", "idea", i.reference, before=before, after={"for_consideration": value, "note": note})
    db.commit()
    db.expire_all()
    return detail(db, settings, reference)
