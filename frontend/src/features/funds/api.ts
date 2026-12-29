/** Types mirrored from the Fund Transparency API (/api/v1/funds). Amounts travel as decimal strings. */

export type Dataset = "official" | "demo";
export const MEASURES = ["budgeted", "approved", "released", "expenditure"] as const;
export type Measure = (typeof MEASURES)[number];
export const PROJECT_CATEGORIES = [
  "roads",
  "drainage",
  "water_supply",
  "sanitation",
  "streetlights",
  "public_infrastructure",
  "gardens_public_spaces",
  "other",
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];
export const PROJECT_STATUSES = ["proposed", "approved", "tendered", "in_progress", "on_hold", "completed", "cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type Verification = "verified" | "unverified";
export const DOCUMENT_KINDS = ["official_document", "work_order", "tender", "completion_evidence", "photo", "other"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** A missing measure is null ("no record"), never zero. */
export type MeasureTotals = Record<Measure, string | null>;

export type FundSource = {
  id: number;
  code: string;
  title_en: string;
  title_mr: string | null;
  publisher: string;
  is_demo: boolean;
  url: string | null;
  file_name: string | null;
  file_sha256: string | null;
  published_on: string | null;
  retrieved_on: string | null;
  last_verified_on: string | null;
  notes: string | null;
};

export type FundYear = {
  code: string;
  start_date: string;
  end_date: string;
  official_budget_lines: number;
  official_allocations: number;
  demo_allocations: number;
  official_projects: number;
  demo_projects: number;
};

export type BudgetLine = {
  id: number;
  row_number: number;
  group_code: string;
  account_code: number;
  head_name_mr: string;
  side: "receipt" | "expenditure";
  amount: string;
  verification_status: Verification;
  last_verified_on: string | null;
};

export type BudgetSummary = {
  financial_year: string;
  source: FundSource;
  line_count: number;
  receipts_total: string;
  opening_balance_total: string;
  expenditure_total: string;
  measures: { measure: Measure; available: boolean; total: string | null; note: string }[];
  groups: { group_code: string; side: "receipt" | "expenditure"; lines: number; total: string; first_heads: string[] }[];
  largest_expenditure_lines: BudgetLine[];
};

export type BudgetLines = { items: BudgetLine[]; total: number; sum: string };

export type CategoryTotals = { category: ProjectCategory; totals: MeasureTotals };

export type WardsOverview = {
  dataset: Dataset;
  financial_year: string;
  wards: { ward: number; name_en: string; name_mr: string; totals: MeasureTotals; projects: number }[];
  city_totals: MeasureTotals;
  city_categories: CategoryTotals[];
  sources: FundSource[];
};

export type WardDetail = {
  dataset: Dataset;
  ward: number;
  name_en: string;
  name_mr: string;
  financial_year: string;
  totals: MeasureTotals;
  categories: CategoryTotals[];
  years: { financial_year: string; totals: MeasureTotals }[];
  sources: FundSource[];
  last_verified_on: string | null;
};

export type ProjectSummary = {
  code: string;
  name_en: string;
  name_mr: string;
  category: ProjectCategory;
  ward: number | null;
  location: string;
  financial_year: string;
  status: ProjectStatus;
  totals: MeasureTotals;
  progress_percent: number | null;
  is_demo: boolean;
  verification_status: Verification;
};

export type ProjectList = { dataset: Dataset; items: ProjectSummary[]; total: number; status_counts: Partial<Record<ProjectStatus, number>> };

export type ProjectDocument = {
  id: string;
  kind: DocumentKind;
  title_en: string;
  title_mr: string | null;
  url: string | null;
  file_url: string | null;
  content_type: string | null;
  size_bytes: number | null;
  credit: string | null;
  record_date: string | null;
  is_demo: boolean;
  verification_status: Verification;
  source_id: number;
};

export type ProjectTransaction = {
  id: number;
  kind: Measure;
  amount: string;
  transaction_date: string;
  reference_no: string | null;
  description: string | null;
  document_id: string | null;
  is_demo: boolean;
  verification_status: Verification;
  last_verified_on: string | null;
  source_id: number;
};

export type ProjectDetail = ProjectSummary & {
  description_en: string;
  description_mr: string;
  ward_name_en: string | null;
  ward_name_mr: string | null;
  start_date: string | null;
  completion_date: string | null;
  progress_reported_on: string | null;
  last_verified_on: string | null;
  record_date: string | null;
  remaining: { approved_not_spent: string | null; released_not_spent: string | null; reason: string | null };
  transactions: ProjectTransaction[];
  documents: ProjectDocument[];
  history: {
    from_status: ProjectStatus | null;
    to_status: ProjectStatus;
    reported_on: string | null;
    changed_at: string;
    remarks: string | null;
    evidence_document_id: string | null;
  }[];
  sources: FundSource[];
};

export type AuditEntry = { id: number; entity: string; entity_id: string; action: string; changes: Record<string, unknown> | null; changed_at: string };
