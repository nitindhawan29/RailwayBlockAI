"""
tests/test_individual_models.py

Tests for individual model endpoints matching exactly the section 7.1–7.7 schemas.

Verified:
  - Request body fields match the spec
  - Response body fields match the spec
  - Enum values are validated
  - HTTP 401 for bad auth
"""

from __future__ import annotations

import os

import pytest

AUTH = {"Authorization": "Bearer test-secret-key", "Content-Type": "application/json"}


# ── Fixtures ───────────────────────────────────────────────────────────────────

PRIORITY_BODY = {
    "taskId": "TDMS_09999",
    "assetId": "AST_9561",
    "sectionId": "SEC_MRA_GWL",
    "department": "TRD",
    "workType": "OHE adjustment",
    "defectSeverity": "HIGH",
    "overdueDays": 27,
    "daysSinceLastMaintenance": 145,
    "trafficLoad": 78,
    "lengthKm": 32.4,
    "lineType": "DOUBLE",
    "electrified": True,
    "towerWagonRequired": True,
}

FAILURE_RISK_BODY = {
    "taskId": "TDMS_09999",
    "assetId": "AST_9561",
    "department": "TRD",
    "sectionId": "SEC_MRA_GWL",
    "defectSeverity": "HIGH",
    "assetAge": 72,
    "daysSinceLastMaintenance": 145,
    "failureCount30d": 2,
    "failureCount180d": 6,
    "repeatedDefectCount": 2,
    "inspectionScore": 34,
    "codalLifeRemaining": 18,
    "trafficLoad": 78,
    "sectionCriticality": "HIGH",
}

CORRIDOR_BODY = {
    "sectionId": "SEC_NDLS_NZM",
    "blockDurationMin": 120,
    "planningStart": "2026-09-01T00:00:00Z",
    "planningEnd": "2026-09-07T23:59:59Z",
    "passengerMovements": [
        {"trainId": "PASS_10000", "entryTime": "2026-09-02T01:00:00Z", "exitTime": "2026-09-02T01:20:00Z"}
    ],
    "freightMovements": [
        {"trainId": "FRT_10001", "entryTime": "2026-09-02T02:00:00Z", "exitTime": "2026-09-02T02:30:00Z"}
    ],
}

RESOURCE_MATCH_BODY = {
    "sectionId": "SEC_MRA_GWL",
    "requiredStart": "2026-09-02T01:00:00Z",
    "requiredEnd": "2026-09-02T03:00:00Z",
    "requiredResources": ["TOWER_WAGON", "MAINTENANCE_CREW"],
}

DURATION_BODY = {
    "department": "MULTI",
    "sectionId": "SEC_NDLS_NZM",
    "requestedDurationMin": 120,
    "previousConditionPoor": 1,
    "crewSize": 12,
    "numberOfTasks": 3,
    "timeOfDay": 1,
    "historicalProductivity": 0.82,
    "lengthKm": 17.6,
    "lineType": "DOUBLE",
    "electrified": True,
}

OVERRUN_BODY = {
    "department": "MULTI",
    "sectionId": "SEC_NDLS_NZM",
    "requestedDurationMin": 120,
    "previousConditionPoor": 1,
    "crewSize": 12,
    "numberOfTasks": 3,
    "timeOfDay": 1,
    "historicalProductivity": 0.82,
    "lengthKm": 17.6,
    "lineType": "DOUBLE",
    "electrified": True,
}

PLAN_BODY = {
    "runId": "RUN_001",
    "planningHorizon": {
        "start": "2026-09-01T00:00:00Z",
        "end": "2026-09-07T23:59:59Z",
    },
    "strategy": "BALANCED",
    "tasks": [
        {
            "taskId": "TDMS_09999",
            "sectionId": "SEC_MRA_GWL",
            "department": "TRD",
            "workType": "OHE adjustment",
            "priorityScore": 96.4,
            "failureRisk": 0.84,
            "requestedDurationMin": 120,
            "predictedDurationMin": 132,
            "overrunProbability": 0.18,
            "earliestStart": "2026-09-02T00:00:00Z",
            "latestFinish": "2026-09-02T06:00:00Z",
            "powerBlockRequired": True,
            "towerWagonRequired": True,
        }
    ],
    "candidateWindows": [],
    "availableResources": [],
    "trainMovements": [],
    "freightForecasts": [],
    "fixedBlocks": [],
}


# ══════════════════════════════════════════════════════════════════════════════
# 7.1 Priority Engine
# ══════════════════════════════════════════════════════════════════════════════

