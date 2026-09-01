# RailwayBlockAI
AI-powered railway maintenance block planning system to maximize asset availability and optimize maintenance scheduling.

## CP-SAT development setup

The `optimizer` package is reserved for the backend-independent optimization core. CP-0 only establishes the package and verifies OR-Tools; it does not contain railway scheduling logic.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m pytest
```
