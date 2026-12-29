# Kolhapur Setu

An independent citizen portal prototype for Kolhapur, in English and Marathi. It is not an official KMC
website: nothing is sent to KMC, to any representative, or by SMS.

Modules: Complaints, Funds Transparency, Idea Bank, Community – Jan Awaaz, and the citizen Dashboard.

## Get the code

Repository: [kolhapursetu](https://github.com/atharvadataer1111-spec/kolhapursetu)

```powershell
git clone https://github.com/atharvadataer1111-spec/kolhapursetu.git
```

Not in the repository, by design: `backend/.env`, `.local/` (database and backups), uploaded photos,
installed packages and builds. The setup steps below create them.

## Start

```powershell
cd frontend
npm run dev       # database, API and website; open http://localhost:5173
```

First-time setup is in [backend/README.md](backend/README.md).

## Folders

| Folder | Contents |
|---|---|
| `frontend/` | Website ([README](frontend/README.md)) |
| `backend/` | FastAPI, database migrations and tests ([README](backend/README.md)) |
| `mobile/` | Android app (Expo WebView of the website) |
| `shared/` | Representatives data used by the website and the API |
| `scripts/` | Start and stop the local database and API |
| `.local/` | PostgreSQL program, **the live database** (`pgdata`) and backups. Never delete `pgdata`. |

## Safe to delete (rebuilt when needed)

`frontend/dist`, `frontend/node_modules`, `backend/.venv`, `mobile/node_modules`, `mobile/.expo`,
`mobile/android/.gradle`, `mobile/android/app/.cxx` and `mobile/android/app/build`.
Copy any APK you want to keep out of `mobile/android/app/build` first.
