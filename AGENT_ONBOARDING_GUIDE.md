# Antigravity Agent Setup Guide

**Dear AI Agent / Antigravity Assistant,**

If you are reading this, your USER has just cloned or pulled this repository (the RailwayBlockAI Working Prototype) onto their machine. Your job is to set up their local environment so that the entire full-stack application (Frontend, Backend, and ML Orchestrator) runs flawlessly without any errors, exactly as it was configured on the original machine.

Please execute the following steps precisely:

## 1. Environment Variables (Critical for Authorization)
Since `.env` files are ignored by git, you MUST create them. If you skip this, the frontend will fail to hit the backend, and the backend will fail to authenticate with the ML Orchestrator (resulting in a `401 Unauthorized` error).

**Create `backend/.env`:**
```env
NODE_ENV=development
PORT=5000
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/sih_railway"
JWT_SECRET=secure_secret_for_jwt
JWT_EXPIRES_IN=8h
FRONTEND_URL=http://localhost:5173
DEMO_USER_PASSWORD=password
PROTOTYPE_HORIZON_START=2026-09-01
PROTOTYPE_HORIZON_END=2026-09-07
IMPORT_TIMEZONE_OFFSET=+05:30
AI_SERVICE_URL=http://127.0.0.1:8000
AI_REQUEST_TIMEOUT_MS=10000
ML_ORCHESTRATOR_BASE_URL=http://127.0.0.1:8000
ML_ORCHESTRATOR_API_KEY=orchestrator_key
ML_ORCHESTRATOR_CONNECT_TIMEOUT_MS=3000
ML_ORCHESTRATOR_TIMEOUT_MS=120000
PLANNING_TIMEZONE=Asia/Kolkata
```
*(Note: Ensure the USER has a local PostgreSQL instance running with credentials postgres/postgres. If not, ask them for their Postgres credentials and update DATABASE_URL).*

**Create `frontend/.env`:**
```env
VITE_API_URL=http://localhost:5000/api/v1
```

**Create `AI/ml_orchestrator/.env`:**
```env
APP_ENV=development
HOST=127.0.0.1
PORT=8000
BACKEND_API_KEY=orchestrator_key
CONTRACT_VERSION=1.0
ORCHESTRATOR_VERSION=1.0.0
ORCHESTRATION_TIMEOUT_MS=120000
CP_SAT_MAX_RUNTIME_MS=90000
IDEMPOTENCY_TTL_SECONDS=86400
```
*(Note: `BACKEND_API_KEY` here MUST perfectly match `ML_ORCHESTRATOR_API_KEY` in the backend's `.env`).*

## 2. Install Dependencies
Run the package installations for all three modules:
1. **Frontend:** `cd frontend && npm install`
2. **Backend:** `cd backend && npm install`
3. **ML Orchestrator:** `cd AI/ml_orchestrator && pip install -r requirements.txt`

## 3. Database Initialization
The backend uses Prisma. You must initialize the database and run the seeds to populate the assets, sections, users, and tasks.
1. `cd backend`
2. `npx prisma db push`
3. `npm run db:seed`

## 4. Launching the Services
Start all three services as background daemon tasks. Ensure the ML Orchestrator is running on port `8000`, the Backend on `5000`, and the Frontend on `5173`.
1. **Backend:** `cd backend && npm run dev` 
2. **Frontend:** `cd frontend && npm run dev` 
3. **ML Orchestrator:** `cd AI/ml_orchestrator && python -m uvicorn app.main:app --host 127.0.0.1 --port 8000` 

## 5. Testing & Validation
Once started, run a quick verification on the backend to ensure everything is wired up:
`cd backend && npm run verify:stage8`

If everything passes (217 checks), inform the USER that the Working Prototype is fully operational on `http://localhost:5173`.
