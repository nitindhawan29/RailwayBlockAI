"""
tests/test_contract_examples.py — Contract fixture tests (Sections 19, 21, 22).

Uses the exact request example from Section 19 and validates that the response
matches the structural requirements of Section 21 (success) and Section 22 (error).

Does NOT assert exact field values that depend on solver timing or UUIDs —
instead validates structure, types, enums, and reference integrity.
"""

from __future__ import annotations

import re
import uuid

import pytest

from tests.conftest import SECTION_19_REQUEST

_RFC3339_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}"
    r"(\.\d+)?"
    r"(Z|[+-]\d{2}:\d{2})$"
)


# ── Helpers ────────────────────────────────────────────────────────────────────

def _is_rfc3339(s: str) -> bool:
    return bool(_RFC3339_RE.match(s))


def _is_uuid(s: str) -> bool:
    try:
        uuid.UUID(s)
        return True
    except (ValueError, AttributeError):
        return False


def _post_orchestrate(client, auth_headers, body: dict):
    return client.post(
        "/api/v1/orchestrate",
        json=body,
        headers=auth_headers,
    )


# ── Authentication ─────────────────────────────────────────────────────────────

def test_missing_auth_returns_401(client):
    resp = client.post(
        "/api/v1/orchestrate",
        json=SECTION_19_REQUEST,
        headers={"Content-Type": "application/json"},
    )
    assert resp.status_code == 401
    data = resp.json()
    assert data["status"] == "ERROR"
    assert data["error"]["code"] == "AUTHENTICATION_FAILED"


def test_wrong_auth_returns_401(client):
    resp = client.post(
        "/api/v1/orchestrate",
        json=SECTION_19_REQUEST,
        headers={
            "Authorization": "Bearer wrong-key",
            "X-Contract-Version": "1.0",
            "Content-Type": "application/json",
        },
    )
    assert resp.status_code == 401


def test_wrong_contract_version_returns_422(client, auth_headers):
    headers = dict(auth_headers)
    headers["X-Contract-Version"] = "2.0"
    resp = client.post("/api/v1/orchestrate", json=SECTION_19_REQUEST, headers=headers)
    assert resp.status_code == 422


# ── Section 19 request accepted ────────────────────────────────────────────────

def test_section19_request_accepted(client, auth_headers):
    resp = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST)
    assert resp.status_code == 200, f"Expected 200, got {resp.status_code}: {resp.text[:300]}"


# ── Response top-level structure (Section 21) ──────────────────────────────────

