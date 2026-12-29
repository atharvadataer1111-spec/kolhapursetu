# Kolhapur Setu API

FastAPI + PostgreSQL + SQLAlchemy 2 + Alembic. Independent citizen-portal prototype: complaints are
**demonstration data**. Nothing is sent to KMC, to any representative, or by SMS.

## Layout

```
app/main.py                 app factory, CSRF + security headers, routers under /api/v1
app/core/                   config (env / .env), security (tokens, OTP, references), permissions, errors
app/database/               Base, session, model registry
app/modules/users/          users, sessions, OTP sign-in (/auth/*, /users/me)
app/modules/wards/          wards, representatives, offices (synced from ../shared/representatives.json)
app/modules/complaints/     complaints, attachments, status history (/complaints, /staff/complaints)
app/modules/funds/          budgets, prabhag allocations, projects, documents (/funds)
app/modules/ideas/          Idea Bank (/ideas)
app/modules/jan_awaaz/      community issues, thresholds, representations (/jan-awaaz, /admin/jan-awaaz)
app/modules/mayor/          Mayor Command Centre (/mayor), official workspace (/workspace), profiles (/profiles)
app/storage/files.py        photo validation, re-encoding (EXIF/GPS removed), private storage
app/cli.py                  sync-reference-data, create-user, set-role, import-kmc-budgets, load-demo-funds,
                            authorize-profile, list-profiles, revoke-profile
migrations/                 Alembic, 0001 to 0005 (0005 = Mayor Command Centre)
tests/                      pytest suite (uses the separate *_test database)
```

## First-time setup (Windows, no admin rights)

```powershell
# 1. Portable PostgreSQL 17 in ..\.local (listens on 127.0.0.1:5433 only; never exposed)
powershell -ExecutionPolicy Bypass -File ..\scripts\db\setup-local-postgres.ps1
#    → creates role ks_app, databases kolhapur_setu and kolhapur_setu_test,
#      and writes backend\.env with a random password (git-ignored; do not share it)

# 2. Python 3.12 virtual environment
python -m venv .venv          # or: uv venv --python 3.12 .venv
.venv\Scripts\python -m pip install -r requirements.txt

# 3. Schema and reference data
.venv\Scripts\python -m alembic upgrade head
.venv\Scripts\python -m app.cli sync-reference-data
.venv\Scripts\python -m app.cli import-kmc-budgets   # official budget files in data/sources
.venv\Scripts\python -m app.cli load-demo-funds      # labelled DEMO fund data
```

## Every day

```powershell
cd ..\frontend; npm run dev
```

`npm run dev` first runs `scripts\dev\start-backend.ps1`, which starts PostgreSQL (5433) and the API (8000) if they
are not already running, then starts the website on http://localhost:5173 (it proxies /api to :8000).
They keep running after the terminal closes. API log: `.local\api.log`.

```powershell
powershell -ExecutionPolicy Bypass -File ..\scripts\dev\stop-backend.ps1   # stop API and database

# When changing backend code: stop the API above, start the database, and run the API with auto-reload:
powershell -ExecutionPolicy Bypass -File ..\scripts\db\start-local-postgres.ps1
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir app
```

API docs (development only): http://127.0.0.1:8000/api/docs

## Roles

Everyone who registers is a `citizen`. Roles are never accepted from the browser; assign them locally:

```powershell
.venv\Scripts\python -m app.cli create-user --mobile 98765xxxxx --name "Demo Admin" --role admin
.venv\Scripts\python -m app.cli set-role --mobile 98765xxxxx --role official --ward 12
```

Admins see and update all complaints; officials (preliminary) only those in their assigned prabhag.

## Official profiles (Mayor Command Centre)

An official profile (Mayor, Deputy Mayor, Commissioner, Nagarsevak) is separate from the role above. It can be
authorised only here, never from the website, and is checked again on every request:

```powershell
.venv\Scripts\python -m app.cli authorize-profile --mobile 98765xxxxx --profile mayor --note "Who approved this and why"
.venv\Scripts\python -m app.cli authorize-profile --mobile 98765xxxxx --profile nagarsevak --representative w12-a --note "..."
.venv\Scripts\python -m app.cli list-profiles
.venv\Scripts\python -m app.cli revoke-profile --id 1 --note "Reason"      # takes effect immediately
```

Without `--official-reference` the access is a **demonstration**: labelled on every page and refused when
`KS_ENVIRONMENT=production`. While the demo codes below are shown on screen, anyone who can open the site and knows
the number can sign in to it, so revoke demonstration access before making the site reachable by others.

Requests sent here are platform coordination requests, not municipal orders. Nothing leaves Kolhapur Setu.

### Demonstration department desk (Commissioner workspace)

A department desk receives the Commissioner's departmental tasks for one department. It names no person and shows
as **Demonstration Department Desk – Water Supply**, labelled "Demonstration-only access – not an officially
authorised KMC department account". It opens only `/official`: its own task inbox, the record each task is about
(without the reporter's details), and its answers. It has no Mayor, Deputy Mayor or Commissioner rights and no
complaint lists.

```powershell
# Granted once for the demonstration account (written to the audit log as "profile_authorised"):
.venv\Scripts\python -m app.cli authorize-profile --mobile <demo number> --profile department --department water_supply --note "Who approved it and why"

# After the presentation: find its id, then revoke it (audited as "profile_revoked"; takes effect on the next request):
.venv\Scripts\python -m app.cli list-profiles
.venv\Scripts\python -m app.cli revoke-profile --id <id of the department authorisation> --note "Demonstration finished"
```

Revoking keeps the tasks, answers and history the desk produced; only its access ends. Its tasks stay visible to the
Commissioner and, through the linked leadership task, to the Mayor.

## Sign-in without SMS

There is no SMS gateway. With `KS_OTP_DEMO_DISPLAY=true` (development) the API returns the random
6-digit code and the login page shows it in a box marked "Demo SMS — no real message was sent".
Codes are hashed, expire in 5 minutes, allow 5 attempts, 30 s resend cooldown, 5 per hour per number.
The setting is refused when `KS_ENVIRONMENT=production`.

## Tests

```powershell
.venv\Scripts\python -m pytest
```

The suite downgrades/upgrades the `KS_TEST_DATABASE_URL` database (name must end in `_test`) and
uses a temporary folder for photos.
