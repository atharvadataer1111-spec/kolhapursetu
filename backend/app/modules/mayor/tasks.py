"""Coordination tasks: requests from a sender's workspace (Mayor, Deputy Mayor or Commissioner) and the recipients' answers.

Who may send what to whom (SENDER_RULES):
  Mayor         any office-holder, corporator or department, with the Mayor's request types
  Deputy Mayor  the Commissioner only
  Commissioner  departments only, with the departmental task categories; optionally linked to a task the
                Commissioner received (parent_task_id), whose history records the delegation
The sender of a task is fixed when it is created. Only that sender's workspace can review, return, complete,
cancel, re-prioritise or extend it; everybody else acts on it as its recipient or not at all.

A task is a "Platform Task – Coordination Request". It is not a formal municipal order, and it reaches
the recipient only inside Kolhapur Setu: no SMS, email or letter is sent.

Every transition goes through `_move`, which checks who may do it and writes the append-only history."""

from datetime import timedelta

from sqlalchemy import Select, and_, case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.config import Settings
from app.core.errors import api_error
from app.core.security import new_task_reference, normalise_reference_query
from app.modules.complaints.models import Complaint
from app.modules.ideas.models import Idea
from app.modules.jan_awaaz.models import CivicIssue
from app.modules.mayor import notifications, recipients, texts
from app.modules.mayor.common import API, PRIORITY_RANK, days_since, now, store_all, today
from app.modules.mayor.models import (
    ACTIVE_STATUSES,
    COMMISSIONER_TASK_TYPES,
    DEPUTY_TASK_TYPES,
    MAYOR_TASK_TYPES,
    MAYOR_TRANSITIONS,
    OFFICE_OF_PROFILE,
    PENDING_RESPONSE_STATUSES,
    RECIPIENT_TRANSITIONS,
    PlatformTask,
    ProfileType,
    TaskEvent,
    TaskFile,
    TaskResponse,
    TaskStatus,
    TaskType,
)
from app.modules.mayor.profiles import Actor, audit
from app.modules.mayor.schemas import RelatedIn, SurveyIn, TaskIn
from app.modules.wards.models import Ward
from app.storage import files

VIEWS = ("active", "pending", "overdue", "submitted", "completed", "drafts")
# Which recipient statuses each kind of answer leads to.
# None = the answer is recorded and the status stays as it is.
STATUS_AFTER = {"explanation": TaskStatus.RESPONSE_SUBMITTED, "completion_report": TaskStatus.RESPONSE_SUBMITTED,
                "survey_response": TaskStatus.RESPONSE_SUBMITTED, "progress_update": TaskStatus.IN_PROGRESS,
                "information_request": TaskStatus.INFO_REQUESTED, "observation": None, "extension_request": None}
FINISHED = (TaskStatus.COMPLETED, TaskStatus.CLOSED, TaskStatus.CANCELLED)
COMMISSIONER_RECIPIENT = f"office:{OFFICE_OF_PROFILE[ProfileType.COMMISSIONER]}"
# sender profile -> (request types it may use, recipient ids it may address: None = any the directory allows)
SENDER_RULES: dict[str, tuple[tuple, str | None]] = {
    ProfileType.MAYOR: (MAYOR_TASK_TYPES, None),
    ProfileType.DEPUTY_MAYOR: (DEPUTY_TASK_TYPES, COMMISSIONER_RECIPIENT),
    ProfileType.COMMISSIONER: (COMMISSIONER_TASK_TYPES, "department:"),
}
# Where each sender reads its own tasks (file links are built under it).
SENDER_AREA = {ProfileType.MAYOR: "mayor", ProfileType.DEPUTY_MAYOR: "deputy-mayor/sent", ProfileType.COMMISSIONER: "commissioner"}
NEXT_PRIORITY = {"normal": "important", "important": "high", "high": "urgent", "urgent": "urgent"}


def by_sender(profile: str):
    return PlatformTask.sender_profile == profile


def loaded(q: Select) -> Select:
    return q.options(
        joinedload(PlatformTask.office), joinedload(PlatformTask.representative), joinedload(PlatformTask.department),
        joinedload(PlatformTask.complaint), joinedload(PlatformTask.idea), joinedload(PlatformTask.issue), joinedload(PlatformTask.group),
        joinedload(PlatformTask.sender_authorization), joinedload(PlatformTask.parent),
        selectinload(PlatformTask.responses), selectinload(PlatformTask.files), selectinload(PlatformTask.children), selectinload(PlatformTask.events),
    )


def overdue():
    return and_(PlatformTask.status.in_(PENDING_RESPONSE_STATUSES), PlatformTask.due_date < today())


def is_overdue(t: PlatformTask) -> bool:
    return t.status in PENDING_RESPONSE_STATUSES and t.due_date is not None and t.due_date < today()


# ---------- output ----------

