# RailwayBlockAI

AI-powered railway maintenance block planning system. The integrated runtime is PostgreSQL → FastAPI ML orchestrator → Express backend; the frontend is started separately when needed.

## Local startup

Use PowerShell and start the services in this order. Use Python 3.11 or 3.12 for the orchestrator's pinned dependency set.

### 1. PostgreSQL

Create a PostgreSQL database without resetting an existing database. Set `backend/.env` from `backend/.env.example`, then provide a valid `DATABASE_URL`, `JWT_SECRET`, `DEMO_USER_PASSWORD`, and a non-placeholder `ML_ORCHESTRATOR_API_KEY`.

### 2. ML orchestrator

```powershell
cd AI\ml_orchestrator
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `BACKEND_API_KEY` in `AI/ml_orchestrator/.env` to the same value as `ML_ORCHESTRATOR_API_KEY` in `backend/.env`. The model artifacts are resolved from the repository's `AI/models` directory by the existing orchestrator configuration.

```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Verify the ML runtime in a second terminal:

```powershell
cd AI\ml_orchestrator
.\venv\Scripts\python.exe -m pytest -p no:cacheprovider
Invoke-RestMethod http://127.0.0.1:8000/health
```

`/health` must report `READY` for `ORCHESTRATOR`, `MODEL_1` through `MODEL_6`, and `CP_SAT` before planning is enabled.

### 3. Node backend

```powershell
cd backend
npm install
npx prisma migrate deploy
npm run prisma:seed
npm start
```

The relevant backend environment variables are:

- `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `DEMO_USER_PASSWORD`, and `FRONTEND_URL`
- `ML_ORCHESTRATOR_BASE_URL` (normally `http://127.0.0.1:8000`)
- `ML_ORCHESTRATOR_API_KEY` (must match `BACKEND_API_KEY`)
- `ML_ORCHESTRATOR_CONNECT_TIMEOUT_MS` (default `3000`)
- `ML_ORCHESTRATOR_TIMEOUT_MS` (default `120000`)
- `PLANNING_TIMEZONE` (default `Asia/Kolkata`)

On a disposable migrated and seeded database, with the real orchestrator already running, execute the integration verifier:

```powershell
cd backend
npm run verify:orchestrator
```

The historical backend regression scripts remain available as `npm run verify:stage3` through `npm run verify:stage10`.

## Planning API

Planning routes use the existing HTTP-only login cookie and permit only `ADMIN` and `CONTROLLER` users. Controller results follow the backend's existing division-based railway-data scope; zone remains part of the planning/audit context.

```http
POST /api/v1/planning/runs
Content-Type: application/json

{
  "planningWindow": {
    "start": "2026-09-01T18:30:00.000Z",
    "end": "2026-09-02T00:30:00.000Z"
  }
}
```

The backend loads validated tasks and related master/traffic/resource/history data from PostgreSQL; clients do not submit the ML payload. Read results through:

```text
GET /api/v1/planning/runs
GET /api/v1/planning/runs/:id
GET /api/v1/planning/runs/:id/result
```

Both `SUCCESS` and `NO_FEASIBLE_SOLUTION` are persisted outcomes. Transport, authentication, validation, model, and optimizer failures persist the run as `FAILED` with a safe error code/message.

The frozen V1 design reference is `docs/SIH_CurrBackend_Architecture_Audit_and_ML_Orchestrator_Integration_Guide.docx`. The authoritative Python runtime is `AI/ml_orchestrator`; `AI/ml_service` is not used by the Node planning pipeline.
