# 📄 ML Orchestrator — Backend Integration & Final Handoff Documentation

**Contract Version**: Frozen V1  
**Service Title**: Railway ML Orchestrator  
**Authoritative Runtime Directory**: `ml_orchestrator/`  
**Date**: September 17, 2026  

---

## 📌 Executive Summary

This document serves as the single authoritative technical reference for integrating the **Railway ML Orchestrator** microservice with the primary backend. 

All inference and optimization operations execute within **`ml_orchestrator/`**, directly loading 15 trained ML model artifacts (Models 1–6) and Google OR-Tools CP-SAT solver. The legacy `ml_service/` directory is marked as deprecated and must not be used during backend integration.

---

## 🛠️ 1. Canonical Startup Commands

To set up, configure, and start the service on a clean environment:

```bash
# 1. Create Python virtual environment
python -m venv venv

# 2. Activate virtual environment
# Windows (PowerShell / CMD):
venv\Scripts\activate
# Linux / macOS:
source venv/bin/activate

# 3. Install required dependencies
pip install -r requirements.txt

# 4. Configure environment variables
copy .env.example .env    # Windows
# or: cp .env.example .env

# 5. Start the ML Orchestrator server
uvicorn app.main:app --host 127.0.0.1 --port 8000

# 6. Execute automated test suites
pytest
python test_ml_orchestrator.py
```

---

## 🔒 2. Authentication & Contract Enforcement

Every request to `POST /api/v1/orchestrate` must supply the following mandatory HTTP headers:

| Header Name | Required Value / Format | Purpose | Failure Behavior |
| :--- | :--- | :--- | :--- |
| `Authorization` | `Bearer <BACKEND_API_KEY>` | Service-to-service authentication | HTTP 401 `AUTHENTICATION_FAILED` |
| `X-Contract-Version` | `1.0` | Frozen API contract version | HTTP 422 `INVALID_INPUT` |
| `X-Request-Id` | `<UUID v4>` | Idempotency & request correlation key | HTTP 400 `INVALID_INPUT` (if mismatch with body) |

> **Security Note**: Bearer tokens, secrets, and raw user credentials are **never logged**.

---

## 🔄 3. Frozen Idempotency Contract

For any request with a given `requestId`:

1. **Same `requestId` + Same Payload + Completed**:
   - Returns cached HTTP 200 JSON response with identical `inputDigestSha256`.
2. **Same `requestId` + Same Payload + Still Running**:
   - Returns HTTP 409 `REQUEST_IN_PROGRESS` with `retryable: true` and `Retry-After: 5` header.
3. **Same `requestId` + Different Payload**:
   - Returns HTTP 409 `REQUEST_ID_CONFLICT` with `retryable: false`.

---

## 🏥 4. Authoritative Health Check (`GET /health`)

The service reports overall status `READY` **only** when all 8 components (`ORCHESTRATOR`, `MODEL_1` through `MODEL_6`, and `CP_SAT`) report status `READY`.

### Canonical `GET /health` Response Output:

```json
{
  "schemaVersion": "1.0",
  "service": "railway-ml-orchestrator",
  "status": "READY",
  "checkedAt": "2026-09-17T20:17:46.521Z",
  "components": [
    { "name": "ORCHESTRATOR", "status": "READY", "version": "1.0.0" },
    { "name": "MODEL_1",      "status": "READY", "version": "priority-v1" },
    { "name": "MODEL_2",      "status": "READY", "version": "failure-risk-v1" },
    { "name": "MODEL_3",      "status": "READY", "version": "corridor-v1" },
    { "name": "MODEL_4",      "status": "READY", "version": "resource-v1" },
    { "name": "MODEL_5",      "status": "READY", "version": "duration-v1" },
    { "name": "MODEL_6",      "status": "READY", "version": "overrun-v1" },
    { "name": "CP_SAT",       "status": "READY", "version": "ortools-9.x" }
  ]
}
```

---

## 🚀 5. Canonical V1 Integration Fixtures & Test Results

### 📥 Frozen Input Request (`sample_planning_request.json`)