def test_priority_http_200(client):
    resp = client.post("/api/v1/priority", json=PRIORITY_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_priority_response_fields(client):
    data = client.post("/api/v1/priority", json=PRIORITY_BODY, headers=AUTH).json()
    assert data["taskId"] == "TDMS_09999"
    assert 0 <= data["priorityScore"] <= 100
    assert data["priorityClass"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
    assert data["modelVersion"] == "priority-v1"
    assert isinstance(data["reasons"], list)


def test_priority_reasons_have_feature_and_contribution(client):
    data = client.post("/api/v1/priority", json=PRIORITY_BODY, headers=AUTH).json()
    for r in data["reasons"]:
        assert "feature" in r
        assert "contribution" in r


def test_priority_rejects_bad_severity(client):
    body = dict(PRIORITY_BODY, defectSeverity="SUPER_HIGH")
    resp = client.post("/api/v1/priority", json=body, headers=AUTH)
    assert resp.status_code == 422


def test_priority_rejects_bad_linetype(client):
    body = dict(PRIORITY_BODY, lineType="TRIPLE")
    resp = client.post("/api/v1/priority", json=body, headers=AUTH)
    assert resp.status_code == 422


def test_priority_rejects_no_auth(client):
    resp = client.post("/api/v1/priority", json=PRIORITY_BODY)
    assert resp.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 7.2 Asset Failure Risk
# ══════════════════════════════════════════════════════════════════════════════

def test_failure_risk_http_200(client):
    resp = client.post("/api/v1/failure-risk", json=FAILURE_RISK_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_failure_risk_response_fields(client):
    data = client.post("/api/v1/failure-risk", json=FAILURE_RISK_BODY, headers=AUTH).json()
    assert data["taskId"] == "TDMS_09999"
    assert 0.0 <= data["failureProbability30d"] <= 1.0
    assert data["riskClass"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
    assert data["modelVersion"] == "failure-risk-v1"


def test_failure_risk_high_input_yields_high_prob(client):
    data = client.post("/api/v1/failure-risk", json=FAILURE_RISK_BODY, headers=AUTH).json()
    # With inspectionScore=34 and HIGH severity, probability should be significant
    assert data["failureProbability30d"] > 0.3


def test_failure_risk_rejects_no_auth(client):
    resp = client.post("/api/v1/failure-risk", json=FAILURE_RISK_BODY)
    assert resp.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 7.3 Corridor Window Engine
# ══════════════════════════════════════════════════════════════════════════════

def test_corridor_windows_http_200(client):
    resp = client.post("/api/v1/corridor-windows", json=CORRIDOR_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_corridor_windows_response_fields(client):
    data = client.post("/api/v1/corridor-windows", json=CORRIDOR_BODY, headers=AUTH).json()
    assert data["sectionId"] == "SEC_NDLS_NZM"
    assert 0 <= data["corridorAvailabilityScore"] <= 100
    assert isinstance(data["candidateWindows"], list)


def test_corridor_windows_each_window_structure(client):
    data = client.post("/api/v1/corridor-windows", json=CORRIDOR_BODY, headers=AUTH).json()
    for w in data["candidateWindows"]:
        assert "startTime" in w
        assert "endTime" in w
        assert "estimatedTrainsAffected" in w
        assert "trafficLoadScore" in w
        assert w["startTime"] < w["endTime"]


def test_corridor_windows_multiple_returned(client):
    data = client.post("/api/v1/corridor-windows", json=CORRIDOR_BODY, headers=AUTH).json()
    assert len(data["candidateWindows"]) >= 1, "Should return at least 1 candidate window"


def test_corridor_windows_rejects_no_auth(client):
    resp = client.post("/api/v1/corridor-windows", json=CORRIDOR_BODY)
    assert resp.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 7.4 Resource Matching
# ══════════════════════════════════════════════════════════════════════════════

def test_resource_match_http_200(client):
    resp = client.post("/api/v1/resource-match", json=RESOURCE_MATCH_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_resource_match_response_fields(client):
    data = client.post("/api/v1/resource-match", json=RESOURCE_MATCH_BODY, headers=AUTH).json()
    assert isinstance(data["allResourcesAvailable"], bool)
    assert isinstance(data["matches"], list)
    assert data["modelVersion"] == "resource-v1"


def test_resource_match_match_structure(client):
    data = client.post("/api/v1/resource-match", json=RESOURCE_MATCH_BODY, headers=AUTH).json()
    for m in data["matches"]:
        assert "resourceId" in m
        assert "resourceType" in m
        assert 0.0 <= m["availabilityProbability"] <= 1.0


def test_resource_match_count_equals_requested(client):
    data = client.post("/api/v1/resource-match", json=RESOURCE_MATCH_BODY, headers=AUTH).json()
    assert len(data["matches"]) == len(RESOURCE_MATCH_BODY["requiredResources"])


def test_resource_match_rejects_empty_resources(client):
    body = dict(RESOURCE_MATCH_BODY, requiredResources=[])
    resp = client.post("/api/v1/resource-match", json=body, headers=AUTH)
    assert resp.status_code == 422


def test_resource_match_rejects_no_auth(client):
    resp = client.post("/api/v1/resource-match", json=RESOURCE_MATCH_BODY)
    assert resp.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 7.5 Block Duration Prediction
# ══════════════════════════════════════════════════════════════════════════════

def test_block_duration_http_200(client):
    resp = client.post("/api/v1/block-duration", json=DURATION_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_block_duration_response_fields(client):
    data = client.post("/api/v1/block-duration", json=DURATION_BODY, headers=AUTH).json()
    assert data["predictedDurationMin"] >= DURATION_BODY["requestedDurationMin"]
    assert isinstance(data["drivers"], list)
    assert data["modelVersion"] == "duration-v1"


def test_block_duration_poor_condition_inflates(client):
    good = dict(DURATION_BODY, previousConditionPoor=0, numberOfTasks=1)
    poor = dict(DURATION_BODY, previousConditionPoor=1, numberOfTasks=1)
    d_good = client.post("/api/v1/block-duration", json=good, headers=AUTH).json()
    d_poor = client.post("/api/v1/block-duration", json=poor, headers=AUTH).json()
    assert d_poor["predictedDurationMin"] >= d_good["predictedDurationMin"]


def test_block_duration_drivers_have_feature_and_contribution(client):
    data = client.post("/api/v1/block-duration", json=DURATION_BODY, headers=AUTH).json()
    for d in data["drivers"]:
        assert "feature" in d
        assert "contribution" in d


def test_block_duration_rejects_no_auth(client):
    resp = client.post("/api/v1/block-duration", json=DURATION_BODY)
    assert resp.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 7.6 Block Overrun Prediction
# ══════════════════════════════════════════════════════════════════════════════

def test_block_overrun_http_200(client):
    resp = client.post("/api/v1/block-overrun", json=OVERRUN_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_block_overrun_response_fields(client):
    data = client.post("/api/v1/block-overrun", json=OVERRUN_BODY, headers=AUTH).json()
    assert 0.0 <= data["overrunProbability"] <= 1.0
    assert data["riskClass"] in ("LOW", "MEDIUM", "HIGH")
    assert data["modelVersion"] == "overrun-v1"


def test_block_overrun_poor_condition_increases_probability(client):
    good = dict(OVERRUN_BODY, previousConditionPoor=0)
    poor = dict(OVERRUN_BODY, previousConditionPoor=1)
    d_good = client.post("/api/v1/block-overrun", json=good, headers=AUTH).json()
    d_poor = client.post("/api/v1/block-overrun", json=poor, headers=AUTH).json()
    assert d_poor["overrunProbability"] >= d_good["overrunProbability"]


def test_block_overrun_rejects_invalid_timeofday(client):
    body = dict(OVERRUN_BODY, timeOfDay=5)
    resp = client.post("/api/v1/block-overrun", json=body, headers=AUTH)
    assert resp.status_code == 422


def test_block_overrun_rejects_no_auth(client):
    resp = client.post("/api/v1/block-overrun", json=OVERRUN_BODY)
    assert resp.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 7.7 CP-SAT Integrated Planner
# ══════════════════════════════════════════════════════════════════════════════

def test_plan_http_200(client):
    resp = client.post("/api/v1/plan", json=PLAN_BODY, headers=AUTH)
    assert resp.status_code == 200, resp.text


def test_plan_response_fields(client):
    data = client.post("/api/v1/plan", json=PLAN_BODY, headers=AUTH).json()
    assert data["solverStatus"] in ("OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN")
    assert isinstance(data["solverTimeMs"], int) and data["solverTimeMs"] >= 0
    assert isinstance(data["blocks"], list)
    assert isinstance(data["unscheduledTasks"], list)
    assert isinstance(data["warnings"], list)
    assert data["solverVersion"] == "cp-sat-v1"


def test_plan_blocks_structure(client):
    data = client.post("/api/v1/plan", json=PLAN_BODY, headers=AUTH).json()
    for b in data["blocks"]:
        assert "blockId" in b
        assert "sectionId" in b
        assert "startTime" in b
        assert "endTime" in b
        assert isinstance(b["taskIds"], list)
        assert isinstance(b["blockTypes"], list)
        assert isinstance(b["resourceIds"], list)
        assert b["reservedDurationMin"] > 0
        assert 0 <= b["utilizationPct"] <= 100
        assert b["affectedTrainMinutes"] >= 0


def test_plan_all_tasks_accounted(client):
    data = client.post("/api/v1/plan", json=PLAN_BODY, headers=AUTH).json()
    scheduled_tasks = set()
    for b in data["blocks"]:
        scheduled_tasks.update(b["taskIds"])
    unscheduled_tasks = {u["taskId"] for u in data["unscheduledTasks"]}
    all_tasks = {t["taskId"] for t in PLAN_BODY["tasks"]}
    # Every task must be either scheduled or unscheduled
    assert all_tasks == scheduled_tasks | unscheduled_tasks


def test_plan_rejects_empty_tasks(client):
    body = dict(PLAN_BODY, tasks=[])
    resp = client.post("/api/v1/plan", json=body, headers=AUTH)
    assert resp.status_code == 422


def test_plan_rejects_invalid_strategy(client):
    body = dict(PLAN_BODY, strategy="INVALID_STRATEGY")
    resp = client.post("/api/v1/plan", json=body, headers=AUTH)
    assert resp.status_code == 422


def test_plan_rejects_no_auth(client):
    resp = client.post("/api/v1/plan", json=PLAN_BODY)
    assert resp.status_code == 401
