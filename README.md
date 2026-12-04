# Endorsements / Pulse-style Broking Platform — Clone

A functional clone of an insurance broking platform (Pulse v3.0 style) built with
**Python (FastAPI)** and **Node.js (Express)** backends over **PostgreSQL**, plus a
web frontend. The Lockton logo and the "Pulse" name are intentionally **not** copied —
this is an original, equivalent application with the same screens, fields, labels,
status workflows and styling.

---

## What's in this folder

```
endorsements-project/
├─ database/
│  └─ schema.sql            PostgreSQL schema + seed data (tables, then additive UI-update columns)
├─ python-api/              FastAPI backend  (port 8000)
├─ node-api/                Express backend  (port 8001)  ← default the frontend calls
├─ frontend/
│  ├─ index.html            ★ COMPLETE APP — every screen, runs standalone (in-memory demo data)
│  ├─ css/ , js/            original API-connected frontend assets
│  └─ *.html                original per-screen pages (api-connected version)
└─ docs/
   ├─ ARCHITECTURE.md
   └─ TEST_CASES.md
```

### Two ways to run the frontend

**A) Fastest — the complete single-file app (`frontend/index.html`)**
Open it directly in a browser, or serve the folder. It contains **every screen** we built
(Dashboard, Entities + popup + ⋮ menu, Policies Portfolio with lifecycle status, the full
Policy workspace with all tabs, the complete Endorsements module with member-removal, and
the complete Claims module). It uses **in-memory demo data**, so it needs **no backend** and
shows all screens immediately. Login: **admin / password123**.

**B) Full stack — Python/Node API + PostgreSQL**
The APIs and schema below are the database-backed foundation. `schema.sql` now carries the
data model for every new screen (entity stage/account code, policy brokerage & commission,
rich claim-request fields, policy/claim documents, complaints). Wire `frontend/index.html`'s
data calls to the API as you extend it, or use the original per-screen pages.

---

## Run it locally (Windows / PowerShell)

### 1. PostgreSQL
```powershell
# add psql/createdb to PATH for this session (adjust version folder)
$env:Path += ";C:\Program Files\PostgreSQL\19\bin"

createdb endorsements_db           # or create it in pgAdmin / SQL Shell
```
In **SQL Shell (psql)**, connected to the database, load the schema:
```
\c endorsements_db
\i 'C:/Users/<you>/Downloads/endorsements-project/database/schema.sql'
\dt
```
You should see the tables listed.

### 2. Node API (port 8001) — the frontend's default
```powershell
cd endorsements-project\node-api
copy .env.example .env
# edit .env — set PGPASSWORD to your real postgres password (plain @, no %40):
#   PGHOST=localhost
#   PGPORT=5432
#   PGUSER=postgres
#   PGPASSWORD=Your@Password
#   PGDATABASE=endorsements_db
#   SECRET_KEY=any-long-random-string
#   PORT=8001
npm install
npm start          # must print: Node API listening on http://localhost:8001
```
Leave this terminal running. Check http://localhost:8001/api/health → `{"status":"ok"}`.

### 3. Python API (port 8000) — optional alternative backend
```powershell
cd endorsements-project\python-api
copy .env.example .env     # same PG* values as above
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 4. Frontend (new terminal)
```powershell
cd endorsements-project\frontend
npx serve
```
Open the URL it prints. Login **admin / password123**.

---

## Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| `createdb : not recognized` | PostgreSQL `bin` not on PATH — run the `$env:Path += ...` line. |
| `npm error ENOENT ... package.json` | You ran `npm start` from the project root — `cd node-api` first. |
| Login: **Internal server error**, API log shows `28P01` | Wrong PGPASSWORD. Confirm the password logs you into SQL Shell, then put the **literal** value in `.env` (no `%40`). |
| `relation "users" does not exist` | Schema not loaded — run the `\i ...schema.sql` step. |
| **Failed to fetch** | The Node API isn't running — restart `npm start` in its own terminal; the API and frontend each need their own terminal. |

---

## Notes
- Each backend (Python & Node) is functionally identical: PBKDF2 password hashing,
  HMAC bearer tokens (stdlib only), the same endpoints and ID scheme
  (`PO-YY-#####`, `EN{CR|PS|MO}-YY-####`, `CL{CR|PS|MO}-YY-####`, `EI-#####`).
- `schema.sql` is additive at the end — safe to re-run on an existing database.
- The single-file `frontend/index.html` is the authoritative, complete UI reference.