```json
{
  "schemaVersion": "1.0",
  "requestId": "7d57c6a2-45fb-4d18-8eb1-7dfe424698c4",
  "requestedAt": "2026-09-01T03:30:00.000Z",
  "planningContext": {
    "division": "Bhopal",
    "zone": "WCR",
    "timezone": "Asia/Kolkata",
    "planningWindow": {
      "start": "2026-09-01T20:00:00+05:30",
      "end": "2026-09-03T06:00:00+05:30"
    }
  },
  "maintenanceTasks": [
    {
      "taskId": "TASK_ENG_001",
      "assetId": "ENG_TRACK_001",
      "sectionId": 1,
      "department": "ENGINEERING",
      "workType": "Track tamping",
      "defectSeverity": "HIGH",
      "dueDate": "2026-09-03T18:30:00.000Z",
      "earliestStart": "2026-09-01T22:00:00+05:30",
      "latestFinish": "2026-09-02T04:00:00+05:30",
      "requestedDurationMin": 120,
      "requestedCrewSize": 8,
      "trafficBlockRequired": true,
      "machineRequired": "TAMPING_MACHINE",
      "disconnectionRequired": false,
      "powerBlockRequired": false,
      "towerWagonRequired": false,
      "remarks": "Night block preferred"
    },
    {
      "taskId": "TASK_ST_001",
      "assetId": "ST_SIGNAL_014",
      "sectionId": 1,
      "department": "ST",
      "workType": "Signal cable testing",
      "defectSeverity": "MEDIUM",
      "dueDate": "2026-09-03T18:30:00.000Z",
      "earliestStart": "2026-09-02T00:00:00+05:30",
      "latestFinish": "2026-09-02T05:00:00+05:30",
      "requestedDurationMin": 60,
      "requestedCrewSize": 4,
      "trafficBlockRequired": false,
      "machineRequired": null,
      "disconnectionRequired": true,
      "powerBlockRequired": false,
      "towerWagonRequired": false,
      "remarks": null
    },
    {
      "taskId": "TASK_TRD_001",
      "assetId": "TRD_OHE_021",
      "sectionId": 1,
      "department": "TRD",
      "workType": "OHE inspection",
      "defectSeverity": "CRITICAL",
      "dueDate": "2026-09-02T18:30:00.000Z",
      "earliestStart": "2026-09-01T23:00:00+05:30",
      "latestFinish": "2026-09-02T04:30:00+05:30",
      "requestedDurationMin": 90,
      "requestedCrewSize": 5,
      "trafficBlockRequired": true,
      "machineRequired": null,
      "disconnectionRequired": false,
      "powerBlockRequired": true,
      "towerWagonRequired": true,
      "remarks": "Coordinate power isolation"
    }
  ],
  "assets": [
    {
      "assetId": "ENG_TRACK_001",
      "department": "ENGINEERING",
      "assetType": "TRACK",
      "sectionId": 1,
      "kmFrom": 0,
      "kmTo": 7,
      "condition": "GOOD",
      "inspectionScore": 92,
      "lastInspectionAt": "2026-08-01T00:00:00.000Z",
      "lastMaintenanceAt": "2026-07-15T00:00:00.000Z"
    },
    {
      "assetId": "ST_SIGNAL_014",
      "department": "ST",
      "assetType": "SIGNAL",
      "sectionId": 1,
      "kmFrom": 2.5,
      "kmTo": 2.5,
      "condition": "GOOD",
      "inspectionScore": 88,
      "lastInspectionAt": "2026-08-05T00:00:00.000Z",
      "lastMaintenanceAt": "2026-07-01T00:00:00.000Z"
    },
    {
      "assetId": "TRD_OHE_021",
      "department": "TRD",
      "assetType": "OHE",
      "sectionId": 1,
      "kmFrom": 5.1,
      "kmTo": 5.7,
      "condition": "POOR",
      "inspectionScore": 42,
      "lastInspectionAt": "2026-08-12T00:00:00.000Z",
      "lastMaintenanceAt": "2026-06-02T00:00:00.000Z"
    }
  ],
  "stations": [
    { "code": "BPL", "name": "Bhopal Junction", "division": "Bhopal", "zone": "WCR" },
    { "code": "RKMP", "name": "Rani Kamlapati", "division": "Bhopal", "zone": "WCR" }
  ],
  "sections": [
    {
      "sectionId": 1,
      "externalId": "BPL-RKMP",
      "name": "Bhopal - Rani Kamlapati",
      "fromStationCode": "BPL",
      "toStationCode": "RKMP",
      "distanceKm": 7
    }
  ],
  "trainMovements": [
    {
      "movementId": "MOV_12155_001",
      "trainId": "12155",
      "trainClass": "MAIL_EXPRESS",
      "priorityCategory": "1",
      "sectionId": 1,
      "direction": "UP",
      "entryTime": "2026-09-01T22:10:00+05:30",
      "exitTime": "2026-09-01T22:28:00+05:30",
      "delayMinutes": 5
    },
    {
      "movementId": "MOV_22191_001",
      "trainId": "22191",
      "trainClass": "SUPERFAST",
      "priorityCategory": "1",
      "sectionId": 1,
      "direction": "DN",
      "entryTime": "2026-09-02T02:15:00+05:30",
      "exitTime": "2026-09-02T02:34:00+05:30",
      "delayMinutes": 0
    }
  ],
  "freightForecasts": [
    {
      "forecastId": "FRC_G123_001",
      "trainId": "G123",
      "sectionId": 1,
      "direction": "DN",
      "entryTime": "2026-09-02T01:00:00+05:30",
      "exitTime": "2026-09-02T01:25:00+05:30",
      "confidence": 0.82,
      "delayMinutes": 10,
      "forecastGeneratedAt": "2026-08-31T12:00:00.000Z"
    }
  ],
  "resources": [
    {
      "resourceId": "CREW_ENG_001",
      "resourceType": "MAINTENANCE_CREW",
      "department": "ENGINEERING",
      "baseStationCode": "BPL",
      "currentStationCode": "BPL",
      "skills": ["TRACK_TAMPING"],
      "capacity": 10,
      "status": "AVAILABLE",
      "availability": [{ "availableFrom": "2026-09-01T20:00:00+05:30", "availableTo": "2026-09-02T06:00:00+05:30" }]
    },
    {
      "resourceId": "TAMPER_001",
      "resourceType": "TAMPING_MACHINE",
      "department": "ENGINEERING",
      "baseStationCode": "BPL",
      "currentStationCode": "BPL",
      "skills": ["TRACK_TAMPING"],
      "capacity": 1,
      "status": "AVAILABLE",
      "availability": [{ "availableFrom": "2026-09-01T21:00:00+05:30", "availableTo": "2026-09-02T05:00:00+05:30" }]
    },
    {
      "resourceId": "TW_001",
      "resourceType": "TOWER_WAGON",
      "department": "TRD",
      "baseStationCode": "BPL",
      "currentStationCode": "BPL",
      "skills": ["OHE_INSPECTION"],
      "capacity": 1,
      "status": "AVAILABLE",
      "availability": [{ "availableFrom": "2026-09-01T22:00:00+05:30", "availableTo": "2026-09-02T05:00:00+05:30" }]
    }
  ],
  "historicalBlocks": [
    {
      "blockId": "HIST_001",
      "department": "ENGINEERING",
      "sectionId": 1,
      "requestedDurationMin": 120,
      "grantedDurationMin": 105,
      "actualDurationMin": 130,
      "blockOverrun": true,
      "previousConditionPoor": true,
      "assetFailedWithin30Days": false,
      "trainsAffected": 2,
      "blockDate": "2026-08-01T00:00:00.000Z"
    }
  ]
}
```

