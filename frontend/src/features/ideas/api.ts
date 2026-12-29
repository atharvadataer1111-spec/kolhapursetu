/** Types mirrored from the Idea Bank API (/api/v1/ideas). */

export const IDEA_CATEGORIES = [
  "roads_infrastructure",
  "public_transport",
  "water_conservation",
  "waste_management",
  "environment_cleanliness",
  "parks_public_spaces",
  "education",
  "public_health",
  "heritage_tourism",
  "digital_governance",
  "other",
] as const;
export type IdeaCategory = (typeof IDEA_CATEGORIES)[number];

export const IDEA_STATUSES = ["submitted", "under_review", "shortlisted", "forwarded", "accepted", "in_progress", "implemented", "not_accepted"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

/** Statuses that record a KMC decision: the API requires an official reference for them. */
export const OFFICIAL_DECISION_STATUSES: readonly IdeaStatus[] = ["accepted", "in_progress", "implemented"];

/** Mirrors the server's lifecycle (it enforces it; this only limits the admin form's choices). */
export const IDEA_TRANSITIONS: Record<IdeaStatus, IdeaStatus[]> = {
  submitted: ["under_review", "not_accepted"],
  under_review: ["shortlisted", "not_accepted"],
  shortlisted: ["forwarded", "not_accepted"],
  forwarded: ["accepted", "not_accepted"],
  accepted: ["in_progress", "implemented"],
  in_progress: ["implemented"],
  implemented: [],
  not_accepted: [],
};

export type IdeaSummary = {
  reference: string;
  title: string;
  summary: string;
  category: IdeaCategory;
  ward: number | null;
  status: IdeaStatus;
  support_count: number;
  created_at: string;
  photo_url: string | null;
  supported_by_me: boolean;
  is_mine: boolean;
  is_published: boolean;
  is_demo: boolean;
};

export type IdeaHistoryEntry = {
  action: "created" | "status" | "edited" | "unpublished" | "republished";
  from_status: IdeaStatus | null;
  to_status: IdeaStatus;
  changed_at: string;
  changed_by: "author" | "admin" | "system";
  remarks: string | null;
  official_reference: string | null;
};

export type IdeaDetail = IdeaSummary & {
  description: string;
  expected_benefit: string;
  location: string | null;
  updated_at: string;
  attachments: { id: string; content_type: string; width: number; height: number; url: string }[];
  history: IdeaHistoryEntry[];
  can_edit: boolean;
  can_support: boolean;
};

export type IdeaList = { items: IdeaSummary[]; total: number; counts: Record<string, number> };
export type SupportState = { reference: string; supported: boolean; support_count: number };

export const IDEA_LIMITS = { title: [10, 120], description: [40, 5000], benefit: [20, 2000], location: [3, 200] } as const;
