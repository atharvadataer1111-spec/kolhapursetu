import { transaction, type Db } from "./core";

/**
 * Versioned schema. Rules: never edit a migration that has shipped; append a new one.
 * Each step and its user_version change commit together, so a failed upgrade leaves the old
 * database exactly as it was. Existing rows are never dropped.
 */
const V1 = `
CREATE TABLE app_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  home_ward INTEGER CHECK (home_ward BETWEEN 1 AND 20),
  role TEXT NOT NULL CHECK (role IN ('citizen','official','admin')),
  is_seed INTEGER NOT NULL DEFAULT 0 CHECK (is_seed IN (0,1)),
  is_listed INTEGER NOT NULL DEFAULT 1 CHECK (is_listed IN (0,1)),
  created_at TEXT NOT NULL,
  CHECK (role = 'citizen' OR is_seed = 1)
) STRICT;

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  ended_at TEXT
) STRICT;
CREATE UNIQUE INDEX uq_sessions_one_open ON sessions ((ended_at IS NULL)) WHERE ended_at IS NULL;

CREATE TABLE representatives (
  code TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('office','corporator')),
  name_en TEXT NOT NULL, name_mr TEXT NOT NULL,
  ward INTEGER CHECK (ward BETWEEN 1 AND 20),
  seat TEXT, seat_mr TEXT, photo TEXT NOT NULL
) STRICT;

CREATE TABLE complaints (
  id TEXT PRIMARY KEY NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  citizen_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL, description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('roads','water_supply','drainage','garbage_sanitation','streetlights','public_health','public_facilities','traffic_infrastructure','other')),
  ward INTEGER NOT NULL CHECK (ward BETWEEN 1 AND 20),
  location TEXT NOT NULL,
  recipient_code TEXT NOT NULL,
  recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('general','office','corporator')),
  recipient_name_en TEXT, recipient_name_mr TEXT, recipient_ward INTEGER, recipient_seat TEXT, recipient_seat_mr TEXT,
  status TEXT NOT NULL CHECK (status IN ('submitted','under_review','in_progress','resolved','rejected')),
  is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo = 1),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX ix_complaints_citizen ON complaints (citizen_id, created_at);
CREATE TABLE complaint_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  stored_name TEXT NOT NULL UNIQUE, original_name TEXT NOT NULL, content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL
) STRICT;
CREATE INDEX ix_complaint_attachments ON complaint_attachments (complaint_id, position);
CREATE TABLE complaint_history (
  id INTEGER PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  from_status TEXT, to_status TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL CHECK (changed_by IN ('citizen','admin','official','system')),
  remarks TEXT
) STRICT;
CREATE INDEX ix_complaint_history ON complaint_history (complaint_id, id);

CREATE TABLE ideas (
  id TEXT PRIMARY KEY NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 10 AND 120),
  description TEXT NOT NULL, expected_benefit TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('roads_infrastructure','public_transport','water_conservation','waste_management','environment_cleanliness','parks_public_spaces','education','public_health','heritage_tourism','digital_governance','other')),
  ward INTEGER CHECK (ward BETWEEN 1 AND 20),
  location TEXT,
  status TEXT NOT NULL CHECK (status IN ('submitted','under_review','shortlisted','forwarded','accepted','in_progress','implemented','not_accepted')),
  support_count INTEGER NOT NULL DEFAULT 0 CHECK (support_count >= 0),
  is_published INTEGER NOT NULL DEFAULT 1 CHECK (is_published IN (0,1)),
  is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo = 1),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX ix_ideas_feed ON ideas (is_published, created_at);
CREATE INDEX ix_ideas_author ON ideas (author_id, created_at);
CREATE TABLE idea_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  stored_name TEXT NOT NULL UNIQUE, original_name TEXT NOT NULL, content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL
) STRICT;
CREATE INDEX ix_idea_attachments ON idea_attachments (idea_id, position);
CREATE TABLE idea_supports (
  idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (idea_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX ix_idea_supports_user ON idea_supports (user_id, created_at);
CREATE TABLE idea_history (
  id INTEGER PRIMARY KEY,
  idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('created','status','edited','unpublished','republished')),
  from_status TEXT, to_status TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL CHECK (changed_by IN ('author','admin','system')),
  remarks TEXT, official_reference TEXT,
  CHECK (action <> 'status' OR to_status NOT IN ('accepted','in_progress','implemented') OR official_reference IS NOT NULL),
  CHECK (action NOT IN ('unpublished','republished') OR remarks IS NOT NULL)
) STRICT;
CREATE INDEX ix_idea_history ON idea_history (idea_id, id);

-- Counts are kept by the database itself, so they can never drift from the support rows.
CREATE TRIGGER idea_support_added AFTER INSERT ON idea_supports BEGIN
  UPDATE ideas SET support_count = support_count + 1 WHERE id = NEW.idea_id;
END;
CREATE TRIGGER idea_support_removed AFTER DELETE ON idea_supports BEGIN
  UPDATE ideas SET support_count = support_count - 1 WHERE id = OLD.idea_id;
END;

-- Jan Awaaz: community issues. Separate from complaints and ideas.
-- simulated_supports is demonstration-only and always shown separately from real local supports.
CREATE TABLE awaaz_issues (
  id TEXT PRIMARY KEY NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 10 AND 120),
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('roads','water_supply','drainage','garbage_sanitation','streetlights','public_health','public_facilities','traffic_infrastructure','other')),
  ward INTEGER NOT NULL CHECK (ward BETWEEN 1 AND 20),
  location TEXT NOT NULL,
  support_count INTEGER NOT NULL DEFAULT 0 CHECK (support_count >= 0),
  simulated_supports INTEGER NOT NULL DEFAULT 0 CHECK (simulated_supports BETWEEN 0 AND 1000),
  is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo = 1),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX ix_awaaz_feed ON awaaz_issues (created_at);
CREATE TABLE awaaz_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  issue_id TEXT NOT NULL REFERENCES awaaz_issues(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  stored_name TEXT NOT NULL UNIQUE, original_name TEXT NOT NULL, content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL
) STRICT;
CREATE INDEX ix_awaaz_attachments ON awaaz_attachments (issue_id, position);
CREATE TABLE awaaz_supports (
  issue_id TEXT NOT NULL REFERENCES awaaz_issues(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (issue_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX ix_awaaz_supports_user ON awaaz_supports (user_id, created_at);
CREATE TABLE awaaz_events (
  id INTEGER PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES awaaz_issues(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('created','stage')),
  stage TEXT NOT NULL CHECK (stage IN ('raised','gaining','ward','threshold')),
  total INTEGER NOT NULL,
  happened_at TEXT NOT NULL,
  UNIQUE (issue_id, kind, stage)
) STRICT;
CREATE TRIGGER awaaz_support_added AFTER INSERT ON awaaz_supports BEGIN
  UPDATE awaaz_issues SET support_count = support_count + 1 WHERE id = NEW.issue_id;
END;
CREATE TRIGGER awaaz_support_removed AFTER DELETE ON awaaz_supports BEGIN
  UPDATE awaaz_issues SET support_count = support_count - 1 WHERE id = OLD.issue_id;
END;

-- Fund Transparency. Money is whole paise. The composite keys keep demo and official records apart.
CREATE TABLE data_sources (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE,
  title_en TEXT NOT NULL, title_mr TEXT, publisher TEXT NOT NULL,
  is_demo INTEGER NOT NULL CHECK (is_demo IN (0,1)),
  url TEXT, file_name TEXT, file_sha256 TEXT, published_on TEXT, retrieved_on TEXT, last_verified_on TEXT, notes TEXT,
  UNIQUE (id, is_demo),
  CHECK (is_demo = 1 OR url IS NOT NULL OR file_name IS NOT NULL)
) STRICT;
CREATE TABLE financial_years (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, start_date TEXT NOT NULL, end_date TEXT NOT NULL) STRICT;
CREATE TABLE budget_lines (
  id INTEGER PRIMARY KEY,
  year_id INTEGER NOT NULL REFERENCES financial_years(id),
  row_number INTEGER NOT NULL, group_code TEXT NOT NULL, account_code INTEGER NOT NULL, head_name_mr TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('receipt','expenditure')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo = 0),
  source_id INTEGER NOT NULL,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('verified','unverified')),
  last_verified_on TEXT,
  UNIQUE (source_id, row_number),
  FOREIGN KEY (source_id, is_demo) REFERENCES data_sources (id, is_demo)
) STRICT;
CREATE INDEX ix_budget_lines ON budget_lines (year_id, side, row_number);
CREATE TABLE fund_allocations (
  id INTEGER PRIMARY KEY,
  year_id INTEGER NOT NULL REFERENCES financial_years(id),
  ward INTEGER CHECK (ward BETWEEN 1 AND 20),
  category TEXT NOT NULL,
  measure TEXT NOT NULL CHECK (measure IN ('budgeted','approved','released','expenditure')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  is_demo INTEGER NOT NULL, source_id INTEGER NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified','unverified')),
  last_verified_on TEXT, notes TEXT,
  CHECK (NOT (is_demo = 1 AND verification_status = 'verified')),
  FOREIGN KEY (source_id, is_demo) REFERENCES data_sources (id, is_demo)
) STRICT;
CREATE UNIQUE INDEX uq_fund_allocations ON fund_allocations (year_id, ifnull(ward, 0), category, measure, source_id);
CREATE TABLE projects (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL, name_mr TEXT NOT NULL, description_en TEXT NOT NULL, description_mr TEXT NOT NULL,
  category TEXT NOT NULL, ward INTEGER CHECK (ward BETWEEN 1 AND 20), location TEXT NOT NULL,
  year_id INTEGER NOT NULL REFERENCES financial_years(id),
  status TEXT NOT NULL CHECK (status IN ('proposed','approved','tendered','in_progress','on_hold','completed','cancelled')),
  start_date TEXT, completion_date TEXT,
  progress_percent INTEGER CHECK (progress_percent BETWEEN 0 AND 100), progress_reported_on TEXT,
  is_demo INTEGER NOT NULL, source_id INTEGER NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified','unverified')),
  last_verified_on TEXT, record_date TEXT,
  UNIQUE (id, is_demo),
  CHECK (NOT (is_demo = 1 AND verification_status = 'verified')),
  CHECK (completion_date IS NULL OR status = 'completed'),
  FOREIGN KEY (source_id, is_demo) REFERENCES data_sources (id, is_demo)
) STRICT;
CREATE TABLE project_documents (
  id TEXT PRIMARY KEY NOT NULL,
  project_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('official_document','work_order','tender','completion_evidence','photo','other')),
  title_en TEXT NOT NULL, title_mr TEXT, url TEXT, stored_name TEXT, original_name TEXT, content_type TEXT, size_bytes INTEGER,
  credit TEXT, record_date TEXT,
  is_demo INTEGER NOT NULL, source_id INTEGER NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified','unverified')),
  last_verified_on TEXT, created_at TEXT NOT NULL,
  is_bundled INTEGER NOT NULL DEFAULT 0 CHECK (is_bundled IN (0,1)),
  CHECK (url IS NOT NULL OR stored_name IS NOT NULL),
  CHECK (NOT (is_demo = 1 AND verification_status = 'verified')),
  FOREIGN KEY (project_id, is_demo) REFERENCES projects (id, is_demo) ON DELETE CASCADE,
  FOREIGN KEY (source_id, is_demo) REFERENCES data_sources (id, is_demo)
) STRICT;
CREATE INDEX ix_project_documents ON project_documents (project_id);
CREATE TABLE project_transactions (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('budgeted','approved','released','expenditure')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  transaction_date TEXT NOT NULL, reference_no TEXT, description TEXT,
  document_id TEXT REFERENCES project_documents(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL, source_id INTEGER NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified','unverified')),
  last_verified_on TEXT,
  CHECK (NOT (is_demo = 1 AND verification_status = 'verified')),
  FOREIGN KEY (project_id, is_demo) REFERENCES projects (id, is_demo) ON DELETE CASCADE,
  FOREIGN KEY (source_id, is_demo) REFERENCES data_sources (id, is_demo)
) STRICT;
CREATE INDEX ix_project_transactions ON project_transactions (project_id);
CREATE TABLE project_history (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_status TEXT, to_status TEXT NOT NULL, reported_on TEXT, changed_at TEXT NOT NULL, remarks TEXT,
  evidence_document_id TEXT REFERENCES project_documents(id),
  source_id INTEGER REFERENCES data_sources(id),
  CHECK (to_status <> 'completed' OR evidence_document_id IS NOT NULL)
) STRICT;
CREATE INDEX ix_project_history ON project_history (project_id, id);
CREATE TABLE funds_audit (
  id INTEGER PRIMARY KEY,
  entity TEXT NOT NULL, entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create','verify','unverify','status','import')),
  changes TEXT, changed_at TEXT NOT NULL
) STRICT;
`;

export const MIGRATIONS: readonly string[] = [V1];

export class DatabaseTooNew extends Error {}
export class DatabaseDamaged extends Error {}

export async function openSchema(db: Db, migrations: readonly string[] = MIGRATIONS): Promise<void> {
  let check: { quick_check: string } | null;
  try {
    // WAL + FULL: a committed change survives the app being killed or the battery running out.
    await db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
    check = await db.get<{ quick_check: string }>("PRAGMA quick_check(1)");
  } catch (e) {
    throw new DatabaseDamaged(String(e));
  }
  if (check?.quick_check !== "ok") throw new DatabaseDamaged(check?.quick_check ?? "no result");

  const v = Number((await db.get<{ user_version: number }>("PRAGMA user_version"))?.user_version ?? 0);
  if (v > migrations.length) throw new DatabaseTooNew(`database version ${v}, app supports ${migrations.length}`);
  for (let i = v; i < migrations.length; i++) {
    await transaction(db, async () => {
      await db.exec(migrations[i]);
      await db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}
