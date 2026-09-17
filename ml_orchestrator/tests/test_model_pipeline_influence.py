"""
tests/test_model_pipeline_influence.py — Tests that ML model signals influence CP-SAT decisions.
"""

from __future__ import annotations

import copy
import pytest
from tests.conftest import SECTION_19_REQUEST

import uuid

AUTH = {
    "Authorization": "Bearer test-secret-key",
    "X-Contract-Version": "1.0",
    "Content-Type": "application/json",
}


def test_high_priority_scheduled_over_low_priority_when_window_constrained(client):
    """When only 1 task can fit in a window, high priority task should be scheduled."""
    req = copy.deepcopy(SECTION_19_REQUEST)
    req["requestId"] = str(uuid.uuid4())
    # Give two tasks identical window of 120 minutes on section 1, both requiring traffic block
    req["maintenanceTasks"] = [
        {
            "taskId": "TASK_HIGH_PRIORITY",
            "assetId": "ENG_TRACK_001",
            "sectionId": 1,
            "department": "ENGINEERING",
            "workType": "Track tamping",
            "defectSeverity": "CRITICAL",  # yields high priority score
            "dueDate": "2026-09-01T23:00:00.000Z",  # overdue
            "earliestStart": "2026-09-01T22:00:00+05:30",
            "latestFinish": "2026-09-02T00:00:00+05:30",
            "requestedDurationMin": 120,
            "requestedCrewSize": 5,
            "trafficBlockRequired": True,
            "machineRequired": None,
            "disconnectionRequired": False,
            "powerBlockRequired": False,
            "towerWagonRequired": False,
            "remarks": None,
        },
        {
            "taskId": "TASK_LOW_PRIORITY",
            "assetId": "ST_SIGNAL_014",
            "sectionId": 1,
            "department": "ST",
            "workType": "Signal cable testing",
            "defectSeverity": "LOW",  # yields low priority score
            "dueDate": "2026-09-10T18:30:00.000Z",
            "earliestStart": "2026-09-01T22:00:00+05:30",
            "latestFinish": "2026-09-02T00:00:00+05:30",
            "requestedDurationMin": 120,
            "requestedCrewSize": 4,
            "trafficBlockRequired": True,
            "machineRequired": None,
            "disconnectionRequired": False,
            "powerBlockRequired": False,
            "towerWagonRequired": False,
            "remarks": None,
        },
    ]

    resp = client.post("/api/v1/orchestrate", json=req, headers=AUTH)
    assert resp.status_code == 200
    data = resp.json()

    assert data["status"] == "SUCCESS"
    assert len(data["recommendedBlocks"]) == 1
    block = data["recommendedBlocks"][0]
    # TASK_HIGH_PRIORITY should be in the scheduled block
    assert "TASK_HIGH_PRIORITY" in block["maintenanceTaskIds"]
    # TASK_LOW_PRIORITY should be unscheduled
    unsched_ids = [u["maintenanceTaskId"] for u in data["unscheduledTasks"]]
    assert "TASK_LOW_PRIORITY" in unsched_ids


def test_pipeline_component_results_reported(client):
    """Pipeline response must include 7 components, all SUCCEEDED on valid request."""
    resp = client.post("/api/v1/orchestrate", json=SECTION_19_REQUEST, headers=AUTH)
    assert resp.status_code == 200
    data = resp.json()

    components = data["components"]
    assert len(components) == 7
    names = {c["name"] for c in components}
    expected = {"MODEL_1", "MODEL_2", "MODEL_3", "MODEL_4", "MODEL_5", "MODEL_6", "CP_SAT"}
    assert names == expected
    for c in components:
        assert c["status"] == "SUCCEEDED"
        assert c["durationMs"] >= 0
