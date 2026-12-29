"""Announcements prepared in the Mayor's workspace.

They are shown inside Kolhapur Setu only: to the official profiles they address and, after a separate
explicit authorisation, on the public Notices page. No SMS, email or other distribution exists."""

from datetime import datetime

from sqlalchemy import Select, and_, case, or_, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import api_error
from app.modules.mayor import notifications
from app.modules.mayor.common import API, now, store_all
from app.modules.mayor.models import Announcement, ProfileType
from app.modules.mayor.profiles import Actor, audit
from app.modules.mayor.schemas import AnnouncementIn, AnnouncementPatch
from app.modules.wards.models import Ward

FIELDS = ("title", "message", "type", "priority", "audience", "wards", "citizen_display", "publish_at", "expires_at")


def state(a: Announcement) -> str:
    """draft / scheduled / active / expired / archived: expiry happens by itself, by the clock."""
    if a.status != "published":
        return a.status
    t = now()
    if a.expires_at is not None and a.expires_at <= t:
        return "expired"
    return "scheduled" if a.publish_at > t else "active"


def active():
    t = now()
    return and_(Announcement.status == "published", Announcement.publish_at <= t, or_(Announcement.expires_at.is_(None), Announcement.expires_at > t))


def ordered(q: Select) -> Select:
    return q.order_by(case((Announcement.priority == "urgent", 0), else_=1), Announcement.publish_at.desc().nulls_first(), Announcement.id.desc())


def out(a: Announcement, area: str = "mayor") -> dict:
    prefix = {"mayor": f"{API}/mayor/announcements", "workspace": f"{API}/workspace/announcements", "deputy-mayor": f"{API}/deputy-mayor/announcements", "public": f"{API}/announcements"}[area]
    d = {"id": a.id, "title": a.title, "message": a.message, "type": a.type, "priority": a.priority, "audience": a.audience, "wards": a.wards,
         "publish_at": a.publish_at, "expires_at": a.expires_at, "is_demo": a.is_demo,
         "attachment": {"name": a.file_original_name, "content_type": a.file_content_type, "url": f"{prefix}/{a.id}/attachment"} if a.file_stored_name else None}
    if area == "mayor":
        d.update(state=state(a), citizen_display=a.citizen_display, created_at=a.created_at, updated_at=a.updated_at)
    return d


def get(db: Session, announcement_id: int, *, lock: bool = False) -> Announcement:
    q = select(Announcement).where(Announcement.id == announcement_id)
    a = db.scalar(q.with_for_update() if lock else q)
    if a is None:
        raise api_error(404, "not_found", "Announcement not found.")
    return a


def list_all(db: Session) -> list[dict]:
    return [out(a) for a in db.scalars(ordered(select(Announcement)).limit(300))]


def for_mayor_home(db: Session) -> list[dict]:
    return [out(a) for a in db.scalars(ordered(select(Announcement).where(active())).limit(20))]


def _for_profile(actor: Actor):
    audiences = ("nagarsevaks", "everyone") if actor.type == ProfileType.NAGARSEVAK else ("officers", "everyone")
    cond = and_(active(), Announcement.audience.in_(audiences))
    if actor.type == ProfileType.NAGARSEVAK:
        cond = and_(cond, or_(Announcement.wards.is_(None), Announcement.wards.contains([actor.auth.representative.ward_number])))
    return cond


def for_profile(db: Session, actor: Actor, area: str = "workspace") -> list[dict]:
    return [out(a, area) for a in db.scalars(ordered(select(Announcement).where(_for_profile(actor))).limit(20))]


def _public():
    return and_(active(), Announcement.citizen_display.is_(True), Announcement.audience.in_(("citizens", "everyone")))


def for_citizens(db: Session) -> list[dict]:
    return [out(a, "public") for a in db.scalars(ordered(select(Announcement).where(_public())).limit(20))]


def visible(db: Session, announcement_id: int, actor: Actor | None) -> Announcement:
    """For the attachment of an announcement this reader may see."""
    a = db.scalar(select(Announcement).where(Announcement.id == announcement_id, _for_profile(actor) if actor else _public()))
    if a is None:
        raise api_error(404, "not_found", "Announcement not found.")
    return a


# ---------- writing ----------

def _check(db: Session, a: Announcement) -> None:
    if a.wards is not None:
        a.wards = sorted(set(a.wards))
        known = set(db.scalars(select(Ward.number).where(Ward.number.in_(a.wards))))
        missing = [w for w in a.wards if w not in known]
        if missing:
            raise api_error(422, "ward_unknown", f"Prabhag {missing[0]} does not exist.")
    if a.citizen_display and a.audience not in ("citizens", "everyone"):
        raise api_error(422, "citizen_audience", "Only an announcement for citizens or everyone can be shown on citizen pages.")
    for d in (a.publish_at, a.expires_at):
        if d is not None and d.tzinfo is None:
            raise api_error(422, "date_invalid", "Dates need a time zone.")
    if a.expires_at is not None and a.expires_at <= (a.publish_at or now()):
        raise api_error(422, "expiry_before_publication", "The expiry must be after the publication date.")


