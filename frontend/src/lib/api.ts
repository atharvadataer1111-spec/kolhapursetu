/**
 * Client for the Kolhapur Setu API (FastAPI, proxied by Vite at /api so the app and the API
 * share one origin). The session is an httpOnly cookie the browser sends automatically; this
 * code never sees or stores it. Every request carries X-KS-Requested, which the API requires on
 * state-changing calls as CSRF protection.
 */

export const API_BASE = "/api/v1";

export type ApiErrorDetail = { code: string; message?: string; [extra: string]: unknown };

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: ApiErrorDetail;

  constructor(status: number, detail: ApiErrorDetail) {
    super(detail.message ?? detail.code);
    this.status = status;
    this.code = detail.code;
    this.detail = detail;
  }
}

function toDetail(status: number, body: unknown): ApiErrorDetail {
  const d = (body as { detail?: unknown } | null)?.detail;
  if (d && typeof d === "object" && !Array.isArray(d) && "code" in d) return d as ApiErrorDetail;
  if (Array.isArray(d)) return { code: "validation", message: "Some fields are invalid.", errors: d };
  if (status === 502 || status === 503 || status === 504) return { code: "server_unavailable" };
  return { code: status >= 500 ? "server_error" : "unexpected", message: typeof d === "string" ? d : undefined };
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const h = new Headers(headers);
  h.set("X-KS-Requested", "1");
  h.set("Accept", "application/json");
  let body = rest.body;
  if (json !== undefined) {
    h.set("Content-Type", "application/json");
    body = JSON.stringify(json);
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { credentials: "same-origin", ...rest, headers: h, body });
  } catch {
    throw new ApiError(0, { code: "network" });
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) throw new ApiError(res.status, toDetail(res.status, parsed));
  return parsed as T;
}

// ---------- types mirrored from the API ----------

export type Role = "citizen" | "official" | "admin";

export type ApiUser = {
  id: string;
  name: string;
  mobile: string;
  home_ward: number | null;
  role: Role;
  created_at: string;
};

export type OtpChallenge = {
  challenge_id: string;
  expires_in: number;
  resend_in: number;
  /** Only in development (no SMS gateway): shown in the "Demo SMS" box. */
  demo_code: string | null;
};

export const COMPLAINT_CATEGORIES = [
  "roads",
  "water_supply",
  "drainage",
  "garbage_sanitation",
  "streetlights",
  "public_health",
  "public_facilities",
  "traffic_infrastructure",
  "other",
] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_STATUSES = ["submitted", "under_review", "in_progress", "resolved", "rejected"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export type ComplaintRecipient = {
  kind: "general" | "office" | "corporator";
  code: string;
  office_code: string | null;
  name_en: string | null;
  name_mr: string | null;
  ward: number | null;
  seat: string | null;
  seat_mr: string | null;
};

export type ComplaintSummary = {
  reference: string;
  title: string;
  category: ComplaintCategory;
  ward: number;
  status: ComplaintStatus;
  created_at: string;
  updated_at: string;
  recipient: ComplaintRecipient;
  attachment_count: number;
  is_demo: boolean;
};

export type ComplaintAttachment = {
  id: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  width: number;
  height: number;
  url: string;
};

export type ComplaintHistoryEntry = {
  from_status: ComplaintStatus | null;
  to_status: ComplaintStatus;
  changed_at: string;
  changed_by: "citizen" | "admin" | "official" | "system";
  remarks: string | null;
};

export type ComplaintDetail = ComplaintSummary & {
  description: string;
  location: string;
  attachments: ComplaintAttachment[];
  history: ComplaintHistoryEntry[];
};

export type ComplaintList = {
  items: ComplaintSummary[];
  total: number;
  counts: Record<ComplaintStatus | "all", number>;
};

/** Upload limits mirrored from the API (it enforces them; these only give early feedback). */
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
