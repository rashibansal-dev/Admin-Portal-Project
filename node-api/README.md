# Node.js API (Express)

## Setup
```bash
cd node-api
npm install
cp .env.example .env          # edit DATABASE_URL / SECRET_KEY
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/endorsements_db
npm start                     # http://localhost:8001
```

Exposes the same routes as the Python API (see `../python-api/README.md`),
on port **8001** by default. The token and password formats are identical to
the Python service, so either backend can serve the same frontend and the
same database.

Seed logins (password `password123`): `admin`, `agarcia` (agent), `bchen` (approver).
