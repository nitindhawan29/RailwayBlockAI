# ML Orchestrator — Setup & Integration Guide

## System Requirements
- Python 3.11+
- Recommended OS: Windows / Linux / macOS

## Setup & Environment Setup

1. **Install Dependencies**
   ```bash
   pip install -r requirements.txt
   ```

2. **Environment Variables (.env)**
   Copy or create `.env` in `ml_orchestrator/`:
   ```ini
   APP_ENV=development
   HOST=127.0.0.1
   PORT=8000
   BACKEND_API_KEY=dev-insecure-key
   CONTRACT_VERSION=1.0
   MODEL_DIR=../models
   ORCHESTRATION_TIMEOUT_MS=120000
   CP_SAT_MAX_RUNTIME_MS=90000
   ```

3. **Verify Model Artifacts**
   Ensure all 15 `.pkl` artifacts exist in `d:\SIH 2026\models\` (or directory specified by `MODEL_DIR`).
   Verify checksums using:
   ```bash
   sha256sum -c ../models/CHECKSUMS.sha256
   ```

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
  "status": "READY",
  "orchestratorVersion": "1.0.0",
  "components": [
    {"name": "ORCHESTRATOR", "status": "READY"},
    {"name": "MODEL_1", "status": "READY"},
    {"name": "MODEL_2", "status": "READY"},
    {"name": "MODEL_3", "status": "READY"},
    {"name": "MODEL_4", "status": "READY"},
    {"name": "MODEL_5", "status": "READY"},
    {"name": "MODEL_6", "status": "READY"},
    {"name": "CP_SAT", "status": "READY"}
  ]
}
```

## Running Tests

Run full test suite:
```bash
pytest tests/ -v
```