### 📤 Canonical Output Response (`sample_planning_response.json`)

```json
{
  "schemaVersion": "1.0",
  "requestId": "7d57c6a2-45fb-4d18-8eb1-7dfe424698c4",
  "status": "SUCCESS",
  "generatedAt": "2026-09-17T14:46:20.199Z",
  "planId": "1b59355b-2914-4048-ad6b-f348c883e2d7",
  "summary": {
    "planningWindow": {
      "start": "2026-09-01T20:00:00+05:30",
      "end": "2026-09-03T06:00:00+05:30"
    },
    "totalMaintenanceTasks": 3,
    "scheduledMaintenanceTasks": 3,
    "unscheduledMaintenanceTasks": 0,
    "recommendedBlockCount": 1,
    "totalBlockMinutes": 210
  },
  "recommendedBlocks": [
    {
      "blockId": "f7bd78fb-d0d4-495d-bf43-88556d7ebd7d",
      "sectionId": 1,
      "startTime": "2026-09-01T22:00:00.000+05:30",
      "endTime": "2026-09-02T01:30:00.000+05:30",
      "durationMin": 210,
      "maintenanceTaskIds": [
        "TASK_ENG_001",
        "TASK_ST_001",
        "TASK_TRD_001"
      ],
      "resourceAssignments": [
        {
          "resourceId": "TAMPER_001",
          "role": "MACHINE",
          "units": 1
        },
        {
          "resourceId": "TW_001",
          "role": "TOWER_WAGON",
          "units": 1
        }
      ],
      "requirements": {
        "trafficBlockRequired": true,
        "disconnectionRequired": true,
        "powerBlockRequired": true
      },
      "affectedTraffic": {
        "trainMovementIds": [
          "MOV_12155_001"
        ],
        "freightForecastIds": [
          "FRC_G123_001"
        ],
        "estimatedDelayMinutes": 22
      }
    }
  ],
  "unscheduledTasks": [],
  "kpis": {
    "taskCoveragePct": 100.0,
    "totalBlockMinutes": 210,
    "resourceAssignments": 2,
    "affectedTrainCount": 1,
    "affectedFreightCount": 1,
    "estimatedDelayMinutes": 22
  },
  "optimizer": {
    "solver": "CP-SAT",
    "status": "OPTIMAL",
    "solveDurationMs": 78,
    "objectiveValue": 100.0,
    "bestBound": 100.0,
    "gapPercent": 0.0
  },
  "components": [
    { "name": "MODEL_1", "status": "SUCCEEDED", "durationMs": 31, "version": "priority-v1" },
    { "name": "MODEL_2", "status": "SUCCEEDED", "durationMs": 375, "version": "failure-risk-v1" },
    { "name": "MODEL_3", "status": "SUCCEEDED", "durationMs": 15, "version": "corridor-v1" },
    { "name": "MODEL_4", "status": "SUCCEEDED", "durationMs": 281, "version": "resource-v1" },
    { "name": "MODEL_5", "status": "SUCCEEDED", "durationMs": 30, "version": "duration-v1" },
    { "name": "MODEL_6", "status": "SUCCEEDED", "durationMs": 15, "version": "overrun-v1" },
    { "name": "CP_SAT",   "status": "SUCCEEDED", "durationMs": 78, "version": "ortools-9.x" }
  ],
  "warnings": [],
  "metadata": {
    "orchestratorVersion": "1.0.0",
    "inputDigestSha256": "fb6c232e09c330f021420ad44076950ef6964aa5872ca0338d64c4172a09537a",
    "attempt": 1
  }
}
```

