/** Types mirrored from the official-profile APIs (/profiles, /mayor, /deputy-mayor, /commissioner, /workspace, /announcements). */
import { useCallback, useEffect, useState } from "react";
import { api, type ComplaintCategory, type ComplaintHistoryEntry, type ComplaintRecipient, type ComplaintStatus } from "~/lib/api";
import type { IdeaCategory, IdeaHistoryEntry, IdeaStatus } from "~/features/ideas/api";
import type { DispatchStatus, Escalation, HistoryEntry, JaCategory, Stage, Verification } from "~/features/jan-awaaz/api";

/** "department": a demonstration desk of one department (no person), granted by the CLI like every profile. */
export type ProfileType = "mayor" | "deputy_mayor" | "commissioner" | "nagarsevak" | "department";
export type Profile = {
  id: number;
  type: ProfileType;
  /** Id in the shared representatives data ("mayor", "w10-d"), used for the photograph and designation. */
  code: string;
  name_en: string;
  name_mr: string;
  ward: number | null;
  seat: string | null;
  is_demo: boolean;
  department?: { code: string; is_verified: boolean };
};
export type ProfileState ={ account_name: string; profiles: Profile[]; active: Profile | null; previous: Profile | null };

export const PRIORITIES = ["normal", "important", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
/** What each sending workspace may use (the server enforces the same lists: tasks.SENDER_RULES). */
export const MAYOR_TASK_TYPES = [
  "platform_task",
  "explanation_request",
  "progress_report_request",
  "inspection_request",
  "ward_survey_request",
  "department_coordination",
  "coordination_message",
  "feasibility_assessment",
] as const;
export const DEPUTY_TASK_TYPES = MAYOR_TASK_TYPES.filter((x) => x !== "ward_survey_request");
export const COMMISSIONER_TASK_TYPES = [
  "complaint_investigation",
  "field_inspection",
  "maintenance_work",
  "public_health_work",
  "water_supply_work",
  "drainage_work",
  "road_repair",
  "sanitation_work",
  "street_lighting_work",
  "department_report",
  "department_survey",
  "admin_coordination",
] as const;
export const TASK_TYPES = [...MAYOR_TASK_TYPES, ...COMMISSIONER_TASK_TYPES] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export type SenderProfile = "mayor" | "deputy_mayor" | "commissioner";
export type TaskSender = { profile: SenderProfile; code: string | null; name_en: string | null; name_mr: string | null };
export type LinkedTask = {
  reference: string;
  title: string;
  request_type: TaskType;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  overdue: boolean;
  recipient: TaskRecipient;
  created_at: string;
  latest_response: { kind: ResponseKind; created_at: string } | null;
};
export const TASK_STATUSES = [
  "draft",
  "created",
  "awaiting_response",
  "accepted",
  "in_progress",
  "info_requested",
  "response_submitted",
  "completed",
  "closed",
  "cancelled",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_VIEWS = ["active", "pending", "overdue", "submitted", "completed", "drafts"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

export type TaskRecipient = {
  id: string;
  type: "office" | "corporator" | "department";
  code: string;
  name_en: string;
  name_mr: string;
  title_en: string | null;
  title_mr: string | null;
  ward: number | null;
  seat: string | null;
  seat_mr: string | null;
  is_verified: boolean;
};
export type DirectoryEntry = TaskRecipient & { has_access: boolean };

export type RelatedKind = "complaint" | "idea" | "issue" | "group";
export type RelatedRecord = { kind: RelatedKind; ref: string; title: string; category: string; status: string; ward: number | null };
export type FileOut = { id: string; name: string; content_type: string; size_bytes: number; url: string };

export type TaskRow = {
  reference: string;
  request_type: TaskType;
  title: string;
  priority: Priority;
  status: TaskStatus;
  due_date: string | null;
  overdue: boolean;
  ward: number | null;
  recipient: TaskRecipient;
  related: RelatedRecord | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  response_count: number;
  acknowledged_at: string | null;
  file_count: number;
  sender: TaskSender;
  latest_response: { kind: ResponseKind; created_at: string } | null;
  linked_tasks: number;
};
export type Survey = { objective: string; questions: string[]; evidence_required: boolean };
export const RESPONSE_KINDS = ["explanation", "progress_update", "completion_report", "survey_response", "information_request", "observation", "extension_request"] as const;
export type ResponseKind = (typeof RESPONSE_KINDS)[number];
export type TaskResponse = {
  id: number;
  kind: ResponseKind;
  body: string;
  answers: { question: string; answer: string }[] | null;
  expected_completion: string | null;
  created_at: string;
  profile: ProfileType;
  is_demo: boolean;
  files: FileOut[];
};
export type TaskEvent = {
  kind: "created" | "status" | "response" | "attachment" | "note" | "acknowledged" | "priority" | "extension" | "delegated" | "escalated";
  from_status: TaskStatus | null;
  to_status: TaskStatus | null;
  actor_profile: ProfileType;
  remarks: string | null;
  /** priority: {from, to}; extension: {decision, from, to}; response: {kind}. */
  details: Record<string, string | number | null> | null;
  created_at: string;
};
export type TaskDetail = TaskRow & {
  instructions: string;
  survey: Survey | null;
  finished_at: string | null;
  allowed: TaskStatus[];
  files: FileOut[];
  responses: TaskResponse[];
  events: TaskEvent[];
  recipient_has_access: boolean;
  pending_extension: { response_id: number; requested_date: string | null; reason: string; created_at: string } | null;
  /** Departmental tasks created to carry this task out (their progress only). */
  children: LinkedTask[];
  /** Sender's view only: the leadership task this one carries out. */
  parent?: { reference: string; title: string; sender: TaskSender } | null;
  /** Sender only. */
  notes?: string | null;
  /** Recipient only: the matter itself, without the citizen. */
  complaint?: {
    reference: string;
    title: string;
    description: string;
    category: ComplaintCategory;
    ward: number;
    location: string;
    status: ComplaintStatus;
    created_at: string;
    photos: { id: string; url: string }[];
  };
  group?: { category: ComplaintCategory; ward: number; location: string; complaints: { reference: string; title: string; location: string; status: ComplaintStatus }[] };
};
export type TaskList = { items: TaskRow[]; total: number; counts: Record<TaskView | "all", number> };
export type Prefill = {
  request_type: TaskType;
  title: string;
  instructions: string;
  recipient: string;
  priority: Priority;
  ward: number | null;
  due_date: string;
  related: { kind: RelatedKind; ref: string; title: string } | null;
  survey: Survey | null;
};
export type Monitoring = {
  by_recipient: { recipient: TaskRecipient; active: number; overdue: number }[];
  by_ward: { ward: number | null; active: number; overdue: number }[];
};

export type DepartmentRef = { code: string; name_en: string; name_mr: string; is_verified: boolean };
export type ReviewStatus = "not_reviewed" | "under_review" | "clarification_requested" | "reviewed";
export type ComplaintRow = {
  reference: string;
  title: string;
  category: ComplaintCategory;
  ward: number;
  location: string;
  status: ComplaintStatus;
  created_at: string;
  updated_at: string;
  recipient: ComplaintRecipient;
  attachment_count: number;
  is_demo: boolean;
  priority: Priority;
  monitoring: boolean;
  review_status: ReviewStatus;
  overdue: boolean;
  pending_days: number | null;
  resolved_at: string | null;
  department: DepartmentRef | null;
  open_tasks: number;
};
export type ComplaintCounts = Record<ComplaintStatus | "all" | "overdue", number>;
export type MayorComplaintList = { items: ComplaintRow[]; total: number; counts: ComplaintCounts; overdue_days: number };
export type MayorComplaintDetail = ComplaintRow & {
  description: string;
  history: ComplaintHistoryEntry[];
  attachments: { id: string; url: string; width: number; height: number }[];
  tasks: TaskRow[];
  resolution: { resolved_at: string; remarks: string | null; recorded_by: "citizen" | "admin" | "official" | "system"; evidence: FileOut[]; has_evidence: boolean } | null;
  review: { status: ReviewStatus; note: string | null; updated_at: string | null };
  group: { id: number; location: string; review_status: GroupReview } | null;
  ideas: { reference: string; title: string }[];
  actions: { action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string }[];
};

export type GroupReview = "suggested" | "confirmed" | "dismissed";
export type Tally = {
  total: number;
  pending: number;
  in_progress: number;
  resolved: number;
  open: number;
  overdue: number;
  first_at: string | null;
  last_at: string | null;
  trend: { last_30_days: number; previous_30_days: number; direction: "rising" | "falling" | "steady" };
};
export type ProblemGroup = Tally & { id: number; category: ComplaintCategory; ward: number; location: string; review_status: GroupReview; priority: Priority };
export type Pattern = Tally & { category: ComplaintCategory; ward: number | null; month: string | null };
export type GroupDetail = ProblemGroup & { complaints: ComplaintRow[]; excluded: ComplaintRow[]; tasks: TaskRow[]; ideas: { reference: string; title: string }[] };

export type Problem = { kind: "complaint" | "group" | "issue"; ref: string; title: string; category: string; ward: number | null; location: string; status: string };
export type MatchReason = { code: "category" | "words" | "prabhag" | "location"; words?: string[] };
export type MayorIdeaRow = {
  reference: string;
  title: string;
  summary: string;
  category: IdeaCategory;
  ward: number | null;
  status: IdeaStatus;
  support_count: number;
  created_at: string;
  photo_url: string | null;
  for_consideration: boolean;
  link_count: number;
};
export type MayorIdeaList = { items: MayorIdeaRow[]; total: number; counts: Record<IdeaStatus | "all", number> };
export type MayorIdeaDetail = MayorIdeaRow & {
  description: string;
  expected_benefit: string;
  location: string | null;
  author_display: string | null;
  consideration_note: string | null;
  attachments: { id: string; url: string; width: number; height: number }[];
  history: IdeaHistoryEntry[];
  links: { id: number; problem: Problem; note: string | null; created_at: string }[];
  tasks: TaskRow[];
  suggestions: { problem: Problem; score: number; reasons: MatchReason[] }[];
};
export type IdeaMatches = { problem: Problem; ideas: { idea: MayorIdeaRow; score: number; reasons: MatchReason[] }[] };

export const CIVIC_STATES = [
  "receiving_support",
  "threshold_reached",
  "awaiting_verification",
  "verified",
  "representation_generated",
  "awaiting_dispatch",
  "submitted",
  "delivery_confirmed",
  "acknowledged",
  "action_initiated",
  "resolved",
] as const;
export type CivicState = (typeof CIVIC_STATES)[number];
export type CivicRow = {
  reference: string;
  title: string;
  summary: string;
  category: JaCategory;
  scope: "prabhag" | "citywide";
  ward: number | null;
  location: string;
  created_at: string;
  support_count: number;
  threshold_required: number;
  support_percent: number;
  verification_status: Verification;
  dispatch_status: DispatchStatus | null;
  stage: Stage;
  priority: "normal" | "high";
  photo_url: string | null;
  threshold_reached_at: string | null;
  support_at_threshold: number | null;
  is_published: boolean;
  vimp: boolean;
};
export type CivicList = { items: CivicRow[]; total: number; counts: Record<CivicState | "total" | "vimp", number> };
export type CivicDetail = CivicRow & {
  description: string;
  location_details: string | null;
  community_impact: string;
  requested_action: string;
  supporting_info: string | null;
  attachments: { id: string; url: string; width: number; height: number }[];
  history: HistoryEntry[];
  escalation: Escalation | null;
  tasks: TaskRow[];
  ideas: { reference: string; title: string }[];
};

export const ANNOUNCEMENT_TYPES = ["general", "service_update", "public_safety", "public_health", "event"] as const;
export type AnnouncementType = (typeof ANNOUNCEMENT_TYPES)[number];
export const AUDIENCES = ["everyone", "nagarsevaks", "officers", "citizens"] as const;
export type Audience = (typeof AUDIENCES)[number];
export type AnnouncementView = {
  id: number;
  title: string;
  message: string;
  type: AnnouncementType;
  priority: "important" | "urgent";
  audience: Audience;
  wards: number[] | null;
  publish_at: string | null;
  expires_at: string | null;
  is_demo: boolean;
  attachment: { name: string; content_type: string; url: string } | null;
};
export type Announcement = AnnouncementView & {
  state: "draft" | "scheduled" | "active" | "expired" | "archived";
  citizen_display: boolean;
  created_at: string;
  updated_at: string;
};

export type Overview = {
  complaints: { total: number; pending: number; under_review: number; in_progress: number; resolved: number; overdue: number };
  ideas: number;
  jan_awaaz: { total: number; threshold_reached: number; vimp: number };
  tasks: { active: number; awaiting_response: number; overdue: number; submitted: number };
  overdue_days: number;
};
export type PriorityItems = {
  vimp: CivicRow[];
  announcements: Announcement[];
  complaints: ComplaintRow[];
  recurring: ProblemGroup[];
  overdue_tasks: TaskRow[];
  awaiting_explanation: ComplaintRow[];
  responses: { id: number; kind: ResponseKind; body: string; created_at: string; task: TaskRow; is_demo: boolean }[];
};
export type Activity = {
  kind: "complaint_submitted" | "complaint_resolved" | "task_created" | "official_response" | "issue_escalated" | "idea_submitted";
  at: string;
  ref: string;
  title: string;
  ward: number | null;
  link: string;
};
export type Badges = { complaints: number; tasks: number; ideas: number; jan_awaaz: number; vimp: number; notifications: number };

export const NOTIFICATION_CATEGORIES = [
  "vimp_issue",
  "urgent_complaint",
  "overdue_complaint",
  "recurring_problem",
  "task_response",
  "survey_response",
  "task_overdue",
  "new_idea",
  "relevant_idea",
  "announcement",
  "deputy_submission",
] as const;
/** The Deputy Mayor's own notifications: what the Mayor did on tasks addressed to the Deputy Mayor. */
export const DEPUTY_NOTIFICATION_CATEGORIES = [
  "task_assigned",
  "task_urgent",
  "task_deadline",
  "task_returned",
  "task_reviewed",
  "task_instruction",
  "task_answer",
  "extension_decision",
  "announcement",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number] | (typeof DEPUTY_NOTIFICATION_CATEGORIES)[number];
export type MayorNotification = {
  id: number;
  category: NotificationCategory;
  priority: Priority;
  params: Record<string, string | number | null>;
  link: string;
  created_at: string;
  read: boolean;
};
export type NotificationList = { items: MayorNotification[]; total: number; unread: number; unread_by_category: Record<NotificationCategory, number> };
export type WorkspaceOverview = { profile: Profile; counts: Record<TaskView | "all", number>; announcements: AnnouncementView[] };

// ---------- Deputy Mayor ----------

export const DEPUTY_VIEWS = ["new", "accepted", "in_progress", "info_requested", "response_submitted", "completed", "overdue"] as const;
export type DeputyView = (typeof DEPUTY_VIEWS)[number];
export type DeputyCounts = Record<DeputyView | "all" | "high_priority" | "unacknowledged", number>;
export type DeputyTaskRow = TaskRow & { instructions: string };
export type DeputyTaskList = { items: DeputyTaskRow[]; total: number; counts: DeputyCounts };
export type DeputyBadges = { tasks: number; notifications: number; vimp: number };
export const SUBMISSION_KINDS = [
  "observation", "recommendation", "priority_request", "feasibility_request", "clarification",
  // the Commissioner's: reports and flags, never approvals
  "finding", "verification_flag", "department_summary", "escalation",
] as const;
export type SubmissionKind = (typeof SUBMISSION_KINDS)[number];
export type SubmissionRecordKind = RelatedKind | "department" | "project";
export type Submission = {
  id: number;
  kind: SubmissionKind;
  body: string;
  status: "submitted" | "reviewed";
  related: { kind: SubmissionRecordKind; ref: string; title: string; title_mr?: string; ward: number | null };
  created_at: string;
  mayor_reply: string | null;
  reviewed_at: string | null;
  is_demo: boolean;
  sender: "deputy_mayor" | "commissioner";
};
export type SubmissionList = { items: Submission[]; total: number; pending: number };
export type DeputyOverview = {
  profile: Profile;
  counts: DeputyCounts;
  priority_instructions: DeputyTaskRow[];
  upcoming: DeputyTaskRow[];
  notifications: MayorNotification[];
  unread: number;
  announcements: AnnouncementView[];
  vimp: number;
  submissions: { submitted: number; reviewed: number };
  sent: { active: number; submitted: number; overdue: number; completed: number };
  deadline_days: number;
};
/** What the Deputy Mayor sees of a record: own tasks listed, the Mayor's requests to others only counted. */
export type DeputyExtras = { other_tasks: number; submissions: Submission[] };
export type DeputyComplaintSummary = {
  total: number;
  resolved: number;
  overdue: number;
  unresolved: number;
  important: number;
  linked: number;
  overdue_days: number;
  by_prabhag: { ward: number; total: number; open: number; overdue: number }[];
  recurring: ProblemGroup[];
};

// ---------- Commissioner ----------

export const COMMISSIONER_NOTIFICATION_CATEGORIES = [
  "task_assigned", "task_urgent", "task_deadline", "task_returned", "task_reviewed", "task_instruction", "task_answer", "extension_decision",
  "task_response", "task_overdue", "urgent_complaint", "recurring_problem", "vimp_issue", "announcement",
] as const;
export type LeadershipCounts = DeputyCounts & { from_mayor: number; from_deputy: number };
export type LeadershipList = { items: DeputyTaskRow[]; total: number; counts: LeadershipCounts };
export type DepartmentCounts = Record<"assigned" | "new" | "accepted" | "in_progress" | "pending" | "awaiting_review" | "overdue" | "completed" | "high_priority" | "open", number>;
export type DepartmentRow = {
  code: string;
  name_en: string;
  name_mr: string;
  categories: string[];
  is_verified: boolean;
  source_url: string | null;
  /** Demonstration desks authorised for this department (no officer is named). */
  desks: number;
  counts: DepartmentCounts;
  latest_update: { kind: ResponseKind; created_at: string; reference: string; title: string } | null;
};
export type DepartmentTaskRow = TaskRow & { openable: boolean };
export type DepartmentDetail = DepartmentRow & {
  tasks: { active: DepartmentTaskRow[]; awaiting_review: DepartmentTaskRow[]; completed: DepartmentTaskRow[] };
  complaint_categories: ComplaintCategory[];
  complaints: MayorComplaintList | null;
  issues: CivicRow[];
  ideas: { reference: string; title: string; status: IdeaStatus; ward: number | null }[];
  evidence: (FileOut & { task: string; response_kind: ResponseKind; created_at: string })[];
  history: (TaskEvent & { task: { reference: string; title: string } })[];
  submissions: Submission[];
};
export type AttentionItem = {
  kind: "task" | "complaint" | "group" | "issue";
  reason: "overdue_assignment" | "urgent_assignment" | "overdue_department" | "awaiting_explanation" | "completion_review" | "priority_complaint" | "recurring" | "vimp";
  reference: string;
  title: string;
  priority: Priority;
  source: SenderProfile | "complaints" | "jan_awaaz";
  recipient?: TaskRecipient;
  date: string | null;
  due_date: string | null;
  overdue: boolean;
  ward?: number | null;
  link: string;
};
export type CommissionerWorkload = Record<
  "from_mayor" | "from_deputy" | "unacknowledged" | "in_progress" | "awaiting_department" | "awaiting_review" | "overdue_department" | "completed_department" | "completed_leadership" | "overdue_leadership" | "drafts",
  number
>;
export type CommissionerOverview = {
  profile: Profile;
  complaints: { total: number; pending: number; under_review: number; in_progress: number; resolved: number; rejected: number; high_priority: number; overdue: number; overdue_days: number };
  recurring: number;
  jan_awaaz: { total: number; vimp: number; threshold_reached: number };
  ideas_awaiting_review: number;
  workload: CommissionerWorkload;
  departments: DepartmentRow[];
  attention: AttentionItem[];
  notifications: MayorNotification[];
  unread: number;
  announcements: AnnouncementView[];
  submissions: { submitted: number; reviewed: number };
  deadline_days: number;
  is_demo: boolean;
};
export type CommissionerBadges = { tasks: number; complaints: number; civic: number; departments: number; notifications: number; vimp: number };
export type MeasureTotals = { budgeted: string | null; approved: string | null; released: string | null; expenditure: string | null };
export type FundsMonitor = {
  dataset: "official" | "demo";
  is_demo: boolean;
  budget: {
    financial_year: string;
    line_count: number;
    receipts_total: string;
    expenditure_total: string;
    source: { title_en: string; title_mr: string | null; publisher: string; url: string | null; retrieved_on: string | null; last_verified_on: string | null; is_demo: boolean };
    measures: { measure: "budgeted" | "approved" | "released" | "expenditure"; available: boolean; total: string | null; note: string }[];
  } | null;
  projects: {
    code: string;
    name_en: string;
    name_mr: string;
    category: string;
    ward: number | null;
    location: string;
    financial_year: string;
    status: string;
    totals: MeasureTotals;
    progress_percent: number | null;
    is_demo: boolean;
    verification_status: "verified" | "unverified";
    utilisation_percent: number | null;
    documents: number;
    gaps: ("no_expenditure" | "no_documents" | "no_progress_report")[];
    last_updated: string | null;
  }[];
  missing: { no_expenditure: number; no_documents: number; no_progress_report: number };
  city_totals: MeasureTotals | null;
};
export type CommissionerReport = {
  filters: { start: string | null; end: string | null; department: string | null; ward: number | null; status: string | null };
  departments: { code: string; name_en: string; name_mr: string; assigned: number; pending: number; overdue: number; completed: number; awaiting_review: number }[];
  wards: { ward: number; total: number; open: number; resolved: number; overdue: number }[];
  trend: { month: string; submitted: number; resolved: number }[];
  pending: TaskRow[];
  overdue: TaskRow[];
  leadership: Partial<Record<TaskStatus, number>>;
  jan_awaaz: Partial<Record<Verification, number>>;
  idea_feasibility: Partial<Record<TaskStatus, number>>;
  progress_reports: { kind: ResponseKind; body: string; created_at: string; task: { reference: string; title: string; openable: boolean } }[];
  generated_at: string;
  is_demo: boolean;
};

/** Load one API path; `null` = nothing to load. Answers for an earlier path are ignored. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: unknown }>({ path: null, data: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let cancelled = false;
    api<T>(path)
      .then((data) => !cancelled && setState({ path, data, error: null }))
      .catch((error: unknown) => !cancelled && setState({ path, data: null, error }));
    return () => {
      cancelled = true;
    };
  }, [path, version]);
  const current = state.path === path;
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback((data: T) => setState({ path, data, error: null }), [path]);
  // `last` keeps the previous answer on screen while new filters load.
  return { data: current ? state.data : null, last: state.data, error: current ? state.error : null, loading: path !== null && !current, reload, setData };
}
