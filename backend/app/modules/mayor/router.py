"""API of the official profiles.

  /profiles       which official profiles this account may use; switching between them
  /mayor          the Mayor Command Centre: every route needs the authorised Mayor profile
  /workspace      the recipients (Deputy Mayor, Commissioner, Nagarsevak): requests addressed to them
  /deputy-mayor   the Deputy Mayor's workspace: every route needs the authorised Deputy Mayor profile
  /commissioner   the Commissioner's workspace: every route needs the authorised Commissioner profile
  /announcements  public: only announcements explicitly authorised for citizens

The profile is read from the server-side session on every request (profiles.get_actor)."""

import json
import uuid
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Path, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import api_error
from app.database.session import get_db
from app.modules.complaints.models import ComplaintCategory, ComplaintStatus
from app.modules.ideas.models import IdeaCategory, IdeaStatus
from app.modules.jan_awaaz.models import Category as CivicCategory
from app.modules.mayor import announcements, civic, complaints, dashboard, deputy, ideas, notifications, profiles, recipients, tasks
from app.modules.mayor import schemas as s
from app.modules.mayor.common import FILE_HEADERS, file_response, read_files
from app.modules.mayor.models import (
    AUDIENCE_COMMISSIONER,
    AUDIENCE_DEPUTY,
    COMMISSIONER_NOTIFICATION_CATEGORIES,
    DEPUTY_NOTIFICATION_CATEGORIES,
    NOTIFICATION_CATEGORIES,
    REVIEW_STATUSES,
    ProfileType,
    TaskStatus,
    TaskType,
)
from app.modules.mayor.profiles import CommissionerActor, CurrentSession, DeputyActor, MayorActor, RecipientActor
from app.storage import files

DB = Annotated[Session, Depends(get_db)]
Cfg = Annotated[Settings, Depends(get_settings)]
Ref = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{3,20}$")]
WardQ = Annotated[int | None, Query(ge=1, le=99)]
Text80 = Annotated[str | None, Query(max_length=80)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]
Days = Annotated[int | None, Query(ge=1, le=3650)]
RecipientQ = Annotated[str | None, Query(pattern=r"^(office|corporator|department):[A-Za-z0-9_-]{2,60}$")]
RelKind = Literal["complaint", "idea", "issue", "group"]
Uploads = Annotated[list[UploadFile], File()]

profile_router = APIRouter(prefix="/profiles", tags=["official profiles"])
router = APIRouter(prefix="/mayor", tags=["mayor command centre"])
workspace_router = APIRouter(prefix="/workspace", tags=["official workspace"])
public_router = APIRouter(prefix="/announcements", tags=["announcements"])
deputy_router = APIRouter(prefix="/deputy-mayor", tags=["deputy mayor workspace"])
commissioner_router = APIRouter(prefix="/commissioner", tags=["commissioner workspace"])


# ---------- profiles ----------

@profile_router.get("")
def my_profiles(current: CurrentSession, db: DB, settings: Cfg):
    return profiles.state_out(db, settings, *current)


@profile_router.post("/switch")
def switch_profile(body: s.SwitchIn, current: CurrentSession, db: DB, settings: Cfg):
    return profiles.switch(db, settings, *current, body.profile_id)


# ---------- home ----------

@router.get("/dashboard/overview")
def dashboard_overview(actor: MayorActor, db: DB, settings: Cfg):
    return dashboard.overview(db, settings)


@router.get("/dashboard/activity")
def dashboard_activity(actor: MayorActor, db: DB, limit: Annotated[int, Query(ge=1, le=50)] = 20):
    return dashboard.activity(db, limit)


@router.get("/dashboard/priority-items")
def dashboard_priority(actor: MayorActor, db: DB, settings: Cfg):
    notifications.refresh(db, settings)
    return dashboard.priority_items(db, settings)


@router.get("/badges")
def badges(actor: MayorActor, db: DB, settings: Cfg):
    notifications.refresh(db, settings)
    return dashboard.badges(db, settings)


@router.get("/audit")
def audit_log(actor: MayorActor, db: DB, limit: Limit = 50, offset: Offset = 0):
    return dashboard.audit_log(db, limit, offset)


@router.get("/recipients")
def list_recipients(actor: MayorActor, db: DB, settings: Cfg):
    return recipients.directory(db, settings)


# ---------- complaints ----------

@router.get("/complaints")
def list_complaints(
    actor: MayorActor, db: DB, settings: Cfg, q: Text80 = None, category: ComplaintCategory | None = None, ward: WardQ = None, location: Text80 = None,
    responsible: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9-]{2,40}$")] = None,
    department: Annotated[str | None, Query(pattern=r"^[a-z0-9_]{2,40}$")] = None,
    status_: Annotated[ComplaintStatus | None, Query(alias="status")] = None,
    view: Literal[complaints.VIEWS] | None = None,  # type: ignore[valid-type]
    submitted_from: date | None = None, submitted_to: date | None = None, resolved_from: date | None = None, resolved_to: date | None = None,
    priority: s.Priority | None = None, review: Literal[REVIEW_STATUSES] | None = None,  # type: ignore[valid-type]
    min_days: Days = None, sort: Literal["newest", "oldest", "priority"] = "newest", limit: Limit = 25, offset: Offset = 0,
):
    return complaints.list_complaints(
        db, settings, status=status_.value if status_ else None, view=view, sort=sort, limit=limit, offset=offset, q=q,
        category=category.value if category else None, ward=ward, location=location, responsible=responsible, department=department,
        submitted_from=submitted_from, submitted_to=submitted_to, resolved_from=resolved_from, resolved_to=resolved_to, priority=priority,
        review=review, min_days=min_days)


@router.get("/complaints/by-prabhag")
def complaints_by_prabhag(actor: MayorActor, db: DB, settings: Cfg):
    return complaints.by_ward(db, settings)


@router.get("/complaints/recurring")
def recurring(actor: MayorActor, db: DB, settings: Cfg, by: Literal["location", "prabhag", "category", "month"] = "location",
              category: ComplaintCategory | None = None, ward: WardQ = None, days: Days = None, dismissed: bool = False):
    cat = category.value if category else None
    if by != "location":
        return {"by": by, "min_complaints": settings.recurring_min_complaints, "items": complaints.patterns(db, settings, by=by, category=cat, ward=ward, days=days)}
    notifications.refresh(db, settings)
    return {"by": by, "min_complaints": settings.recurring_min_complaints,
            "items": complaints.list_groups(db, settings, category=cat, ward=ward, days=days, include_dismissed=dismissed)}