---

## 🧪 6. Test Suite & E2E Execution Outputs

### Pytest Terminal Log (`pytest ml_orchestrator`)

```text
============================= test session starts =============================
platform win32 -- Python 3.12.8, pytest-8.3.2, pluggy-1.6.0
rootdir: D:\SIH 2026\ml_orchestrator
configfile: pyproject.toml
plugins: anyio-4.12.1, asyncio-0.23.8, typeguard-4.5.2
asyncio: mode=Mode.AUTO
collected 120 items

ml_orchestrator\tests\test_contract_examples.py ........................ [ 20%]
......                                                                   [ 25%]
ml_orchestrator\tests\test_health.py .............                       [ 35%]
ml_orchestrator\tests\test_idempotency.py ..........                     [ 44%]
ml_orchestrator\tests\test_individual_models.py ........................ [ 64%]
..............                                                           [ 75%]
ml_orchestrator\tests\test_model_pipeline_influence.py ..                [ 77%]
ml_orchestrator\tests\test_no_feasible_solution.py ..                    [ 79%]
ml_orchestrator\tests\test_real_artifacts.py .........................   [100%]

====================== 120 passed, 1 warning in 21.23s =======================
```

### E2E Test Runner Log (`python test_ml_orchestrator.py`)

```text
======================================================================
  Railway ML Orchestrator Test Suite — Mode: In-Process TestClient
======================================================================

======================================================================
  1. GET /health Verification
======================================================================
  [PASS] GET /health HTTP 200 (4.2ms)
  [PASS] Service Identity service='railway-ml-orchestrator' schemaVersion='1.0'
  [PASS] 8 Components Status All present: ['CP_SAT', 'MODEL_1', 'MODEL_2', 'MODEL_3', 'MODEL_4', 'MODEL_5', 'MODEL_6', 'ORCHESTRATOR']
  [PASS] Overall Readiness Status=READY for all 8 components

======================================================================
  2. POST /api/v1/orchestrate (Canonical Section 19 Request)
======================================================================
  [PASS] POST /orchestrate HTTP 200 (612.2ms)
  [PASS] Response Status & Correlation status='SUCCESS' requestId='726b0784-9384-4d29-998b-29e55b507fed'
  [PASS] Recommended Blocks Schedule planId='e67d9af4-dd5c-4e28-9781-794b67977bb0', blocks=1, totalMinutes=210
  [PASS] KPIs & Diagnostics coverage=100.0% delay=22min resources=2
  [PASS] Pipeline Components Status 7 components logged: ['MODEL_1', 'MODEL_2', 'MODEL_3', 'MODEL_4', 'MODEL_5', 'MODEL_6', 'CP_SAT']

======================================================================
  3. Idempotency Cache Replay (Section 26)
======================================================================
  [PASS] Duplicate Request HTTP 200 Call 1: 612.2ms, Call 2 (cached): 4.0ms
  [PASS] SHA-256 Digest Equality digest=a2011a2dd9261c93b49e4ca1...

======================================================================
  4. Idempotency Conflict Detection (409 REQUEST_ID_CONFLICT)
======================================================================
  [PASS] Conflict Detection (409) code='REQUEST_ID_CONFLICT' message='This requestId was already used with a different request payload'

======================================================================
  5. Authentication Failure Rejection (401 AUTHENTICATION_FAILED)
======================================================================
  [PASS] Missing Bearer Token -> 401 code='AUTHENTICATION_FAILED'
  [PASS] Invalid Bearer Token -> 401 Rejected invalid credential

======================================================================
  6. Strict Contract Validation (422 INVALID_INPUT)
======================================================================
  [PASS] Bad Contract Version Header -> 422 Rejected X-Contract-Version != 1.0
  [PASS] Unknown Field Rejection -> 422 extra='forbid' successfully caught extra field
  [PASS] Empty Tasks Array -> 422 maintenanceTasks min_length=1 enforced

======================================================================
  7. Graceful NO_FEASIBLE_SOLUTION Handling
======================================================================
  [PASS] Infeasible Solved as HTTP 200 status='NO_FEASIBLE_SOLUTION', planId=null, unscheduledReason='RESOURCE_UNAVAILABLE'

======================================================================
  Verification Summary
======================================================================
  Total Checks: 18
  Passed:       18
  Failed:       0
  Success Rate: 100.0%
```