def _snapshot(a: Announcement) -> dict:
    return {f: v.isoformat() if isinstance(v := getattr(a, f), datetime) else v for f in FIELDS}


def create(db: Session, actor: Actor, body: AnnouncementIn) -> dict:
    a = Announcement(**body.model_dump(), status="draft", is_demo=actor.auth.is_demo, created_by_id=actor.user.id)
    _check(db, a)
    db.add(a)
    db.flush()
    audit(db, actor, "announcement_created", "announcement", a.id, after=_snapshot(a))
    db.commit()
    return out(a)


def update(db: Session, actor: Actor, announcement_id: int, body: AnnouncementPatch) -> dict:
    a = get(db, announcement_id, lock=True)
    if state(a) in ("archived", "expired"):
        raise api_error(409, "announcement_closed", "An expired or archived announcement can no longer be edited.")
    changes = body.model_dump(exclude_unset=True)
    for f in ("title", "message", "type", "priority", "audience", "citizen_display"):  # these cannot be cleared
        if f in changes and changes[f] is None:
            del changes[f]
    if a.status == "published" and "publish_at" in changes and state(a) == "active":
        raise api_error(409, "already_published", "The publication date of a published announcement cannot be changed.")
    before = _snapshot(a)
    for f, v in changes.items():
        setattr(a, f, v)
    if a.status == "published" and a.publish_at is None:
        a.publish_at = now()
    _check(db, a)
    after = _snapshot(a)
    changed = {f for f in FIELDS if before[f] != after[f]}
    if changed:
        audit(db, actor, "announcement_edited", "announcement", a.id, before={f: before[f] for f in changed}, after={f: after[f] for f in changed})
    db.commit()
    db.refresh(a)
    return out(a)


def publish(db: Session, actor: Actor, announcement_id: int) -> dict:
    a = get(db, announcement_id, lock=True)
    if a.status != "draft":
        raise api_error(409, "invalid_transition", "Only a draft can be published.")
    if a.publish_at is None or a.publish_at < now():
        a.publish_at = now()
    _check(db, a)
    a.status = "published"
    audit(db, actor, "announcement_published", "announcement", a.id, after={"publish_at": a.publish_at.isoformat(), "citizen_display": a.citizen_display})
    notifications.push(db, f"announcement:{a.id}:published", "announcement", "urgent" if a.priority == "urgent" else "important",
                       {"title": a.title, "event": "scheduled" if a.publish_at > now() else "published"}, "/mayor/announcements")
    db.commit()
    db.refresh(a)
    return out(a)


def expire(db: Session, actor: Actor, announcement_id: int) -> dict:
    a = get(db, announcement_id, lock=True)
    if state(a) not in ("active", "scheduled"):
        raise api_error(409, "invalid_transition", "Only a published announcement can be expired.")
    t = now()
    if a.publish_at >= t:
        a.publish_at = t.replace(microsecond=0)  # withdrawn before it appeared
    before = a.expires_at.isoformat() if a.expires_at else None
    a.expires_at = t
    audit(db, actor, "announcement_expired", "announcement", a.id, before={"expires_at": before}, after={"expires_at": t.isoformat()})
    db.commit()
    db.refresh(a)
    return out(a)


def archive(db: Session, actor: Actor, announcement_id: int) -> dict:
    a = get(db, announcement_id, lock=True)
    if a.status == "archived":
        raise api_error(409, "invalid_transition", "Already archived.")
    before = state(a)
    a.status = "archived"
    audit(db, actor, "announcement_archived", "announcement", a.id, before={"state": before}, after={"state": "archived"})
    db.commit()
    db.refresh(a)
    return out(a)


def attach(db: Session, settings: Settings, actor: Actor, announcement_id: int, raws: list) -> dict:
    """One optional file. It can be added once; a published notice is not silently swapped."""
    from app.storage import files

    a = get(db, announcement_id, lock=True)
    if a.file_stored_name is not None or state(a) in ("archived", "expired"):
        raise api_error(409, "attachment_exists", "This announcement already has an attachment or is closed.")
    if len(raws) != 1:
        raise api_error(422, "document_empty", "Choose one file.")
    d = store_all(raws, settings)[0]
    try:
        a.file_stored_name, a.file_original_name, a.file_content_type = d.stored_name, d.original_name, d.content_type
        audit(db, actor, "announcement_attachment", "announcement", a.id, after={"name": d.original_name})
        db.commit()
    except Exception:
        files.remove_quietly(settings.mayor_path, [d.stored_name])
        raise
    db.refresh(a)
    return out(a)