def related_out(t: PlatformTask) -> dict | None:
    if t.complaint is not None:
        c = t.complaint
        return {"kind": "complaint", "ref": c.reference, "title": c.title, "category": c.category, "status": c.status, "ward": c.ward_number}
    if t.idea is not None:
        return {"kind": "idea", "ref": t.idea.reference, "title": t.idea.title, "category": t.idea.category, "status": t.idea.status, "ward": t.idea.ward_number}
    if t.issue is not None:
        i = t.issue
        return {"kind": "issue", "ref": i.reference, "title": i.title, "category": i.category, "status": i.verification_status, "ward": i.ward_number}
    if t.group is not None:
        g = t.group
        return {"kind": "group", "ref": str(g.id), "title": g.location, "category": g.category, "status": g.review_status, "ward": g.ward_number}
    return None


def file_out(t: PlatformTask, f: TaskFile, area: str) -> dict:
    return {"id": str(f.id), "name": f.original_name, "content_type": f.content_type, "size_bytes": f.size_bytes,
            "url": f"{API}/{area}/tasks/{t.reference}/files/{f.id}"}


def sender_out(t: PlatformTask) -> dict:
    """Who sent the task: the workspace, and the office-holder it was sent as when that was recorded."""
    a = t.sender_authorization
    person = a.representative if a is not None else None
    office = a.office if a is not None else None
    return {"profile": t.sender_profile, "code": office.code if office else OFFICE_OF_PROFILE.get(ProfileType(t.sender_profile)),
            "name_en": (office.holder_display_en if office else None) or (person.name_en if person else None),
            "name_mr": (office.holder_display_mr if office else None) or (person.name_mr if person else None)}


def latest_response(t: PlatformTask) -> dict | None:
    r = t.responses[-1] if t.responses else None
    return None if r is None else {"kind": r.kind, "created_at": r.created_at}


def row_out(t: PlatformTask) -> dict:
    return {
        "reference": t.reference, "request_type": t.request_type, "title": t.title, "priority": t.priority, "status": t.status,
        "due_date": t.due_date, "overdue": is_overdue(t), "ward": t.ward_number, "recipient": recipients.of_task(t), "related": related_out(t),
        "created_at": t.created_at, "updated_at": t.updated_at, "sent_at": t.sent_at, "response_count": len(t.responses),
        "acknowledged_at": t.acknowledged_at, "file_count": len(t.files), "sender": sender_out(t), "latest_response": latest_response(t),
        "linked_tasks": len(t.children), "pending_extension": pending_extension(t) is not None,
    }


def child_out(t: PlatformTask) -> dict:
    """A linked departmental task, as the parent task's sender and recipient may see it: its progress, not its files."""
    return {"reference": t.reference, "title": t.title, "request_type": t.request_type, "status": t.status, "priority": t.priority,
            "due_date": t.due_date, "overdue": is_overdue(t), "recipient": recipients.of_task(t), "created_at": t.created_at,
            "latest_response": latest_response(t)}


def pending_extension(t: PlatformTask) -> TaskResponse | None:
    """The latest extension request the Mayor has not decided yet."""
    decided = {(e.details or {}).get("response_id") for e in t.events if e.kind == "extension"}
    return next((r for r in reversed(t.responses) if r.kind == "extension_request" and r.id not in decided), None)


def detail_out(db: Session, settings: Settings, t: PlatformTask, area: str, *, as_sender: bool | None = None) -> dict:
    """The sender's view (area "mayor" by default) sees everything; a recipient never sees the sender's private notes.
    `area` is the API area the file links are built under."""
    mayor = (area == "mayor") if as_sender is None else as_sender
    allowed = (MAYOR_TRANSITIONS if mayor else RECIPIENT_TRANSITIONS).get(TaskStatus(t.status), frozenset())
    out = row_out(t)
    out.update(
        instructions=t.instructions, survey=t.survey, finished_at=t.finished_at, allowed=sorted(allowed),
        files=[file_out(t, f, area) for f in t.files if f.response_id is None],
        responses=[{
            "id": r.id, "kind": r.kind, "body": r.body, "answers": r.answers, "expected_completion": r.expected_completion, "created_at": r.created_at,
            "profile": r.authorization.profile_type, "is_demo": r.authorization.is_demo,
            "files": [file_out(t, f, area) for f in t.files if f.response_id == r.id],
        } for r in t.responses],
        events=[{"kind": e.kind, "from_status": e.from_status, "to_status": e.to_status, "actor_profile": e.actor_profile, "remarks": e.remarks,
                 "details": e.details, "created_at": e.created_at} for e in t.events],
        recipient_has_access=recipients.of_task(t)["id"] in recipients.reachable(db, settings),
    )
    ext = pending_extension(t)
    out["pending_extension"] = None if ext is None else {"response_id": ext.id, "requested_date": ext.expected_completion, "reason": ext.body,
                                                          "created_at": ext.created_at}
    out["children"] = [child_out(c) for c in t.children if c.sent_at is not None]
    if mayor:
        out["notes"] = t.notes
        out["parent"] = None if t.parent is None else {"reference": t.parent.reference, "title": t.parent.title, "sender": sender_out(t.parent)}
    elif t.complaint is not None:
        # What the recipient needs to answer: the matter itself, never who reported it.
        c = t.complaint
        out["complaint"] = {"reference": c.reference, "title": c.title, "description": c.description, "category": c.category, "ward": c.ward_number,
                            "location": c.location, "status": c.status, "created_at": c.created_at,
                            "photos": [{"id": str(a.id), "url": f"{API}/{area}/tasks/{t.reference}/complaint-photos/{a.id}"} for a in c.attachments]}
    elif t.group is not None:
        out["group"] = {"category": t.group.category, "ward": t.group.ward_number, "location": t.group.location,
                        "complaints": [{"reference": m.complaint.reference, "title": m.complaint.title, "location": m.complaint.location,
                                        "status": m.complaint.status} for m in t.group.members if not m.excluded]}
    return out


