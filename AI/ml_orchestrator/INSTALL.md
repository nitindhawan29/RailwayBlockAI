# ML Orchestrator — Setup & Integration Guide

## System Requirements
- Python 3.11 or 3.12 (the pinned numerical packages do not support every newer Python release)
- Recommended OS: Windows / Linux / macOS

## Setup & Environment Setup

1. **Create and activate a virtual environment, then install dependencies**
   ```bash
   python -m venv venv
   # Windows: venv\Scripts\activate
   # Linux/macOS: source venv/bin/activate
   pip install -r requirements.txt
   ```

2. **Environment Variables (.env)**
   Copy or create `.env` in `ml_orchestrator/`:
   ```ini
   APP_ENV=development
   HOST=127.0.0.1
   PORT=8000
   BACKEND_API_KEY=replace_with_secret
   CONTRACT_VERSION=1.0
   MODEL_DIR=../models
   ORCHESTRATION_TIMEOUT_MS=120000
   CP_SAT_MAX_RUNTIME_MS=90000
   ```

3. **Verify Model Artifacts**
   Ensure all 15 `.pkl` artifacts exist in the repository's `AI/models/` directory (resolved as `../models` from this directory), or set `MODEL_DIR` to an explicit deployment path.

## Running the Service

Start FastAPI with Uvicorn:
```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Verify service readiness:
```bash
curl http://127.0.0.1:8000/health
```

Expected output:
```json
{
  "schemaVersion": "1.0",
  "service": "railway-ml-orchestrator",
  "status": "READY",
  "checkedAt": "2026-09-17T00:00:00.000Z",
  "components": [
    {"name": "ORCHESTRATOR", "status": "READY", "version": "1.0.0"},
    {"name": "MODEL_1", "status": "READY", "version": "priority-v1"},
    {"name": "MODEL_2", "status": "READY", "version": "failure-risk-v1"},
    {"name": "MODEL_3", "status": "READY", "version": "corridor-v1"},
    {"name": "MODEL_4", "status": "READY", "version": "resource-v1"},
    {"name": "MODEL_5", "status": "READY", "version": "duration-v1"},
    {"name": "MODEL_6", "status": "READY", "version": "overrun-v1"},
    {"name": "CP_SAT", "status": "READY", "version": "ortools-9.x"}
  ]
}
```

## Running Tests

Run full test suite:
```bash
pytest tests/ -v
```