@router.get("/complaints/recurring/{group_id}")
def recurring_detail(group_id: int, actor: MayorActor, db: DB, settings: Cfg):
    return complaints.group_detail(db, settings, group_id)


@router.patch("/complaints/recurring/{group_id}")
def recurring_review(group_id: int, body: s.GroupReviewIn, actor: MayorActor, db: DB, settings: Cfg):
    return complaints.review_group(db, settings, actor, group_id, body)


@router.get("/complaints/{reference}")
def complaint_detail(reference: Ref, actor: MayorActor, db: DB, settings: Cfg):
    return complaints.detail(db, settings, reference)


@router.get("/complaints/{reference}/attachments/{attachment_id}")
def complaint_photo(reference: Ref, attachment_id: uuid.UUID, actor: MayorActor, db: DB, settings: Cfg):
    return _photo(settings, complaints.attachment(db, complaints.get(db, reference), attachment_id))


def _photo(settings: Settings, a) -> FileResponse:
    # No original file name: it is the citizen's own and is not needed here.
    return FileResponse(files.resolve(settings.attachments_path, a.stored_name), media_type=a.content_type,
                        headers={**FILE_HEADERS, "Content-Disposition": "inline", "Cache-Control": "private, no-store"})


@router.post("/complaints/{reference}/priority")
def complaint_priority(reference: Ref, body: s.PriorityIn, actor: MayorActor, db: DB, settings: Cfg):
    return complaints.set_priority(db, settings, actor, reference, body.priority, body.monitoring)


@router.post("/complaints/{reference}/review")
def complaint_review(reference: Ref, body: s.ReviewIn, actor: MayorActor, db: DB, settings: Cfg):
    return complaints.review(db, settings, actor, reference, body.review_status, body.note)