# ---------- finding ----------

def get_for_sender(db: Session, sender: str, reference: str, *, lock: bool = False) -> PlatformTask:
    """404 for a task another workspace sent: its existence is not revealed."""
    return _get(db, select(PlatformTask).where(PlatformTask.reference == reference.upper(), by_sender(sender)), lock)


def get_for_mayor(db: Session, reference: str, *, lock: bool = False) -> PlatformTask:
    return get_for_sender(db, ProfileType.MAYOR, reference, lock=lock)


def _addressed_to(actor: Actor):
    """Requests addressed to this profile. Drafts are invisible to recipients."""
    sent = PlatformTask.sent_at.is_not(None)
    if actor.type == ProfileType.NAGARSEVAK:
        return and_(sent, PlatformTask.recipient_type == "corporator", PlatformTask.representative_id == actor.auth.representative_id)
    if actor.type == ProfileType.DEPARTMENT:
        return and_(sent, PlatformTask.recipient_type == "department", PlatformTask.department_id == actor.auth.department_id)
    return and_(sent, PlatformTask.recipient_type == "office", PlatformTask.office_code == actor.auth.office_code)


def get_for_recipient(db: Session, actor: Actor, reference: str, *, lock: bool = False) -> PlatformTask:
    """404 when the request exists but is addressed to someone else: its existence is not revealed."""
    return _get(db, select(PlatformTask).where(PlatformTask.reference == reference.upper(), _addressed_to(actor)), lock)


def _get(db: Session, q: Select, lock: bool) -> PlatformTask:
    if lock:
        t = db.scalar(q.with_for_update(of=PlatformTask))
    else:
        t = db.scalars(loaded(q)).unique().first()
    if t is None:
        raise api_error(404, "not_found", "Task not found.")
    return t


def _view(q: Select, view: str | None) -> Select:
    if view == "active":
        return q.where(PlatformTask.status.in_(ACTIVE_STATUSES))
    if view == "pending":
        return q.where(PlatformTask.status.in_(PENDING_RESPONSE_STATUSES))
    if view == "overdue":
        return q.where(overdue())
    if view == "submitted":
        return q.where(PlatformTask.status.in_((TaskStatus.RESPONSE_SUBMITTED, TaskStatus.INFO_REQUESTED)))
    if view == "completed":
        return q.where(PlatformTask.status.in_((TaskStatus.COMPLETED, TaskStatus.CLOSED)))
    if view == "drafts":
        return q.where(PlatformTask.status == TaskStatus.DRAFT)
    return q


def view_counts(db: Session, q: Select | None = None) -> dict[str, int]:
    q = select(PlatformTask).where(by_sender(ProfileType.MAYOR)) if q is None else q
    s = PlatformTask.status
    row = db.execute(q.with_only_columns(
        func.count(PlatformTask.id), func.count(case((s.in_(ACTIVE_STATUSES), 1))), func.count(case((s.in_(PENDING_RESPONSE_STATUSES), 1))),
        func.count(case((overdue(), 1))), func.count(case((s.in_((TaskStatus.RESPONSE_SUBMITTED, TaskStatus.INFO_REQUESTED)), 1))),
        func.count(case((s.in_((TaskStatus.COMPLETED, TaskStatus.CLOSED)), 1))), func.count(case((s == TaskStatus.DRAFT, 1)))).order_by(None)).one()
    return dict(zip(("all", *VIEWS), row, strict=True))