def test_response_schema_version(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert data["schemaVersion"] == "1.0"


def test_response_request_id_echoed(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert data["requestId"] == SECTION_19_REQUEST["requestId"]


def test_response_status_valid(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert data["status"] in ("SUCCESS", "NO_FEASIBLE_SOLUTION")


def test_response_generated_at_is_rfc3339(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert _is_rfc3339(data["generatedAt"]), f"generatedAt: {data['generatedAt']!r}"


def test_response_plan_id_when_success(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    if data["status"] == "SUCCESS":
        assert data["planId"] is not None
        assert _is_uuid(data["planId"])
    else:
        assert data["planId"] is None


def test_response_summary_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    s = data["summary"]
    assert "planningWindow" in s
    assert "totalMaintenanceTasks" in s
    assert "scheduledMaintenanceTasks" in s
    assert "unscheduledMaintenanceTasks" in s
    assert "recommendedBlockCount" in s
    assert "totalBlockMinutes" in s


def test_response_summary_counts_sum_to_total(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    s = data["summary"]
    assert (
        s["scheduledMaintenanceTasks"] + s["unscheduledMaintenanceTasks"]
        == s["totalMaintenanceTasks"]
    ), f"Count mismatch: {s}"


def test_response_summary_total_matches_input(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert data["summary"]["totalMaintenanceTasks"] == len(SECTION_19_REQUEST["maintenanceTasks"])


def test_response_recommended_blocks_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    if data["status"] == "NO_FEASIBLE_SOLUTION":
        assert data["recommendedBlocks"] == []
        return
    for block in data["recommendedBlocks"]:
        assert _is_uuid(block["blockId"])
        assert isinstance(block["sectionId"], int) and block["sectionId"] > 0
        assert _is_rfc3339(block["startTime"])
        assert _is_rfc3339(block["endTime"])
        assert block["endTime"] > block["startTime"]
        assert isinstance(block["durationMin"], int) and block["durationMin"] > 0
        assert isinstance(block["maintenanceTaskIds"], list)
        assert len(block["maintenanceTaskIds"]) >= 1
        assert "resourceAssignments" in block
        assert "requirements" in block
        assert "affectedTraffic" in block


def test_response_block_task_ids_are_input_refs(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    valid_task_ids = {t["taskId"] for t in SECTION_19_REQUEST["maintenanceTasks"]}
    for block in data["recommendedBlocks"]:
        for tid in block["maintenanceTaskIds"]:
            assert tid in valid_task_ids, f"Unknown taskId in block: {tid}"


def test_response_block_section_ids_are_input_refs(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    valid_section_ids = {s["sectionId"] for s in SECTION_19_REQUEST["sections"]}
    for block in data["recommendedBlocks"]:
        assert block["sectionId"] in valid_section_ids


def test_response_resource_assignments_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    valid_resource_ids = {r["resourceId"] for r in SECTION_19_REQUEST["resources"]}
    for block in data["recommendedBlocks"]:
        for ra in block["resourceAssignments"]:
            assert ra["role"] in ("CREW", "MACHINE", "TOWER_WAGON")
            assert isinstance(ra["units"], int) and ra["units"] > 0
            assert ra["resourceId"] in valid_resource_ids


def test_scheduled_tasks_have_required_resource_assignments(client, auth_headers):
    """A SUCCESS block must not omit crew, machine, or tower-wagon requirements."""
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    tasks = {task["taskId"]: task for task in SECTION_19_REQUEST["maintenanceTasks"]}
    resources = {resource["resourceId"]: resource for resource in SECTION_19_REQUEST["resources"]}

    for block in data["recommendedBlocks"]:
        assignments = block["resourceAssignments"]
        for task_id in block["maintenanceTaskIds"]:
            task = tasks[task_id]
            if task["requestedCrewSize"]:
                assert any(
                    assignment["role"] == "CREW"
                    and assignment["units"] >= task["requestedCrewSize"]
                    and resources[assignment["resourceId"]]["resourceType"] == "MAINTENANCE_CREW"
                    and resources[assignment["resourceId"]]["department"] in (None, task["department"])
                    for assignment in assignments
                )
            if task["machineRequired"]:
                assert any(
                    assignment["role"] == "MACHINE"
                    and resources[assignment["resourceId"]]["resourceType"] == task["machineRequired"]
                    for assignment in assignments
                )
            if task["towerWagonRequired"]:
                assert any(
                    assignment["role"] == "TOWER_WAGON"
                    and resources[assignment["resourceId"]]["resourceType"] == "TOWER_WAGON"
                    for assignment in assignments
                )


def test_response_unscheduled_tasks_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    valid_task_ids = {t["taskId"] for t in SECTION_19_REQUEST["maintenanceTasks"]}
    valid_reasons = {
        "NO_WINDOW", "RESOURCE_UNAVAILABLE", "TRAFFIC_CONFLICT",
        "DEPENDENCY_CONFLICT", "CONSTRAINT_CONFLICT",
    }
    for u in data["unscheduledTasks"]:
        assert u["maintenanceTaskId"] in valid_task_ids
        assert u["reasonCode"] in valid_reasons
        assert isinstance(u["message"], str) and len(u["message"]) <= 500


def test_response_kpis_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    kpis = data["kpis"]
    assert 0 <= kpis["taskCoveragePct"] <= 100
    assert kpis["totalBlockMinutes"] >= 0
    assert kpis["resourceAssignments"] >= 0
    assert kpis["affectedTrainCount"] >= 0
    assert kpis["affectedFreightCount"] >= 0
    assert kpis["estimatedDelayMinutes"] >= 0


def test_response_optimizer_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    opt = data["optimizer"]
    assert opt["solver"] == "CP-SAT"
    assert opt["status"] in ("OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN")
    assert isinstance(opt["solveDurationMs"], int) and opt["solveDurationMs"] >= 0


def test_response_components_count(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert len(data["components"]) == 7, (
        f"Expected 7 pipeline components, got {len(data['components'])}"
    )


def test_response_component_names(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    names = {c["name"] for c in data["components"]}
    expected = {"MODEL_1", "MODEL_2", "MODEL_3", "MODEL_4", "MODEL_5", "MODEL_6", "CP_SAT"}
    assert names == expected


def test_response_metadata_structure(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    meta = data["metadata"]
    assert isinstance(meta["orchestratorVersion"], str)
    assert re.fullmatch(r"[0-9a-f]{64}", meta["inputDigestSha256"])
    assert isinstance(meta["attempt"], int) and meta["attempt"] >= 1


def test_response_warnings_is_list(client, auth_headers):
    data = _post_orchestrate(client, auth_headers, SECTION_19_REQUEST).json()
    assert isinstance(data["warnings"], list)


# ── Section 22 error contract — INVALID_INPUT ─────────────────────────────────

def test_invalid_schema_version_returns_422(client, auth_headers):
    body = dict(SECTION_19_REQUEST, schemaVersion="2.0")
    resp = _post_orchestrate(client, auth_headers, body)
    assert resp.status_code == 422
    data = resp.json()
    assert data["status"] == "ERROR"
    assert data["error"]["code"] == "INVALID_INPUT"
    assert data["error"]["retryable"] is False
    assert isinstance(data["error"]["details"], list)


def test_empty_maintenance_tasks_returns_422(client, auth_headers):
    body = dict(SECTION_19_REQUEST, maintenanceTasks=[])
    resp = _post_orchestrate(client, auth_headers, body)
    assert resp.status_code == 422
    data = resp.json()
    assert data["error"]["code"] == "INVALID_INPUT"


def test_invalid_uuid_returns_422(client, auth_headers):
    body = dict(SECTION_19_REQUEST, requestId="not-a-uuid")
    resp = _post_orchestrate(client, auth_headers, body)
    assert resp.status_code == 422


def test_unknown_field_in_body_returns_422(client, auth_headers):
    body = dict(SECTION_19_REQUEST, unknownField="should_be_rejected")
    resp = _post_orchestrate(client, auth_headers, body)
    assert resp.status_code == 422


def test_invalid_department_enum_returns_422(client, auth_headers):
    import copy
    body = copy.deepcopy(SECTION_19_REQUEST)
    body["maintenanceTasks"][0]["department"] = "INVALID_DEPT"
    resp = _post_orchestrate(client, auth_headers, body)
    assert resp.status_code == 422


def test_error_response_has_schema_version(client, auth_headers):
    body = dict(SECTION_19_REQUEST, schemaVersion="bad")
    data = _post_orchestrate(client, auth_headers, body).json()
    assert data.get("schemaVersion") == "1.0"


def test_error_response_has_generated_at(client, auth_headers):
    body = dict(SECTION_19_REQUEST, schemaVersion="bad")
    data = _post_orchestrate(client, auth_headers, body).json()
    assert _is_rfc3339(data["generatedAt"])
