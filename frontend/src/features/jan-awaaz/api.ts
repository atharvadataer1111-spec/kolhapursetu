/** Types mirrored from the Jan Awaaz API (/api/v1/jan-awaaz and /api/v1/admin/jan-awaaz). */

export const JA_CATEGORIES = [
  "roads_potholes",
  "water_supply",
  "drainage_sewage",
  "garbage_management",
  "public_sanitation",
  "streetlights",
  "public_transport",
  "traffic_road_safety",
  "public_health",
  "parks_public_spaces",
  "environment",
  "encroachment_public_spaces",
  "infrastructure_facilities",
  "heritage_tourism",
  "other",
] as const;
export type JaCategory = (typeof JA_CATEGORIES)[number];

export type SupportStatus = "submitted" | "gaining_support" | "threshold_reached";
export const VERIFICATIONS = ["not_reviewed", "awaiting_review", "under_verification", "verified", "info_required", "duplicate", "rejected"] as const;
export type Verification = (typeof VERIFICATIONS)[number];
export const DISPATCH_STATUSES = [
  "pending_verification",
  "awaiting_dispatch",
  "submitted",
  "delivery_confirmed",
  "acknowledged",
  "action_initiated",
  "resolved",
  "returned_for_information",
  "unable_to_deliver",
  "declined",
  "closed",
] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];
/** One citizen-facing stage (computed by the server from the three independent dimensions). */
export type Stage =
  | "submitted"
  | "gaining_support"
  | "awaiting_verification"
  | "under_verification"
  | "info_required"
  | "rejected"
  | "duplicate"
  | "submitted_dispatch"
  | Exclude<DispatchStatus, "pending_verification" | "closed" | "submitted">;

export const FEED_STATUSES = ["gaining_support", "threshold_reached", "verified", "under_action", "resolved"] as const;
export type FeedStatus = (typeof FEED_STATUSES)[number];
export const FEED_SORTS = ["newest", "supported", "nearest", "priority"] as const;
export type FeedSort = (typeof FEED_SORTS)[number];

export type IssueSummary = {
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
  remaining: number;
  progress_percent: number;
  support_status: SupportStatus;
  verification_status: Verification;
  priority: "normal" | "high";
  stage: Stage;
  dispatch_status: DispatchStatus | null;
  photo_url: string | null;
  supported_by_me: boolean;
  is_mine: boolean;
  is_published: boolean;
};

export type HistoryEvent =
  | "created"
  | "support_started"
  | "support_milestone"
  | "threshold_reached"
  | "escalation_created"
  | "representation_generated"
  | "review_started"
  | "verified"
  | "info_requested"
  | "info_provided"
  | "rejected"
  | "duplicate"
  | "threshold_changed"
  | "dispatch_recorded"
  | "response_recorded";

export type HistoryEntry = {
  event: HistoryEvent;
  from_value: string | null;
  to_value: string | null;
  actor_role: "author" | "citizen" | "admin" | "system";
  reason: string | null;
  data: Record<string, unknown> | null;
  created_at: string;
};

export type RecipientReason = "mayor" | "deputy_mayor" | "commissioner" | "prabhag_corporator" | "category_department";
export type Recipient = {
  position: number;
  recipient_type: "office" | "corporator" | "department";
  identifier: string;
  name_en: string | null;
  name_mr: string | null;
  designation_en: string;
  designation_mr: string;
  ward: number | null;
  seat: string | null;
  reasons: RecipientReason[];
  is_verified: boolean;
  source_note: string | null;
};
export type RecipientNote = { code: "citywide_no_prabhag_corporators" | "no_department_for_category" | "office_without_current_holder" | "no_current_corporators"; office?: string; ward?: number; category?: string };

export type DispatchKind = "submitted" | "delivery_confirmed" | "unable_to_deliver";
export type ResponseKind = "acknowledged" | "action_initiated" | "resolved" | "returned_for_information" | "declined" | "other";
export const DISPATCH_METHODS = ["in_person", "post", "email", "official_portal", "other"] as const;
export type DispatchMethod = (typeof DISPATCH_METHODS)[number];

export type DispatchRecord = {
  kind: DispatchKind;
  attempt: number;
  method: DispatchMethod;
  occurred_on: string;
  reference: string;
  recipient_positions: number[] | null;
  created_at: string;
};
export type OfficialResponse = {
  kind: ResponseKind;
  attempt: number;
  received_on: string;
  from_office: string;
  official_reference: string;
  summary: string;
  created_at: string;
};

export type Escalation = {
  dispatch_status: DispatchStatus;
  attempt: number;
  threshold_reached_at: string;
  support_at_threshold: number;
  recipients: Recipient[];
  recipient_notes: RecipientNote[];
  representation_version: number;
  representation_kind: "draft" | "final";
  representation_generated_at: string;
  dispatch_records: DispatchRecord[];
  responses: OfficialResponse[];
};