def list_tasks(db: Session, *, view: str | None, limit: int, offset: int, actor: Actor | None = None, q: str | None = None, ward: int | None = None,
               recipient: str | None = None, request_type: str | None = None, category: str | None = None, status: str | None = None,
               sender: str = ProfileType.MAYOR, parent: str | None = None) -> dict:
    """With `actor`: the tasks addressed to that profile. Without: the tasks `sender` sent."""
    base = select(PlatformTask)
    if actor is not None:
        base = base.where(_addressed_to(actor))
    else:
        base = base.where(by_sender(sender))
    if parent:
        base = base.where(PlatformTask.parent_task_id.in_(select(PlatformTask.id).where(PlatformTask.reference == parent.upper())))
    if q and q.strip():
        norm = normalise_reference_query(q)
        conds = [PlatformTask.title.icontains(q.strip(), autoescape=True)]
        if len(norm) >= 3:
            conds.append(func.replace(PlatformTask.reference, "-", "").contains(norm, autoescape=True))
        base = base.where(or_(*conds))
    if ward:
        base = base.where(PlatformTask.ward_number == ward)
    if recipient:
        cols = recipients.columns_for(db, recipient)
        key = "department_id" if cols["department_id"] else "office_code" if cols["office_code"] else "representative_id"
        base = base.where(PlatformTask.recipient_type == cols["recipient_type"], getattr(PlatformTask, key) == cols[key])
    if request_type:
        base = base.where(PlatformTask.request_type == request_type)
    if category:  # the complaint category of the related record
        from app.modules.mayor.models import ProblemGroup

        base = base.where(or_(PlatformTask.complaint_id.in_(select(Complaint.id).where(Complaint.category == category)),
                              PlatformTask.group_id.in_(select(ProblemGroup.id).where(ProblemGroup.category == category))))
    counts = view_counts(db, base)
    found = _view(base, view)
    if status:
        found = found.where(PlatformTask.status == status)
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(PlatformTask.id).subquery()))
    rows = db.scalars(loaded(found).order_by(case((overdue(), 0), else_=1), case(PRIORITY_RANK, value=PlatformTask.priority),
                                             PlatformTask.updated_at.desc(), PlatformTask.id).limit(limit).offset(offset)).unique().all()
    return {"items": [row_out(t) for t in rows], "total": total, "counts": counts}


# ---------- prefill (one-click requests) ----------

def _related(db: Session, r: RelatedIn | None) -> dict:
    """Resolve a related record sent by the browser; unknown or unpublished records are refused."""
    from app.modules.mayor.models import ProblemGroup

    if r is None:
        return {}
    if r.kind == "complaint":
        row = db.scalar(select(Complaint).where(Complaint.reference == r.ref.upper()))
    elif r.kind == "idea":
        row = db.scalar(select(Idea).where(Idea.reference == r.ref.upper(), Idea.is_published.is_(True)))
    elif r.kind == "issue":
        row = db.scalar(select(CivicIssue).where(CivicIssue.reference == r.ref.upper()))
    else:
        row = db.get(ProblemGroup, int(r.ref)) if r.ref.isdigit() and len(r.ref) < 10 else None
    if row is None:
        raise api_error(422, "related_unknown", "The related record was not found.")
    return {f"{r.kind}_id": row.id, "_row": row}


def prefill(db: Session, settings: Settings, kind: TaskType, related: RelatedIn | None, lang: str, sender: str = ProfileType.MAYOR) -> dict:
    """Everything already known about the record, ready for the sender to review and send."""
    from app.modules.mayor import complaints as cc

    row = _related(db, related).get("_row")
    ward, priority, subject, intro = None, "normal", "", ""
    to = COMMISSIONER_RECIPIENT
    if related is None:
        pass
    elif related.kind == "complaint":
        ward, subject = row.ward_number, f"{row.title} ({row.reference})"
        intro = texts.complaint_intro(row, days_since(row.created_at), lang)
        mark = db.get(cc.ComplaintMark, row.id)
        priority = mark.priority if mark else "normal"
        to = recipients.for_complaint(db, row)
    elif related.kind == "group":
        g = cc.group_out(cc.get_group(db, row.id), settings)
        ward, priority = g["ward"], g["priority"]
        subject = f"{texts.CATEGORY[lang][g['category']]}, {g['location']}"
        intro = texts.group_intro(g["category"], ward, g["location"], g["total"], g["open"], lang)
        to = recipients.corporator_of_ward(db, ward)
    elif related.kind == "issue":
        ward, subject, priority = row.ward_number, f"{row.title} ({row.reference})", "high" if row.priority == "high" else "normal"
        intro = texts.issue_intro(row, lang)
    else:
        ward, subject, intro = row.ward_number, f"{row.title} ({row.reference})", texts.idea_intro(row, lang)
    if kind == TaskType.WARD_SURVEY:
        to = recipients.corporator_of_ward(db, ward)
    if sender == ProfileType.DEPUTY_MAYOR:
        to = COMMISSIONER_RECIPIENT
    elif sender == ProfileType.COMMISSIONER:
        to = recipients.department_for(db, related.kind if related else None, row) or ""  # "" = the Commissioner chooses
    return {
        "request_type": kind.value, "title": texts.compose_title(kind, subject, lang) if subject else "",
        "instructions": f"{intro}\n\n{texts.ASK[lang][kind]}" if intro else texts.ASK[lang][kind], "recipient": to, "priority": priority,
        "ward": ward, "due_date": today() + timedelta(days=settings.task_default_due_days),
        "related": {"kind": related.kind, "ref": related.ref, "title": subject} if related else None,
        "survey": {**texts.SURVEY[lang], "evidence_required": False} if kind == TaskType.WARD_SURVEY else None,
    }


