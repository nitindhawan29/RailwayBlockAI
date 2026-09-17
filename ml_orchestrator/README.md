# RailwayBlockAI — ML Orchestrator Service

**Authoritative Runtime Path**: `ml_orchestrator/`  
**Contract Version**: V1  
**Default Endpoint**: `http://127.0.0.1:8000`

---

## ⚡ Canonical Startup Commands

Follow these exact commands to configure, start, and verify the service on a clean system:

### 1. Create Virtual Environment
```bash
python -m venv venv
```

### 2. Activate Virtual Environment
```bash
# On Windows:
venv\Scripts\activate

# On Linux / macOS:
source venv/bin/activate
```

### 3. Install Dependencies
```bash
pip install -r requirements.txt
```

### 4. Configure Environment
```bash
copy .env.example .env    # On Windows
# or: cp .env.example .env
```
Set `BACKEND_API_KEY` to match the shared secret configured in the Express backend.

### 5. Start Orchestrator
```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 6. Run Test Suite
```bash
# Unit tests
pytest

# E2E integration test
python ../test_ml_orchestrator.py
```

---

## 🔍 API Contract Specifications

### 1. GET `/health`
Returns 8-component readiness:
```json
{
  "schemaVersion": "1.0",
  "service": "railway-ml-orchestrator",
  "status": "READY",
  "checkedAt": "2026-09-17T14:46:20.199Z",
  "components": [
    { "name": "ORCHESTRATOR", "status": "READY", "version": "1.0.0" },
    { "name": "MODEL_1", "status": "READY", "version": "priority-v1" },
    { "name": "MODEL_2", "status": "READY", "version": "failure-risk-v1" },
    { "name": "MODEL_3", "status": "READY", "version": "corridor-v1" },
    { "name": "MODEL_4", "status": "READY", "version": "resource-v1" },
    { "name": "MODEL_5", "status": "READY", "version": "duration-v1" },
    { "name": "MODEL_6", "status": "READY", "version": "overrun-v1" },
    { "name": "CP_SAT", "status": "READY", "version": "ortools-9.x" }
  ]
}
```

### 2. POST `/api/v1/orchestrate`
Mandatory Request Headers:
- `Authorization: Bearer <shared-secret>`
- `X-Contract-Version: 1.0`
- `X-Request-Id: <UUID>`

Idempotency Behavior (for same `requestId`):
- Same payload + completed → returns cached response (200)
- Same payload + still running → 409 `REQUEST_IN_PROGRESS`
- Different payload → 409 `REQUEST_ID_CONFLICT`
