"""
tests/conftest.py — Shared test fixtures.

Provides:
  - A configured TestClient that uses the full FastAPI app with test settings
  - The exact Section 19 request fixture
  - Bearer auth headers
"""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

# Override env vars before importing app
os.environ.setdefault("BACKEND_API_KEY", "test-secret-key")
os.environ.setdefault("APP_ENV", "development")


@pytest.fixture(scope="session")
def client():
    """Session-scoped TestClient — loads models once for all tests."""
    # Clear lru_cache so test settings are used
    from app.config import get_settings
    get_settings.cache_clear()

    from app.main import app
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture(scope="session")
def auth_headers():
    return {
        "Authorization": "Bearer test-secret-key",
        "X-Contract-Version": "1.0",
        "Content-Type": "application/json",
    }


# ── Exact Section 19 request fixture ──────────────────────────────────────────

SECTION_19_REQUEST = {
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
            "trafficBlockRequired": True,
            "machineRequired": "TAMPING_MACHINE",
            "disconnectionRequired": False,
            "powerBlockRequired": False,
            "towerWagonRequired": False,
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
            "trafficBlockRequired": False,
            "machineRequired": None,
            "disconnectionRequired": True,
            "powerBlockRequired": False,
            "towerWagonRequired": False,
            "remarks": None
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
            "trafficBlockRequired": True,
            "machineRequired": None,
            "disconnectionRequired": False,
            "powerBlockRequired": True,
            "towerWagonRequired": True,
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
        {"code": "BPL", "name": "Bhopal Junction", "division": "Bhopal", "zone": "WCR"},
        {"code": "RKMP", "name": "Rani Kamlapati", "division": "Bhopal", "zone": "WCR"}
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
            "availability": [
                {
                    "availableFrom": "2026-09-01T20:00:00+05:30",
                    "availableTo": "2026-09-02T06:00:00+05:30"
                }
            ]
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
            "availability": [
                {
                    "availableFrom": "2026-09-01T21:00:00+05:30",
                    "availableTo": "2026-09-02T05:00:00+05:30"
                }
            ]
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
            "availability": [
                {
                    "availableFrom": "2026-09-01T22:00:00+05:30",
                    "availableTo": "2026-09-02T05:00:00+05:30"
                }
            ]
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
            "blockOverrun": True,
            "previousConditionPoor": True,
            "assetFailedWithin30Days": False,
            "trainsAffected": 2,
            "blockDate": "2026-08-01T00:00:00.000Z"
        }
    ]
}