def quick(db: Session, settings: Settings, actor: Actor, kind: TaskType, related: RelatedIn, body) -> dict:
    """The prefilled request sent as it is, with any field the caller chose to override."""
    p = prefill(db, settings, kind, related, body.lang)
    data = TaskIn(request_type=kind, title=p["title"], instructions=body.instructions or p["instructions"], recipient=body.recipient or p["recipient"],
                  priority=body.priority or p["priority"], due_date=body.due_date or p["due_date"], ward=p["ward"], related=related,
                  survey=SurveyIn(**p["survey"]) if p["survey"] else None, send=True)
    return create(db, settings, actor, data)


# ---------- changing ----------

def _event(db: Session, t: PlatformTask, actor: Actor, kind: str, frm: str | None, to: str | None, remarks: str | None = None,
           details: dict | None = None) -> None:
    db.add(TaskEvent(task_id=t.id, kind=kind, from_status=frm, to_status=to, actor_profile=actor.type, actor_id=actor.user.id, remarks=remarks,
                     details=details))


def is_sender(t: PlatformTask, actor: Actor) -> bool:
    return t.sender_profile == actor.type


def _move(db: Session, t: PlatformTask, actor: Actor, to: TaskStatus, *, kind: str = "status", remarks: str | None = None,
          details: dict | None = None) -> None:
    rules = MAYOR_TRANSITIONS if is_sender(t, actor) else RECIPIENT_TRANSITIONS
    current = TaskStatus(t.status)
    if to not in rules.get(current, frozenset()):
        raise api_error(409, "invalid_transition", f"Cannot change a task from {current.value} to {to.value}.", allowed=sorted(rules.get(current, ())))
    _event(db, t, actor, kind, current.value, to.value, remarks, details)
    t.status = to.value
    if to in (TaskStatus.COMPLETED, TaskStatus.CLOSED, TaskStatus.CANCELLED) and t.finished_at is None:
        t.finished_at = now()


def _done(db: Session, settings: Settings, reference: str, actor: Actor) -> dict:
    db.commit()
    db.expire_all()
    if actor.type in SENDER_AREA:
        t = db.scalar(select(PlatformTask).where(PlatformTask.reference == reference.upper(), by_sender(actor.type)))
        if t is not None:
            return detail_out(db, settings, get_for_sender(db, actor.type, reference), SENDER_AREA[actor.type], as_sender=True)
    return detail_out(db, settings, get_for_recipient(db, actor, reference), "workspace")


def _send(db: Session, t: PlatformTask, actor: Actor) -> None:
    t.sent_at = now()
    _move(db, t, actor, TaskStatus.CREATED)
    _move(db, t, actor, TaskStatus.AWAITING_RESPONSE)
    urgent = t.priority == "urgent"
    notifications.to_recipient(db, t, "task_urgent" if urgent else "task_assigned", t.priority,
                               {"due": t.due_date.isoformat() if t.due_date else None, "priority": t.priority, "sender": t.sender_profile})


def check_sender_rules(actor: Actor, request_type: TaskType, recipient: str) -> None:
    """What this workspace may send, and to whom. Refused before anything is written."""
    rule = SENDER_RULES.get(actor.type)
    if rule is None:
        raise api_error(403, "sender_not_allowed", "This profile cannot send tasks.")
    types, target = rule
    if request_type not in types:
        raise api_error(422, "request_type_not_allowed", "This kind of task cannot be sent from this workspace.")
    if target is not None and not (recipient == target or (target.endswith(":") and recipient.startswith(target))):
        raise api_error(422, "recipient_not_allowed", "This workspace cannot address a task to that recipient.")


