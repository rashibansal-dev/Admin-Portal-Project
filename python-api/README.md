# Python API (FastAPI)

## Setup
```bash
cd python-api
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # edit DATABASE_URL / SECRET_KEY
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/endorsements_db
uvicorn app.main:app --reload --port 8000
```

Interactive docs: http://localhost:8000/docs

## Endpoints
| Method | Path | Notes |
|--------|------|-------|
| POST | `/api/auth/login` | `{username, password}` → token + user |
| GET  | `/api/endorsement-types` | lookup list |
| GET  | `/api/policies?q=&lob=` | search policies (optional line-of-business filter) |
| GET  | `/api/policies/portfolio` | portfolio aggregates (totals + breakdowns) |
| GET  | `/api/lob/{code}/summary` | per-line summary (motor/corporate_risk/people_solutions) |
| GET  | `/api/claims?status=&policy_id=&q=&lob=` | list / filter claims |
| GET  | `/api/claims/{id}` | single claim |
| POST | `/api/claims` | create claim |
| PUT  | `/api/claims/{id}` | update claim (incl. status) |
| GET  | `/api/policies/{id}` | single policy |
| POST | `/api/policies` | register a policy |
| PUT  | `/api/policies/{id}` | update a policy |
| GET  | `/api/dashboard/stats` | counts for dashboard |
| GET  | `/api/entities?q=&entity_type=` | list / filter entities |
| GET  | `/api/entities/{id}` | single entity |
| POST | `/api/entities` | create entity |
| PUT  | `/api/entities/{id}` | update entity |
| POST | `/api/entities/import` | bulk import `{entities:[...]}` → created/skipped/errors |
| GET  | `/api/endorsements?status=&policy_id=&q=&lob=` | list / filter (incl. line of business) |
| GET  | `/api/endorsements/{id}` | single |
| POST | `/api/endorsements` | create (draft/pending) |
| PUT  | `/api/endorsements/{id}` | update |
| POST | `/api/endorsements/{id}/approve` | approver/admin only |
| POST | `/api/endorsements/{id}/reject` | approver/admin only |
| GET  | `/api/endorsements/{id}/documents` | list attachments |
| POST | `/api/endorsements/{id}/documents` | add attachment `{file_name, note}` |
| DELETE | `/api/endorsements/{id}/documents/{docId}` | remove attachment |

All routes except `/api/auth/login` and `/api/health` require
`Authorization: Bearer <token>`.

Seed logins (password `password123`): `admin`, `agarcia` (agent), `bchen` (approver).