export type IssueDetail = IssueSummary & {
  description: string;
  location_details: string | null;
  community_impact: string;
  requested_action: string;
  supporting_info: string | null;
  updated_at: string;
  threshold_reached_at: string | null;
  support_at_threshold: number | null;
  attachments: { id: string; content_type: string; width: number; height: number; url: string }[];
  history: HistoryEntry[];
  escalation: Escalation | null;
  duplicate_of: string | null;
  can_support: boolean;
  can_provide_info: boolean;
  support_closed: boolean;
};

export type IssueList = { items: IssueSummary[]; total: number; counts: Record<string, number> };
export type SupportState = {
  reference: string;
  supported: boolean;
  support_count: number;
  threshold_required: number;
  support_status: SupportStatus;
  threshold_reached: boolean;
};
export type Stats = {
  total_issues: number;
  unique_supporters: number;
  gaining_support: number;
  threshold_reached: number;
  verified: number;
  under_action_or_resolved: number;
};
export type Overview = { stats: Stats; featured: IssueSummary[] };

export type NotificationKind =
  | "support_milestone"
  | "threshold_reached"
  | "verification_started"
  | "verification_completed"
  | "info_requested"
  | "representation_prepared"
  | "dispatch_status_changed"
  | "official_response";
export type JaNotification = {
  id: number;
  kind: NotificationKind;
  key: string;
  params: Record<string, string | number> | null;
  reference: string;
  title: string;
  created_at: string;
  read: boolean;
};
export type MyActivity = { raised: IssueSummary[]; supported: IssueSummary[]; notifications: JaNotification[]; unread: number };

export type RepresentationContent = {
  reference: string;
  version: number;
  kind: "draft" | "final";
  generated_at: string;
  title: string;
  category: JaCategory;
  scope: "prabhag" | "citywide";
  ward: number | null;
  location: string;
  location_details: string | null;
  description: string;
  community_impact: string;
  requested_action: string;
  supporting_info: string | null;
  raised_on: string;
  support_count: number;
  support_at_threshold: number;
  threshold_required: number;
  threshold_reached_at: string;
  verification_status: Verification;
  photos: { id: string; url: string; width: number; height: number }[];
  recipients: Recipient[];
  recipient_notes: RecipientNote[];
};
export type RepresentationVersion = { version: number; kind: "draft" | "final"; created_at: string };
export type Representation = { version: number; kind: "draft" | "final"; created_at: string; content: RepresentationContent; versions: RepresentationVersion[] };

// ---------- administration ----------

export type AdminSummary = IssueSummary & { threshold_reached_at: string | null; below_threshold_now: boolean };
export type AdminIssueList = { items: AdminSummary[]; total: number };
export type AdminOverview = {
  threshold_reached: number;
  awaiting_verification: number;
  verified: number;
  awaiting_dispatch: number;
  submitted: number;
  delivery_confirmed: number;
  acknowledged: number;
  action_initiated: number;
  resolved: number;
  other_outcomes: number;
  moderation_open: number;
};
export type SupportIntegrity = {
  supporters: number;
  support_events: number;
  withdrawals: number;
  supporters_in_issue_prabhag: number;
  supporters_with_new_accounts: number;
  events_last_24h: number;
  by_day: { day: string; support: number; withdraw: number }[];
};
export type AdminIssueDetail = {
  issue: IssueDetail;
  history: (HistoryEntry & { actor_name: string | null })[];
  integrity: SupportIntegrity;
  duplicate_candidates: IssueSummary[];
  representations: RepresentationVersion[];
  dispatch_records: (DispatchRecord & { evidence_note: string; recorded_by: string | null })[];
  allowed_dispatch_events: (DispatchKind | ResponseKind)[];
  allowed_verification: Verification[];
  author_home_ward: number | null;
  author_account_days: number;
};
export type ThresholdConfig = {
  id: number;
  category: JaCategory | null;
  scope: "prabhag" | "citywide";
  ward: number | null;
  required_supporters: number;
  effective_from: string;
  is_active: boolean;
  reason: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};
export type Department = {
  id: number;
  code: string;
  name_en: string;
  name_mr: string;
  categories: JaCategory[];
  is_verified: boolean;
  source_url: string | null;
  notes: string | null;
  is_active: boolean;
  position: number;
};
export type AuditEntry = {
  id: number;
  entity: "threshold_config" | "department";
  entity_id: string;
  action: "create" | "update";
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string;
  actor: string | null;
  created_at: string;
};

export const JA_LIMITS = {
  title: [10, 120],
  description: [40, 5000],
  location: [3, 200],
  locationDetails: 500,
  impact: [20, 2000],
  requested: [20, 2000],
  supporting: 2000,
  information: [20, 2000],
} as const;