def create(db: Session, settings: Settings, actor: Actor, data: TaskIn, *, parent: PlatformTask | None = None) -> dict:
    check_sender_rules(actor, data.request_type, data.recipient)
    if data.due_date is not None and data.due_date < today():
        raise api_error(422, "due_in_past", "The due date cannot be in the past.")
    if data.ward is not None and db.get(Ward, data.ward) is None:
        raise api_error(422, "ward_unknown", f"Prabhag {data.ward} does not exist.")
    columns = recipients.columns_for(db, data.recipient)
    links = {k: v for k, v in _related(db, data.related).items() if k != "_row"}
    for attempt in range(5):
        t = PlatformTask(reference=new_task_reference(), request_type=data.request_type.value, title=data.title, instructions=data.instructions,
                         priority=data.priority, status=TaskStatus.DRAFT.value, due_date=data.due_date, ward_number=data.ward, notes=data.notes or None,
                         survey=data.survey.model_dump() if data.survey else None, created_by_id=actor.user.id, sender_profile=actor.type,
                         sender_authorization_id=actor.auth.id, parent_task_id=parent.id if parent is not None else None, **columns, **links)
        try:
            with db.begin_nested():
                db.add(t)
            break
        except IntegrityError as exc:
            if "reference" not in str(exc.orig) or attempt == 4:
                raise
    _event(db, t, actor, "created", None, TaskStatus.DRAFT.value)
    if data.send:
        _send(db, t, actor)
    audit(db, actor, "task_created", "task", t.reference, after={"type": t.request_type, "recipient": data.recipient, "sent": data.send,
                                                                "related": data.related.model_dump() if data.related else None})
    if data.related is not None and data.related.kind == "complaint":
        audit(db, actor, t.request_type, "complaint", data.related.ref.upper(), after={"task": t.reference})
    if parent is not None:
        # The leadership task keeps the whole story: which departmental task was created to carry it out.
        _event(db, parent, actor, "delegated", parent.status, parent.status, None,
               {"child": t.reference, "recipient": data.recipient, "title": t.title})
        audit(db, actor, "task_delegated", "task", parent.reference, after={"child": t.reference, "recipient": data.recipient})
    return _done(db, settings, t.reference, actor)


def delegate(db: Session, settings: Settings, actor: Actor, parent_reference: str, data: TaskIn) -> dict:
    """A departmental task created by the RECIPIENT of a leadership task to carry it out. The leadership task
    itself is not changed: its sender, priority, due date and instructions stay exactly as they were sent."""
    parent = get_for_recipient(db, actor, parent_reference, lock=True)
    if parent.status not in ACTIVE_STATUSES:
        raise api_error(409, "task_not_active", "A linked task can be created only while the task is open.")
    if not data.send:
        raise api_error(422, "validation", "A linked task is sent at once.")
    return create(db, settings, actor, data, parent=parent)


def send(db: Session, settings: Settings, actor: Actor, reference: str) -> dict:
    t = get_for_sender(db, actor.type, reference, lock=True)
    if t.status != TaskStatus.DRAFT:
        raise api_error(409, "invalid_transition", "Only a draft can be sent.")
    if t.due_date is not None and t.due_date < today():
        raise api_error(422, "due_in_past", "The due date cannot be in the past.")
    _send(db, t, actor)
    audit(db, actor, "task_sent", "task", t.reference)
    return _done(db, settings, reference, actor)


def mayor_action(db: Session, settings: Settings, actor: Actor, reference: str, to: TaskStatus, remarks: str | None) -> dict:
    """complete / close / cancel / ask again."""
    t = get_for_sender(db, actor.type, reference, lock=True)
    before = t.status
    if to == TaskStatus.COMPLETED and not db.scalar(select(func.count()).select_from(TaskResponse).where(TaskResponse.task_id == t.id)):
        raise api_error(409, "no_response", "A task can be completed only after the recipient has responded.")
    _move(db, t, actor, to, remarks=remarks)
    audit(db, actor, f"task_{to.value}", "task", t.reference, before={"status": before}, after={"status": to.value, "remarks": remarks})
    if to == TaskStatus.AWAITING_RESPONSE:
        # An answer to the recipient's question, or the task returned because more is needed.
        notifications.to_recipient(db, t, "task_answer" if before == TaskStatus.INFO_REQUESTED else "task_returned",
                                "high" if t.priority in ("high", "urgent") else "important", {"remarks": remarks})
    else:
        notifications.to_recipient(db, t, "task_reviewed", "normal", {"status": to.value, "remarks": remarks})
    return _done(db, settings, reference, actor)


def set_priority(db: Session, settings: Settings, actor: Actor, reference: str, priority: str, remarks: str | None) -> dict:
    """The Mayor's decision alone: no recipient route reaches this."""
    t = get_for_sender(db, actor.type, reference, lock=True)
    if t.status in FINISHED:
        raise api_error(409, "task_finished", "This task is finished.")
    if t.priority == priority:
        raise api_error(409, "unchanged", "The task already has this priority.")
    before = t.priority
    _event(db, t, actor, "priority", t.status, t.status, remarks, {"from": before, "to": priority})
    t.priority = priority
    audit(db, actor, "task_priority", "task", t.reference, before={"priority": before}, after={"priority": priority})
    if priority == "urgent":
        notifications.to_recipient(db, t, "task_urgent", "urgent", {"remarks": remarks, "priority": priority})
    return _done(db, settings, reference, actor)


