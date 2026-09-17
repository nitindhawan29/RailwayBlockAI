# RailwayBlockAI — ML Orchestrator Service

**Contract Version**: V1  
**Implements**: Stage 10 Engineering Audit — Section 17–30  
**Listen address**: `http://127.0.0.1:8000`

---

## Requirements

- Python 3.11+
- pip or uv

---

## Installation

```bash
cd ml_orchestrator
python -m venv .venv

# Windows
.venv\Scripts\activate

# Linux / macOS
source .venv/bin/activate

pip install -r requirements.txt
```

---

## Configuration

```bash
cp .env.example .env
# Edit .env — set BACKEND_API_KEY to the same value as
# ML_ORCHESTRATOR_API_KEY in the Express backend .env
```

---

## Start

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

For development with auto-reload:

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

---

## Health Check

```bash
curl http://127.0.0.1:8000/health
```

Expected response: 8 components (`ORCHESTRATOR`, `MODEL_1`–`MODEL_6`, `CP_SAT`) each with `status`, `version`.

---

## Orchestrate Endpoint

```bash
curl -X POST http://127.0.0.1:8000/api/v1/orchestrate \
  -H "Authorization: Bearer <BACKEND_API_KEY>" \
  -H "X-Contract-Version: 1.0" \
  -H "X-Request-Id: 7d57c6a2-45fb-4d18-8eb1-7dfe424698c4" \
  -H "Content-Type: application/json" \
  -d @tests/fixtures/request_example.json
```

---

## Tests

```bash
pytest tests/ -v
```

Individual test files:

```bash
pytest tests/test_health.py -v
pytest tests/test_contract_examples.py -v
pytest tests/test_idempotency.py -v
```

---

## Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET`  | `/health` | None | 8-component health status |
| `POST` | `/api/v1/orchestrate` | Bearer token | V1 planning orchestration |

---

## Error Codes (Section 22)

| Code | HTTP | Retryable |
|---|---|---|
| `INVALID_INPUT` | 422 | No |
| `AUTHENTICATION_FAILED` | 401 | No |
| `MODEL_NOT_READY` | 503 | Yes |
| `MODEL_EXECUTION_FAILED` | 502 | Conditional |
| `OPTIMIZER_FAILED` | 502 | Conditional |
| `TIMEOUT` | 504 | Yes |
| `DEPENDENCY_FAILED` | 503 | Yes |
| `REQUEST_IN_PROGRESS` | 409 | Yes |
| `REQUEST_ID_CONFLICT` | 409 | No |
| `INTERNAL_ERROR` | 500 | Yes |

---

## Architecture

```
Express Backend ──HTTP─→ POST /api/v1/orchestrate
                              │
                         Orchestrator
                         (idempotency cache, 120 s ceiling)
                              │
                    ┌─────────▼──────────┐
                    │   Pipeline         │
                    │  Model 1 (risk)    │
                    │  Model 2 (duration)│
                    │  Model 3 (delay)   │
                    │  Model 4 (freight) │
                    │  Model 5 (resource)│
                    │  Model 6 (conflict)│
                    └─────────┬──────────┘
                              │ internal feature DTOs only
                         CP-SAT Solver (90 s cap)
                              │
                         Aggregator
                         (reference integrity, KPIs)
                              │
                    PlanningResponse (V1 JSON)
```

Raw model tensors and intermediate arrays never leave the service boundary.