---

## 📦 7. Dependency Versions & Model Checksums

```yaml
Library & Platform Versions:
  Python: 3.12.8
  scikit-learn: 1.9.0
  XGBoost: 3.3.0
  OR-Tools: 9.10.4067
  Model Directory: d:\SIH 2026\models
```

### Canonical Artifact Checksums (SHA-256)
```yaml
corridor_features.pkl:     3bd66e6231971261df4358443c902f932146795041f6eaade5c3c8d77f2330ab
corridor_model.pkl:        087c7f0ba87407b122ef243ee46adf9aa0519b83214081b02ef47ad4817bf683
duration_features.pkl:     4eff7da080800f34d5bd407c18365c23539420b9172a60ab40047e980f12cc3c
duration_model.pkl:        e8cb1310b083ab268e90cfb34b51b1eb0f10af909cfad34dbf472bbd088fb139
failure_risk_features.pkl: 376fd683a4f6688933cbc048cf92b3972b1ba1fb00617d7fd381a10012d81d22
failure_risk_model.pkl:    46a0f6f1014b03ac2c8e3b2a3d79d6d80936c01bb420ff5fc3afee4a818faf1a
label_encoders.pkl:        b34a12f8d3e5d921e0d099bc294a2a194443381fff83f19d0ae60ef9bc4c40ad
overrun_features.pkl:      4eff7da080800f34d5bd407c18365c23539420b9172a60ab40047e980f12cc3c
overrun_model.pkl:         5155a9d1d0f9b9ebea068a6123dd981e3a0098ffd2cc5026768dc73e1bde5e65
priority_features.pkl:     11dabea468f909a0f73f19fe629c2859f970f98eaf336f54f20fd5663148d69b
priority_model.pkl:        787007c03dc7bcdd16885458002da9ea932e92e55f829e37da31fb7567a6b588
resource_features.pkl:     fc21f50df39793ab2b828613e2170345db174f710e63b3fc0d68c9534c86a10e
resource_model.pkl:        1e0be865165a9f14ded9dbc2d9c39dea7b4d4bcf1e61205e682c415bfa9ad1cb
section_traffic.pkl:       fea5c4397d6ee38d4266b376e3f8aef7e41ac55852fa2fb48ee4c7d68e325c36
sections_df.pkl:           187488454650f748e5b0f6df39303ed5969afb07b9a6a0b8fe44853833dc1827
```