def instruct(db: Session, settings: Settings, actor: Actor, reference: str, remarks: str) -> dict:
    """A further instruction from the Mayor, kept in the task's own history."""
    t = get_for_sender(db, actor.type, reference, lock=True)
    if t.status not in ACTIVE_STATUSES or t.sent_at is None:
        raise api_error(409, "task_not_active", "Instructions can be added to a sent task that is still open.")
    _event(db, t, actor, "note", t.status, t.status, remarks)
    audit(db, actor, "task_instruction", "task", t.reference, after={"remarks": remarks})
    notifications.to_recipient(db, t, "task_instruction", "high" if t.priority in ("high", "urgent") else "important", {"remarks": remarks})
    return _done(db, settings, reference, actor)


def decide_extension(db: Session, settings: Settings, actor: Actor, reference: str, approve: bool, due, remarks: str) -> dict:
    t = get_for_sender(db, actor.type, reference, lock=True)
    request = pending_extension(t)
    if request is None or t.status in FINISHED:
        raise api_error(409, "no_extension_request", "There is no open extension request on this task.")
    details = {"response_id": request.id, "decision": "approved" if approve else "declined", "from": t.due_date.isoformat() if t.due_date else None}
    if approve:
        new_due = due or request.expected_completion
        if new_due is None or new_due < today():
            raise api_error(422, "due_in_past", "The due date cannot be in the past.")
        details["to"] = new_due.isoformat()
        t.due_date = new_due
    _event(db, t, actor, "extension", t.status, t.status, remarks, details)
    audit(db, actor, "task_extension", "task", t.reference, before={"due_date": details["from"]}, after=details)
    notifications.to_recipient(db, t, "extension_decision", "important", {"decision": details["decision"], "due": details.get("to"), "remarks": remarks})
    return _done(db, settings, reference, actor)


def add_files(db: Session, settings: Settings, actor: Actor, reference: str, raws: list) -> dict:
    """Attachments of the request itself (before the matter is finished)."""
    t = get_for_sender(db, actor.type, reference, lock=True)
    if t.status in (TaskStatus.COMPLETED, TaskStatus.CLOSED, TaskStatus.CANCELLED):
        raise api_error(409, "task_finished", "This task is finished.")
    if not raws:
        raise api_error(422, "document_empty", "Choose a file.")
    docs = store_all(raws, settings)
    try:
        for d in docs:
            db.add(TaskFile(task_id=t.id, uploaded_by_id=actor.user.id, **vars(d)))
        _event(db, t, actor, "attachment", t.status, t.status, ", ".join(d.original_name for d in docs))
        notifications.to_recipient(db, t, "task_instruction", "normal", {"files": len(docs)})
        return _done(db, settings, reference, actor)
    except Exception:
        files.remove_quietly(settings.mayor_path, [d.stored_name for d in docs])
        raise


def acknowledge(db: Session, settings: Settings, actor: Actor, reference: str) -> dict:
    """Receipt confirmed. The status does not change; accepting is a separate step."""
    t = get_for_recipient(db, actor, reference, lock=True)
    if t.status in FINISHED:
        raise api_error(409, "task_finished", "This task is finished.")
    if t.acknowledged_at is not None:
        raise api_error(409, "already_acknowledged", "Receipt of this task was already acknowledged.")
    t.acknowledged_at = now()
    _event(db, t, actor, "acknowledged", t.status, t.status)
    audit(db, actor, "task_acknowledged", "task", t.reference)
    return _done(db, settings, reference, actor)


def start(db: Session, settings: Settings, actor: Actor, reference: str) -> dict:
    t = get_for_recipient(db, actor, reference, lock=True)
    if t.status == TaskStatus.IN_PROGRESS:
        raise api_error(409, "invalid_transition", "Work on this task has already started.")
    _move(db, t, actor, TaskStatus.IN_PROGRESS)
    if t.acknowledged_at is None:
        t.acknowledged_at = now()
    audit(db, actor, "task_started", "task", t.reference)
    return _done(db, settings, reference, actor)


def accept(db: Session, settings: Settings, actor: Actor, reference: str) -> dict:
    t = get_for_recipient(db, actor, reference, lock=True)
    _move(db, t, actor, TaskStatus.ACCEPTED)
    if t.acknowledged_at is None:  # accepting a task confirms its receipt too
        t.acknowledged_at = now()
    audit(db, actor, "task_accepted", "task", t.reference)
    return _done(db, settings, reference, actor)