@router.post("/complaints/{reference}/request-explanation", status_code=status.HTTP_201_CREATED)
def complaint_explanation(reference: Ref, body: s.QuickRequestIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.quick(db, settings, actor, TaskType.EXPLANATION, s.RelatedIn(kind="complaint", ref=reference), body)


@router.post("/complaints/{reference}/request-progress", status_code=status.HTTP_201_CREATED)
def complaint_progress(reference: Ref, body: s.QuickRequestIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.quick(db, settings, actor, TaskType.PROGRESS_REPORT, s.RelatedIn(kind="complaint", ref=reference), body)


# ---------- tasks ----------

@router.get("/tasks")
def list_tasks(actor: MayorActor, db: DB, q: Text80 = None, view: Literal[tasks.VIEWS] | None = None,  # type: ignore[valid-type]
               ward: WardQ = None, recipient: RecipientQ = None, request_type: TaskType | None = None, category: ComplaintCategory | None = None,
               status_: Annotated[TaskStatus | None, Query(alias="status")] = None, limit: Limit = 25, offset: Offset = 0):
    return tasks.list_tasks(db, view=view, q=q, ward=ward, recipient=recipient, request_type=request_type.value if request_type else None,
                            category=category.value if category else None, status=status_.value if status_ else None, limit=limit, offset=offset)


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_task(body: s.TaskIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.create(db, settings, actor, body)


@router.get("/tasks/monitoring")
def task_monitoring(actor: MayorActor, db: DB):
    return tasks.monitoring(db)


@router.get("/tasks/prefill")
def task_prefill(actor: MayorActor, db: DB, settings: Cfg, request_type: TaskType, kind: RelKind | None = None,
                 ref: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9-]{1,20}$")] = None, lang: s.Lang = "en"):
    related = s.RelatedIn(kind=kind, ref=ref) if kind and ref else None
    return tasks.prefill(db, settings, request_type, related, lang)


@router.get("/tasks/{reference}")
def task_detail(reference: Ref, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.detail_out(db, settings, tasks.get_for_mayor(db, reference), "mayor")


@router.post("/tasks/{reference}/send")
def task_send(reference: Ref, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.send(db, settings, actor, reference)


@router.post("/tasks/{reference}/request-response")
def task_ask_again(reference: Ref, body: s.RemarksRequiredIn, actor: MayorActor, db: DB, settings: Cfg):
    """Return the task to the recipient: a further question, or the answer to their question."""
    return tasks.mayor_action(db, settings, actor, reference, TaskStatus.AWAITING_RESPONSE, body.remarks)


@router.post("/tasks/{reference}/complete")
def task_complete(reference: Ref, body: s.RemarksIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.mayor_action(db, settings, actor, reference, TaskStatus.COMPLETED, body.remarks)


@router.post("/tasks/{reference}/close")
def task_close(reference: Ref, body: s.RemarksIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.mayor_action(db, settings, actor, reference, TaskStatus.CLOSED, body.remarks)


@router.post("/tasks/{reference}/cancel")
def task_cancel(reference: Ref, body: s.RemarksRequiredIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.mayor_action(db, settings, actor, reference, TaskStatus.CANCELLED, body.remarks)


@router.post("/tasks/{reference}/priority")
def task_priority(reference: Ref, body: s.TaskPriorityIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.set_priority(db, settings, actor, reference, body.priority, body.remarks)


@router.post("/tasks/{reference}/instruction")
def task_instruction(reference: Ref, body: s.RemarksRequiredIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.instruct(db, settings, actor, reference, body.remarks)


@router.post("/tasks/{reference}/extension")
def task_extension(reference: Ref, body: s.ExtensionDecisionIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.decide_extension(db, settings, actor, reference, body.approve, body.due_date, body.remarks)


@router.get("/deputy-submissions")
def deputy_submissions(actor: MayorActor, db: DB, status_: Annotated[Literal["submitted", "reviewed"] | None, Query(alias="status")] = None,
                       limit: Limit = 30, offset: Offset = 0):
    return deputy.list_submissions(db, status=status_, limit=limit, offset=offset)


@router.post("/deputy-submissions/{submission_id}/review")
def deputy_submission_review(submission_id: int, body: s.SubmissionReviewIn, actor: MayorActor, db: DB):
    return deputy.review(db, actor, submission_id, body.reply)


@router.post("/tasks/{reference}/files")
async def task_add_files(reference: Ref, actor: MayorActor, db: DB, settings: Cfg, uploads: Uploads):
    return tasks.add_files(db, settings, actor, reference, await read_files(uploads, settings))


@router.get("/tasks/{reference}/files/{file_id}")
def task_file(reference: Ref, file_id: uuid.UUID, actor: MayorActor, db: DB, settings: Cfg):
    f = tasks.find_file(tasks.get_for_mayor(db, reference), file_id)
    return file_response(settings, f.stored_name, f.content_type, f.original_name)


@router.post("/surveys", status_code=status.HTTP_201_CREATED)
def request_survey(body: s.TaskIn, actor: MayorActor, db: DB, settings: Cfg):
    if body.request_type != TaskType.WARD_SURVEY:
        raise api_error(422, "validation", "This address creates survey requests.")
    return tasks.create(db, settings, actor, body)


# ---------- ideas ----------

@router.get("/ideas")
def list_ideas(actor: MayorActor, db: DB, q: Text80 = None, category: IdeaCategory | None = None, ward: WardQ = None,
               status_: Annotated[IdeaStatus | None, Query(alias="status")] = None, considered: bool = False,
               sort: Literal["newest", "supported"] = "newest", limit: Limit = 25, offset: Offset = 0):
    return ideas.list_ideas(db, q=q, category=category.value if category else None, ward=ward, status=status_.value if status_ else None,
                            considered=considered, sort=sort, limit=limit, offset=offset)


@router.get("/ideas/matches")
def idea_matches(actor: MayorActor, db: DB, kind: Literal["complaint", "group", "issue"], ref: Annotated[str, Query(pattern=r"^[A-Za-z0-9-]{1,20}$")]):
    return ideas.ideas_for(db, s.RelatedIn(kind=kind, ref=ref))


@router.get("/ideas/{reference}")
def idea_detail(reference: Ref, actor: MayorActor, db: DB, settings: Cfg):
    return ideas.detail(db, settings, reference)


@router.post("/ideas/{reference}/link-problem")
def idea_link(reference: Ref, body: s.LinkIn, actor: MayorActor, db: DB, settings: Cfg):
    return ideas.link(db, settings, actor, reference, body.problem, body.note)


@router.delete("/ideas/{reference}/links/{link_id}")
def idea_unlink(reference: Ref, link_id: int, actor: MayorActor, db: DB, settings: Cfg):
    return ideas.unlink(db, settings, actor, reference, link_id)


@router.post("/ideas/{reference}/consideration")
def idea_consider(reference: Ref, body: s.ConsiderIn, actor: MayorActor, db: DB, settings: Cfg):
    return ideas.consider(db, settings, actor, reference, body.for_consideration, body.note)


@router.post("/ideas/{reference}/request-assessment", status_code=status.HTTP_201_CREATED)
def idea_assessment(reference: Ref, body: s.QuickRequestIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.quick(db, settings, actor, TaskType.FEASIBILITY, s.RelatedIn(kind="idea", ref=reference), body)


# ---------- Jan Awaaz ----------

@router.get("/jan-awaaz/issues")
def civic_issues(actor: MayorActor, db: DB, q: Text80 = None, category: CivicCategory | None = None,
                 ward: Annotated[str | None, Query(pattern=r"^(citywide|[1-9][0-9]?)$")] = None,
                 state: Literal[("vimp", *civic.STATES)] | None = None,  # type: ignore[valid-type]
                 sort: Literal[civic.SORTS] = "priority", limit: Limit = 25, offset: Offset = 0):  # type: ignore[valid-type]
    return civic.list_issues(db, q=q, category=category.value if category else None, ward=ward, state=state, sort=sort, limit=limit, offset=offset)


@router.get("/jan-awaaz/priority")
def civic_priority(actor: MayorActor, db: DB):
    return civic.vimp(db, 100)


@router.get("/jan-awaaz/issues/{reference}")
def civic_detail(reference: Ref, actor: MayorActor, db: DB, settings: Cfg):
    return civic.detail(db, settings, reference)


@router.post("/jan-awaaz/issues/{reference}/request-explanation", status_code=status.HTTP_201_CREATED)
def civic_explanation(reference: Ref, body: s.QuickRequestIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.quick(db, settings, actor, TaskType.EXPLANATION, s.RelatedIn(kind="issue", ref=reference), body)


@router.post("/jan-awaaz/issues/{reference}/create-task", status_code=status.HTTP_201_CREATED)
def civic_task(reference: Ref, body: s.QuickTaskIn, actor: MayorActor, db: DB, settings: Cfg):
    return tasks.quick(db, settings, actor, body.request_type, s.RelatedIn(kind="issue", ref=reference), body)


# ---------- announcements ----------

@router.get("/announcements")
def list_announcements(actor: MayorActor, db: DB):
    return announcements.list_all(db)


@router.post("/announcements", status_code=status.HTTP_201_CREATED)
def create_announcement(body: s.AnnouncementIn, actor: MayorActor, db: DB):
    return announcements.create(db, actor, body)


@router.patch("/announcements/{announcement_id}")
def edit_announcement(announcement_id: int, body: s.AnnouncementPatch, actor: MayorActor, db: DB):
    return announcements.update(db, actor, announcement_id, body)


@router.post("/announcements/{announcement_id}/publish")
def publish_announcement(announcement_id: int, actor: MayorActor, db: DB):
    return announcements.publish(db, actor, announcement_id)


@router.post("/announcements/{announcement_id}/expire")
def expire_announcement(announcement_id: int, actor: MayorActor, db: DB):
    return announcements.expire(db, actor, announcement_id)


@router.post("/announcements/{announcement_id}/archive")
def archive_announcement(announcement_id: int, actor: MayorActor, db: DB):
    return announcements.archive(db, actor, announcement_id)


@router.post("/announcements/{announcement_id}/attachment")
async def attach_announcement(announcement_id: int, actor: MayorActor, db: DB, settings: Cfg, uploads: Uploads):
    return announcements.attach(db, settings, actor, announcement_id, await read_files(uploads, settings))


def _announcement_file(settings: Settings, a) -> FileResponse:
    if a.file_stored_name is None:
        raise api_error(404, "not_found", "File not found.")
    return file_response(settings, a.file_stored_name, a.file_content_type, a.file_original_name)


@router.get("/announcements/{announcement_id}/attachment")
def announcement_file(announcement_id: int, actor: MayorActor, db: DB, settings: Cfg):
    return _announcement_file(settings, announcements.get(db, announcement_id))


# ---------- notifications ----------

@router.get("/notifications")
def list_notifications(actor: MayorActor, db: DB, settings: Cfg, category: Literal[NOTIFICATION_CATEGORIES] | None = None,  # type: ignore[valid-type]
                       unread: bool = False, limit: Limit = 30, offset: Offset = 0):
    notifications.refresh(db, settings)
    return notifications.list_all(db, category=category, unread_only=unread, limit=limit, offset=offset)


@router.patch("/notifications/{notification_id}/read")
def read_notification(notification_id: int, actor: MayorActor, db: DB):
    return {"updated": notifications.mark_read(db, notification_id)}


@router.post("/notifications/read-all")
def read_all_notifications(actor: MayorActor, db: DB):
    return {"updated": notifications.mark_read(db, None)}


# ---------- recipients' workspace ----------

@workspace_router.get("/overview")
def workspace_overview(actor: RecipientActor, db: DB):
    return {"profile": profiles.profile_out(actor.auth), "counts": tasks.list_tasks(db, view=None, actor=actor, limit=1, offset=0)["counts"],
            "announcements": announcements.for_profile(db, actor)}


@workspace_router.get("/tasks")
def workspace_tasks(actor: RecipientActor, db: DB, view: Literal["active", "pending", "overdue", "submitted", "completed"] | None = None,
                    limit: Limit = 50, offset: Offset = 0):
    return tasks.list_tasks(db, view=view, actor=actor, limit=limit, offset=offset)


@workspace_router.get("/tasks/{reference}")
def workspace_task(reference: Ref, actor: RecipientActor, db: DB, settings: Cfg):
    return tasks.detail_out(db, settings, tasks.get_for_recipient(db, actor, reference), "workspace")


@workspace_router.post("/tasks/{reference}/accept")
def workspace_accept(reference: Ref, actor: RecipientActor, db: DB, settings: Cfg):
    return tasks.accept(db, settings, actor, reference)


@workspace_router.post("/tasks/{reference}/respond")
async def workspace_respond(
    reference: Ref, actor: RecipientActor, db: DB, settings: Cfg,
    kind: Annotated[Literal["explanation", "progress_update", "completion_report", "survey_response", "information_request"], Form()],
    body: Annotated[str, Form(min_length=10, max_length=5000)],
    expected_completion: Annotated[date | None, Form()] = None,
    answers: Annotated[str | None, Form(max_length=40000)] = None,
    uploads: Uploads = [],  # noqa: B006 - FastAPI copies defaults
):
    parsed = None
    if answers:
        try:
            parsed = json.loads(answers)
        except ValueError:
            parsed = 0
        if not isinstance(parsed, list) or not all(isinstance(a, str) for a in parsed):
            raise api_error(422, "validation", "Answers must be a list of texts.")
    if len(body.strip()) < 10:
        raise api_error(422, "validation", "Please write at least 10 characters.")
    return tasks.respond(db, settings, actor, reference, kind=kind, body=body.strip(), expected_completion=expected_completion, answers=parsed,
                         raws=await read_files(uploads, settings))


@workspace_router.get("/tasks/{reference}/files/{file_id}")
def workspace_file(reference: Ref, file_id: uuid.UUID, actor: RecipientActor, db: DB, settings: Cfg):
    f = tasks.find_file(tasks.get_for_recipient(db, actor, reference), file_id)
    return file_response(settings, f.stored_name, f.content_type, f.original_name)


@workspace_router.get("/tasks/{reference}/complaint-photos/{attachment_id}")
def workspace_photo(reference: Ref, attachment_id: uuid.UUID, actor: RecipientActor, db: DB, settings: Cfg):
    t = tasks.get_for_recipient(db, actor, reference)
    if t.complaint is None:
        raise api_error(404, "not_found", "Attachment not found.")
    return _photo(settings, complaints.attachment(db, t.complaint, attachment_id))


@workspace_router.get("/announcements/{announcement_id}/attachment")
def workspace_announcement_file(announcement_id: int, actor: RecipientActor, db: DB, settings: Cfg):
    return _announcement_file(settings, announcements.visible(db, announcement_id, actor))


# ---------- public ----------

@public_router.get("")
def public_announcements(db: DB):
    return announcements.for_citizens(db)


@public_router.get("/{announcement_id}/attachment")
def public_announcement_file(announcement_id: int, db: DB, settings: Cfg):
    return _announcement_file(settings, announcements.visible(db, announcement_id, None))


# ---------- the Deputy Mayor's workspace ----------

DeputyView = Literal[deputy.VIEWS]  # type: ignore[valid-type]
Kinds = Literal["explanation", "progress_update", "completion_report", "survey_response", "information_request", "observation", "extension_request"]


@deputy_router.get("/overview")
def deputy_overview(actor: DeputyActor, db: DB, settings: Cfg):
    return {"profile": profiles.profile_out(actor.auth), **deputy.overview(db, settings, actor)}


@deputy_router.get("/badges")
def deputy_badges(actor: DeputyActor, db: DB):
    return deputy.badges(db, actor)


@deputy_router.get("/tasks")
def deputy_tasks(actor: DeputyActor, db: DB, view: DeputyView | None = None, q: Text80 = None, limit: Limit = 25, offset: Offset = 0):
    return deputy.list_tasks(db, actor, view=view, q=q, limit=limit, offset=offset)


@deputy_router.get("/tasks/{reference}")
def deputy_task(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    return deputy.detail(db, settings, actor, reference)


@deputy_router.post("/tasks/{reference}/acknowledge")
def deputy_acknowledge(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    tasks.acknowledge(db, settings, actor, reference)
    return deputy.detail(db, settings, actor, reference)


@deputy_router.post("/tasks/{reference}/accept")
def deputy_accept(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    tasks.accept(db, settings, actor, reference)
    return deputy.detail(db, settings, actor, reference)


@deputy_router.post("/tasks/{reference}/start")
def deputy_start(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    tasks.start(db, settings, actor, reference)
    return deputy.detail(db, settings, actor, reference)


@deputy_router.post("/tasks/{reference}/respond")
async def deputy_respond(
    reference: Ref, actor: DeputyActor, db: DB, settings: Cfg, kind: Annotated[Kinds, Form()],
    body: Annotated[str, Form(min_length=10, max_length=5000)],
    expected_completion: Annotated[date | None, Form()] = None,
    answers: Annotated[str | None, Form(max_length=40000)] = None,
    uploads: Uploads = [],  # noqa: B006 - FastAPI copies defaults
):
    await workspace_respond(reference, actor, db, settings, kind, body, expected_completion, answers, uploads)
    return deputy.detail(db, settings, actor, reference)


@deputy_router.get("/tasks/{reference}/files/{file_id}")
def deputy_file(reference: Ref, file_id: uuid.UUID, actor: DeputyActor, db: DB, settings: Cfg):
    f = tasks.find_file(tasks.get_for_recipient(db, actor, reference), file_id)
    return file_response(settings, f.stored_name, f.content_type, f.original_name)


@deputy_router.get("/tasks/{reference}/complaint-photos/{attachment_id}")
def deputy_task_photo(reference: Ref, attachment_id: uuid.UUID, actor: DeputyActor, db: DB, settings: Cfg):
    t = tasks.get_for_recipient(db, actor, reference)
    if t.complaint is None:
        raise api_error(404, "not_found", "Attachment not found.")
    return _photo(settings, complaints.attachment(db, t.complaint, attachment_id))


@deputy_router.get("/complaints")
def deputy_complaints(actor: DeputyActor, db: DB, settings: Cfg, q: Text80 = None, category: ComplaintCategory | None = None, ward: WardQ = None,
                      view: Literal["unresolved", "resolved", "overdue", "important", "linked"] | None = None,
                      sort: Literal["newest", "oldest", "priority"] = "newest", limit: Limit = 25, offset: Offset = 0):
    return complaints.list_complaints(db, settings, status=None, view=view, sort=sort, limit=limit, offset=offset, q=q,
                                      category=category.value if category else None, ward=ward)


@deputy_router.get("/complaints/summary")
def deputy_complaint_summary(actor: DeputyActor, db: DB, settings: Cfg):
    return deputy.complaint_summary(db, settings)


@deputy_router.get("/complaints/recurring/{group_id}")
def deputy_recurring_detail(group_id: int, actor: DeputyActor, db: DB, settings: Cfg):
    return deputy.group_detail(db, settings, group_id)


@deputy_router.get("/complaints/{reference}")
def deputy_complaint(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    return deputy.complaint_detail(db, settings, reference)


@deputy_router.get("/complaints/{reference}/attachments/{attachment_id}")
def deputy_complaint_photo(reference: Ref, attachment_id: uuid.UUID, actor: DeputyActor, db: DB, settings: Cfg):
    return _photo(settings, complaints.attachment(db, complaints.get(db, reference), attachment_id))


@deputy_router.get("/ideas")
def deputy_ideas(actor: DeputyActor, db: DB, q: Text80 = None, category: IdeaCategory | None = None, ward: WardQ = None,
                 status_: Annotated[IdeaStatus | None, Query(alias="status")] = None, sort: Literal["newest", "supported"] = "newest",
                 limit: Limit = 25, offset: Offset = 0):
    return ideas.list_ideas(db, q=q, category=category.value if category else None, ward=ward, status=status_.value if status_ else None,
                            considered=False, sort=sort, limit=limit, offset=offset)


@deputy_router.get("/ideas/{reference}")
def deputy_idea(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    return deputy.idea_detail(db, settings, reference)


@deputy_router.get("/jan-awaaz/issues")
def deputy_issues(actor: DeputyActor, db: DB, q: Text80 = None, category: CivicCategory | None = None,
                  ward: Annotated[str | None, Query(pattern=r"^(citywide|[1-9][0-9]?)$")] = None,
                  state: Literal[("vimp", *civic.STATES)] | None = None,  # type: ignore[valid-type]
                  sort: Literal[civic.SORTS] = "priority", limit: Limit = 25, offset: Offset = 0):  # type: ignore[valid-type]
    return civic.list_issues(db, q=q, category=category.value if category else None, ward=ward, state=state, sort=sort, limit=limit, offset=offset)


@deputy_router.get("/jan-awaaz/priority")
def deputy_vimp(actor: DeputyActor, db: DB):
    return civic.vimp(db, 100)


@deputy_router.get("/jan-awaaz/issues/{reference}")
def deputy_issue(reference: Ref, actor: DeputyActor, db: DB, settings: Cfg):
    return deputy.issue_detail(db, settings, reference)


@deputy_router.get("/submissions")
def deputy_list_submissions(actor: DeputyActor, db: DB, status_: Annotated[Literal["submitted", "reviewed"] | None, Query(alias="status")] = None,
                            limit: Limit = 30, offset: Offset = 0):
    return deputy.list_submissions(db, status=status_, sender=ProfileType.DEPUTY_MAYOR, limit=limit, offset=offset)


@deputy_router.post("/submissions", status_code=status.HTTP_201_CREATED)
def deputy_submit(body: s.SubmissionIn, actor: DeputyActor, db: DB):
    return deputy.submit(db, actor, body)


@deputy_router.get("/notifications")
def deputy_notifications(actor: DeputyActor, db: DB, category: Literal[DEPUTY_NOTIFICATION_CATEGORIES] | None = None,  # type: ignore[valid-type]
                         unread: bool = False, limit: Limit = 30, offset: Offset = 0):
    notifications.refresh_deputy(db, actor)
    return notifications.list_all(db, category=category, unread_only=unread, limit=limit, offset=offset, audience=AUDIENCE_DEPUTY)


@deputy_router.patch("/notifications/{notification_id}/read")
def deputy_read(notification_id: int, actor: DeputyActor, db: DB):
    return {"updated": notifications.mark_read(db, notification_id, AUDIENCE_DEPUTY)}


@deputy_router.post("/notifications/read-all")
def deputy_read_all(actor: DeputyActor, db: DB):
    return {"updated": notifications.mark_read(db, None, AUDIENCE_DEPUTY)}


@deputy_router.get("/announcements/{announcement_id}/attachment")
def deputy_announcement_file(announcement_id: int, actor: DeputyActor, db: DB, settings: Cfg):
    return _announcement_file(settings, announcements.visible(db, announcement_id, actor))


# ---------- tasks a workspace sent: one set of routes per sender ----------

StatusQ = Annotated[TaskStatus | None, Query(alias="status")]
ParentQ = Annotated[str | None, Query(pattern=r"^[A-Za-z0-9-]{3,20}$")]


def _sender_routes(r: APIRouter, sender_actor, sender: str, base: str) -> None:
    """The sender's side of its own tasks. Every route finds the task with tasks.get_for_sender(sender): a task
    another workspace sent answers 404. The sender's rules (what it may send, to whom) are in tasks.SENDER_RULES."""
    area = tasks.SENDER_AREA[sender]

    def detail(db: Session, settings: Settings, reference: str) -> dict:
        return tasks.detail_out(db, settings, tasks.get_for_sender(db, sender, reference), area, as_sender=True)

    @r.get(base, name=f"{sender}_sent_list")
    def sent_list(actor: sender_actor, db: DB, q: Text80 = None, view: Literal[tasks.VIEWS] | None = None,  # type: ignore[valid-type]
                  ward: WardQ = None, recipient: RecipientQ = None, request_type: TaskType | None = None, status_: StatusQ = None,
                  parent: ParentQ = None, limit: Limit = 25, offset: Offset = 0):
        return tasks.list_tasks(db, view=view, q=q, sender=sender, ward=ward, recipient=recipient, request_type=request_type.value if request_type else None,
                                status=status_.value if status_ else None, parent=parent, limit=limit, offset=offset)

    @r.post(base, status_code=status.HTTP_201_CREATED, name=f"{sender}_sent_create")
    def sent_create(body: s.TaskIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.create(db, settings, actor, body)

    @r.get(f"{base}/prefill", name=f"{sender}_sent_prefill")
    def sent_prefill(actor: sender_actor, db: DB, settings: Cfg, request_type: TaskType, kind: RelKind | None = None,
                     ref: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9-]{1,20}$")] = None, lang: s.Lang = "en"):
        if request_type not in tasks.SENDER_RULES[sender][0]:
            raise api_error(422, "request_type_not_allowed", "This kind of task cannot be sent from this workspace.")
        related = s.RelatedIn(kind=kind, ref=ref) if kind and ref else None
        return tasks.prefill(db, settings, request_type, related, lang, sender=sender)

    @r.get(f"{base}/monitoring", name=f"{sender}_sent_monitoring")
    def sent_monitoring(actor: sender_actor, db: DB):
        return tasks.monitoring(db, sender)

    @r.get(f"{base}/{{reference}}", name=f"{sender}_sent_detail")
    def sent_detail(reference: Ref, actor: sender_actor, db: DB, settings: Cfg):
        return detail(db, settings, reference)

    @r.post(f"{base}/{{reference}}/send", name=f"{sender}_sent_send")
    def sent_send(reference: Ref, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.send(db, settings, actor, reference)

    @r.post(f"{base}/{{reference}}/request-response", name=f"{sender}_sent_return")
    def sent_return(reference: Ref, body: s.RemarksRequiredIn, actor: sender_actor, db: DB, settings: Cfg):
        """Returned for clarification, or the answer to the recipient's question."""
        return tasks.mayor_action(db, settings, actor, reference, TaskStatus.AWAITING_RESPONSE, body.remarks)

    @r.post(f"{base}/{{reference}}/complete", name=f"{sender}_sent_complete")
    def sent_complete(reference: Ref, body: s.RemarksIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.mayor_action(db, settings, actor, reference, TaskStatus.COMPLETED, body.remarks)

    @r.post(f"{base}/{{reference}}/close", name=f"{sender}_sent_close")
    def sent_close(reference: Ref, body: s.RemarksIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.mayor_action(db, settings, actor, reference, TaskStatus.CLOSED, body.remarks)

    @r.post(f"{base}/{{reference}}/cancel", name=f"{sender}_sent_cancel")
    def sent_cancel(reference: Ref, body: s.RemarksRequiredIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.mayor_action(db, settings, actor, reference, TaskStatus.CANCELLED, body.remarks)

    @r.post(f"{base}/{{reference}}/priority", name=f"{sender}_sent_priority")
    def sent_priority(reference: Ref, body: s.TaskPriorityIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.set_priority(db, settings, actor, reference, body.priority, body.remarks)

    @r.post(f"{base}/{{reference}}/instruction", name=f"{sender}_sent_instruction")
    def sent_instruction(reference: Ref, body: s.RemarksRequiredIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.instruct(db, settings, actor, reference, body.remarks)

    @r.post(f"{base}/{{reference}}/extension", name=f"{sender}_sent_extension")
    def sent_extension(reference: Ref, body: s.ExtensionDecisionIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.decide_extension(db, settings, actor, reference, body.approve, body.due_date, body.remarks)

    @r.post(f"{base}/{{reference}}/escalate", name=f"{sender}_sent_escalate")
    def sent_escalate(reference: Ref, body: s.RemarksRequiredIn, actor: sender_actor, db: DB, settings: Cfg):
        return tasks.escalate(db, settings, actor, reference, body.remarks)

    @r.post(f"{base}/{{reference}}/files", name=f"{sender}_sent_add_files")
    async def sent_add_files(reference: Ref, actor: sender_actor, db: DB, settings: Cfg, uploads: Uploads):
        return tasks.add_files(db, settings, actor, reference, await read_files(uploads, settings))

    @r.get(f"{base}/{{reference}}/files/{{file_id}}", name=f"{sender}_sent_file")
    def sent_file(reference: Ref, file_id: uuid.UUID, actor: sender_actor, db: DB, settings: Cfg):
        f = tasks.find_file(tasks.get_for_sender(db, sender, reference), file_id)
        return file_response(settings, f.stored_name, f.content_type, f.original_name)


# The Deputy Mayor's requests to the Commissioner's office.
_sender_routes(deputy_router, DeputyActor, ProfileType.DEPUTY_MAYOR, "/sent/tasks")


@deputy_router.get("/sent/recipients")
def deputy_sent_recipients(actor: DeputyActor, db: DB, settings: Cfg):
    """Only the Commissioner's office: the Deputy Mayor's tasks go there (tasks.SENDER_RULES)."""
    return recipients.directory_for(db, settings, ProfileType.DEPUTY_MAYOR)


# ---------- the Commissioner's workspace ----------

from app.modules.mayor import commissioner  # noqa: E402 - kept beside its routes

C = ProfileType.COMMISSIONER
DeptCode = Annotated[str, Path(pattern=r"^[a-z0-9_]{2,40}$")]


@commissioner_router.get("/overview")
def commissioner_overview(actor: CommissionerActor, db: DB, settings: Cfg):
    return {"profile": profiles.profile_out(actor.auth), **commissioner.overview(db, settings, actor)}


@commissioner_router.get("/badges")
def commissioner_badges(actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.badges(db, settings, actor)


@commissioner_router.get("/recipients")
def commissioner_recipients(actor: CommissionerActor, db: DB, settings: Cfg):
    """Only the departments: the Commissioner's tasks go to departments (tasks.SENDER_RULES)."""
    return recipients.directory_for(db, settings, C)


@commissioner_router.get("/audit")
def commissioner_audit(actor: CommissionerActor, db: DB, limit: Limit = 50, offset: Offset = 0):
    return commissioner.audit_log(db, actor, limit, offset)


# Leadership assignments: the Mayor's and the Deputy Mayor's tasks addressed to the Commissioner's office.

@commissioner_router.get("/leadership/tasks")
def commissioner_leadership(actor: CommissionerActor, db: DB, view: DeputyView | None = None,
                            sender: Literal["mayor", "deputy_mayor"] | None = None, q: Text80 = None, limit: Limit = 25, offset: Offset = 0):
    return commissioner.list_leadership(db, actor, view=view, sender=sender, q=q, limit=limit, offset=offset)


@commissioner_router.get("/leadership/tasks/{reference}")
def commissioner_leadership_task(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.leadership_detail(db, settings, actor, reference)


@commissioner_router.post("/leadership/tasks/{reference}/acknowledge")
def commissioner_acknowledge(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    tasks.acknowledge(db, settings, actor, reference)
    return commissioner.leadership_detail(db, settings, actor, reference)


@commissioner_router.post("/leadership/tasks/{reference}/accept")
def commissioner_accept(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    tasks.accept(db, settings, actor, reference)
    return commissioner.leadership_detail(db, settings, actor, reference)


@commissioner_router.post("/leadership/tasks/{reference}/start")
def commissioner_start(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    tasks.start(db, settings, actor, reference)
    return commissioner.leadership_detail(db, settings, actor, reference)


@commissioner_router.post("/leadership/tasks/{reference}/respond")
async def commissioner_respond(
    reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg, kind: Annotated[Kinds, Form()],
    body: Annotated[str, Form(min_length=10, max_length=5000)],
    expected_completion: Annotated[date | None, Form()] = None,
    answers: Annotated[str | None, Form(max_length=40000)] = None,
    uploads: Uploads = [],  # noqa: B006 - FastAPI copies defaults
):
    await workspace_respond(reference, actor, db, settings, kind, body, expected_completion, answers, uploads)
    return commissioner.leadership_detail(db, settings, actor, reference)


@commissioner_router.post("/leadership/tasks/{reference}/delegate", status_code=status.HTTP_201_CREATED)
def commissioner_delegate(reference: Ref, body: s.TaskIn, actor: CommissionerActor, db: DB, settings: Cfg):
    """A departmental task linked to this leadership task. The leadership task itself is not changed."""
    return tasks.delegate(db, settings, actor, reference, body)


@commissioner_router.get("/leadership/tasks/{reference}/files/{file_id}")
def commissioner_leadership_file(reference: Ref, file_id: uuid.UUID, actor: CommissionerActor, db: DB, settings: Cfg):
    f = commissioner.file_of(db, reference, file_id, sent=False, actor=actor)
    return file_response(settings, f.stored_name, f.content_type, f.original_name)


@commissioner_router.get("/leadership/tasks/{reference}/complaint-photos/{attachment_id}")
def commissioner_leadership_photo(reference: Ref, attachment_id: uuid.UUID, actor: CommissionerActor, db: DB, settings: Cfg):
    t = tasks.get_for_recipient(db, actor, reference)
    if t.complaint is None:
        raise api_error(404, "not_found", "Attachment not found.")
    return _photo(settings, complaints.attachment(db, t.complaint, attachment_id))


# Administrative tasks: the Commissioner's own tasks to departments.
_sender_routes(commissioner_router, CommissionerActor, C, "/tasks")


@commissioner_router.get("/tasks/{reference}/complaint-photos/{attachment_id}")
def commissioner_sent_photo(reference: Ref, attachment_id: uuid.UUID, actor: CommissionerActor, db: DB, settings: Cfg):
    t = tasks.get_for_sender(db, C, reference)
    if t.complaint is None:
        raise api_error(404, "not_found", "Attachment not found.")
    return _photo(settings, complaints.attachment(db, t.complaint, attachment_id))


# Departments: the platform's proposed routing categories.

@commissioner_router.get("/departments")
def commissioner_departments(actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.list_departments(db, settings)


@commissioner_router.get("/departments/{code}")
def commissioner_department(code: DeptCode, actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.department_detail(db, settings, code)


# Complaints: read, and acted on through departmental tasks and submissions to the Mayor. Nothing here changes a complaint.

@commissioner_router.get("/complaints")
def commissioner_complaints(
    actor: CommissionerActor, db: DB, settings: Cfg, q: Text80 = None, category: ComplaintCategory | None = None, ward: WardQ = None,
    location: Text80 = None, department: Annotated[str | None, Query(pattern=r"^[a-z0-9_]{2,40}$")] = None,
    status_: Annotated[ComplaintStatus | None, Query(alias="status")] = None,
    view: Literal["unresolved", "overdue", "resolved", "rejected", "important", "linked"] | None = None,
    submitted_from: date | None = None, submitted_to: date | None = None, priority: s.Priority | None = None,
    min_days: Days = None, sort: Literal["newest", "oldest", "priority"] = "newest", limit: Limit = 25, offset: Offset = 0,
):
    return complaints.list_complaints(
        db, settings, status=status_.value if status_ else None, view=view, sort=sort, limit=limit, offset=offset, q=q,
        category=category.value if category else None, ward=ward, location=location, department=department,
        submitted_from=submitted_from, submitted_to=submitted_to, priority=priority, min_days=min_days)


@commissioner_router.get("/complaints/summary")
def commissioner_complaint_summary(actor: CommissionerActor, db: DB, settings: Cfg):
    return deputy.complaint_summary(db, settings)


@commissioner_router.get("/complaints/by-prabhag")
def commissioner_by_prabhag(actor: CommissionerActor, db: DB, settings: Cfg):
    return complaints.by_ward(db, settings)


@commissioner_router.get("/complaints/recurring")
def commissioner_recurring(actor: CommissionerActor, db: DB, settings: Cfg, category: ComplaintCategory | None = None, ward: WardQ = None, days: Days = None):
    return {"min_complaints": settings.recurring_min_complaints,
            "items": complaints.list_groups(db, settings, category=category.value if category else None, ward=ward, days=days)}


@commissioner_router.get("/complaints/recurring/{group_id}")
def commissioner_recurring_detail(group_id: int, actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.group_detail(db, settings, group_id)


@commissioner_router.get("/complaints/{reference}")
def commissioner_complaint(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.complaint_detail(db, settings, reference)


@commissioner_router.get("/complaints/{reference}/attachments/{attachment_id}")
def commissioner_complaint_photo(reference: Ref, attachment_id: uuid.UUID, actor: CommissionerActor, db: DB, settings: Cfg):
    return _photo(settings, complaints.attachment(db, complaints.get(db, reference), attachment_id))


# Civic issues: the Idea Bank and Jan Awaaz, read only.

@commissioner_router.get("/ideas")
def commissioner_ideas(actor: CommissionerActor, db: DB, q: Text80 = None, category: IdeaCategory | None = None, ward: WardQ = None,
                       status_: Annotated[IdeaStatus | None, Query(alias="status")] = None, sort: Literal["newest", "supported"] = "newest",
                       limit: Limit = 25, offset: Offset = 0):
    return ideas.list_ideas(db, q=q, category=category.value if category else None, ward=ward, status=status_.value if status_ else None,
                            considered=False, sort=sort, limit=limit, offset=offset)


@commissioner_router.get("/ideas/{reference}")
def commissioner_idea(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.idea_detail(db, settings, reference)


@commissioner_router.get("/jan-awaaz/issues")
def commissioner_issues(actor: CommissionerActor, db: DB, q: Text80 = None, category: CivicCategory | None = None,
                        ward: Annotated[str | None, Query(pattern=r"^(citywide|[1-9][0-9]?)$")] = None,
                        state: Literal[("vimp", *civic.STATES)] | None = None,  # type: ignore[valid-type]
                        sort: Literal[civic.SORTS] = "priority", limit: Limit = 25, offset: Offset = 0):  # type: ignore[valid-type]
    return civic.list_issues(db, q=q, category=category.value if category else None, ward=ward, state=state, sort=sort, limit=limit, offset=offset)


@commissioner_router.get("/jan-awaaz/priority")
def commissioner_vimp(actor: CommissionerActor, db: DB):
    return civic.vimp(db, 100)


@commissioner_router.get("/jan-awaaz/issues/{reference}")
def commissioner_issue(reference: Ref, actor: CommissionerActor, db: DB, settings: Cfg):
    return commissioner.issue_detail(db, settings, reference)


# Funds: published records only.

@commissioner_router.get("/funds")
def commissioner_funds(actor: CommissionerActor, db: DB, dataset: Literal["official", "demo"] = "official"):
    return commissioner.funds_monitor(db, dataset)


# Reports: counts of this portal's own records. Never a report submitted to KMC.

@commissioner_router.get("/reports")
def commissioner_report(actor: CommissionerActor, db: DB, settings: Cfg, start: date | None = None, end: date | None = None,
                        department: Annotated[str | None, Query(pattern=r"^[a-z0-9_]{2,40}$")] = None, ward: WardQ = None, status_: StatusQ = None):
    if start and end and start > end:
        raise api_error(422, "validation", "The start date must be before the end date.")
    return commissioner.report(db, settings, actor, start=start, end=end, department=department, ward=ward, status=status_.value if status_ else None)


# Submissions to the Mayor: observations, recommendations, findings, verification flags, performance summaries.

@commissioner_router.get("/submissions")
def commissioner_submissions(actor: CommissionerActor, db: DB, status_: Annotated[Literal["submitted", "reviewed"] | None, Query(alias="status")] = None,
                             limit: Limit = 30, offset: Offset = 0):
    return deputy.list_submissions(db, status=status_, sender=C, limit=limit, offset=offset)


@commissioner_router.post("/submissions", status_code=status.HTTP_201_CREATED)
def commissioner_submit(body: s.CommissionerSubmissionIn, actor: CommissionerActor, db: DB):
    return deputy.create_submission(db, actor, body.kind, body.related.kind, body.related.ref, body.body)


# Notifications of the Commissioner's own workspace.

@commissioner_router.get("/notifications")
def commissioner_notifications(actor: CommissionerActor, db: DB, settings: Cfg,
                               category: Literal[COMMISSIONER_NOTIFICATION_CATEGORIES] | None = None,  # type: ignore[valid-type]
                               unread: bool = False, limit: Limit = 30, offset: Offset = 0):
    notifications.refresh_commissioner(db, settings, actor)
    return notifications.list_all(db, category=category, unread_only=unread, limit=limit, offset=offset, audience=AUDIENCE_COMMISSIONER)


@commissioner_router.patch("/notifications/{notification_id}/read")
def commissioner_read(notification_id: int, actor: CommissionerActor, db: DB):
    return {"updated": notifications.mark_read(db, notification_id, AUDIENCE_COMMISSIONER)}


@commissioner_router.post("/notifications/read-all")
def commissioner_read_all(actor: CommissionerActor, db: DB):
    return {"updated": notifications.mark_read(db, None, AUDIENCE_COMMISSIONER)}


@commissioner_router.get("/announcements/{announcement_id}/attachment")
def commissioner_announcement_file(announcement_id: int, actor: CommissionerActor, db: DB, settings: Cfg):
    return _announcement_file(settings, announcements.visible(db, announcement_id, actor))