def respond(db: Session, settings: Settings, actor: Actor, reference: str, *, kind: str, body: str, expected_completion, answers: list[str] | None,
            raws: list) -> dict:
    t = get_for_recipient(db, actor, reference, lock=True)
    is_survey = t.request_type == TaskType.WARD_SURVEY
    if (kind == "survey_response") != is_survey and kind in ("survey_response", "explanation", "completion_report"):
        raise api_error(422, "wrong_response_kind", "A survey request is answered with a survey response, and only a survey request is.")
    if kind == "completion_report" and not raws:
        raise api_error(422, "completion_needs_evidence", "A completion report needs at least one photo or document as evidence.")
    pairs = None
    if kind == "survey_response":
        questions = t.survey["questions"]
        if answers is None or len(answers) != len(questions) or any(not a.strip() for a in answers):
            raise api_error(422, "answers_incomplete", "Please answer every survey question.")
        if t.survey.get("evidence_required") and not raws:
            raise api_error(422, "completion_needs_evidence", "This survey needs at least one photo or document as evidence.")
        pairs = [{"question": q, "answer": a.strip()[:2000]} for q, a in zip(questions, answers, strict=True)]
    if expected_completion is not None and expected_completion < today():
        raise api_error(422, "due_in_past", "The expected date cannot be in the past.")
    if kind == "extension_request":
        if expected_completion is None:
            raise api_error(422, "extension_needs_date", "Give the new date you are asking for.")
        if t.due_date is not None and expected_completion <= t.due_date:
            raise api_error(422, "extension_not_later", "The date asked for must be after the current due date.")
        if pending_extension(t) is not None:
            raise api_error(409, "extension_pending", "An extension request is already waiting for the Mayor's decision.")
    after = STATUS_AFTER[kind]
    current = TaskStatus(t.status)
    if after is None and current not in RECIPIENT_TRANSITIONS:
        raise api_error(409, "invalid_transition", f"Nothing can be added to a task that is {current.value}.")
    docs = store_all(raws, settings)
    try:
        r = TaskResponse(task_id=t.id, kind=kind, body=body, answers=pairs, expected_completion=expected_completion,
                         authorization_id=actor.auth.id, submitted_by_id=actor.user.id)
        db.add(r)
        db.flush()
        for d in docs:
            db.add(TaskFile(task_id=t.id, response_id=r.id, uploaded_by_id=actor.user.id, **vars(d)))
        said = {"response_id": r.id, "kind": kind}
        if after is None:
            _event(db, t, actor, "response", current.value, current.value, details=said)
        else:
            _move(db, t, actor, after, kind="response", details=said)
        if t.acknowledged_at is None:
            t.acknowledged_at = now()
        audit(db, actor, "task_response", "task", t.reference, after={"kind": kind, "response_id": r.id, "files": len(docs)})
        notifications.to_sender(db, t, r.id, "survey_response" if is_survey and kind == "survey_response" else "task_response",
                                {"reference": t.reference, "title": t.title, "kind": kind, "profile": actor.type})
        return _done(db, settings, reference, actor)
    except Exception:
        files.remove_quietly(settings.mayor_path, [d.stored_name for d in docs])
        raise


def find_file(t: PlatformTask, file_id) -> TaskFile:
    f = next((f for f in t.files if f.id == file_id), None)
    if f is None:
        raise api_error(404, "not_found", "File not found.")
    return f


def escalate(db: Session, settings: Settings, actor: Actor, reference: str, remarks: str) -> dict:
    """The sender raises an overdue task one priority step and says why. Recorded in the task's own history;
    the due date and everything the recipient sent stay as they are."""
    t = get_for_sender(db, actor.type, reference, lock=True)
    if not is_overdue(t):
        raise api_error(409, "not_overdue", "Only an overdue task can be escalated.")
    before, after = t.priority, NEXT_PRIORITY[t.priority]
    _event(db, t, actor, "escalated", t.status, t.status, remarks, {"from": before, "to": after})
    t.priority = after
    audit(db, actor, "task_escalated", "task", t.reference, before={"priority": before}, after={"priority": after, "remarks": remarks})
    notifications.to_recipient(db, t, "task_urgent", "urgent" if after == "urgent" else "high", {"remarks": remarks, "priority": after, "escalated": True})
    return _done(db, settings, reference, actor)


def monitoring(db: Session, sender: str = ProfileType.MAYOR) -> dict:
    """Open work by recipient and by prabhag."""
    rows = db.scalars(loaded(select(PlatformTask).where(by_sender(sender), PlatformTask.status.in_(ACTIVE_STATUSES)))).unique().all()
    by_recipient: dict[str, dict] = {}
    by_ward: dict[int | None, dict] = {}
    for t in rows:
        who = recipients.of_task(t)
        for bucket in (by_recipient.setdefault(who["id"], {"recipient": who, "active": 0, "overdue": 0}),
                       by_ward.setdefault(t.ward_number, {"ward": t.ward_number, "active": 0, "overdue": 0})):
            bucket["active"] += 1
            bucket["overdue"] += is_overdue(t)
    key = lambda b: (-b["overdue"], -b["active"])  # noqa: E731
    return {"by_recipient": sorted(by_recipient.values(), key=key), "by_ward": sorted(by_ward.values(), key=key)}
