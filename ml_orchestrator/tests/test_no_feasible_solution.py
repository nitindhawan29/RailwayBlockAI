"""
tests/test_no_feasible_solution.py — NO_FEASIBLE_SOLUTION contract tests.

Verifies:
  1. Infeasible requests return HTTP 200 (not 4xx/5xx).
  2. status == "NO_FEASIBLE_SOLUTION".
  3. planId is null.
  4. recommendedBlocks is empty [].
  5. unscheduledTasks contains all tasks with valid reason codes.
  6. optimizer.status == "INFEASIBLE".
"""

from __future__ import annotations

import copy
import uuid
import pytest
from tests.conftest import SECTION_19_REQUEST

AUTH = {
    "Authorization": "Bearer test-secret-key",
    "X-Contract-Version": "1.0",
    "Content-Type": "application/json",
}


def test_no_feasible_solution_when_all_resources_out_of_service(client):
    """When mandatory resource is OUT_OF_SERVICE and all tasks require it, plan is infeasible."""
    req = copy.deepcopy(SECTION_19_REQUEST)
    req["requestId"] = str(uuid.uuid4())
    # Ensure all tasks require a mandatory resource (e.g. tower wagon)
    for t in req["maintenanceTasks"]:
        t["towerWagonRequired"] = True

    # Set all resources to OUT_OF_SERVICE
    for r in req["resources"]:
        r["status"] = "OUT_OF_SERVICE"

    resp = client.post("/api/v1/orchestrate", json=req, headers=AUTH)
    assert resp.status_code == 200
    data = resp.json()

    assert data["status"] == "NO_FEASIBLE_SOLUTION"
    assert data["planId"] is None
    assert data["recommendedBlocks"] == []
    assert len(data["unscheduledTasks"]) == len(req["maintenanceTasks"])
    assert data["optimizer"]["status"] == "INFEASIBLE"

    for u in data["unscheduledTasks"]:
        assert u["reasonCode"] in ("RESOURCE_UNAVAILABLE", "NO_WINDOW", "CONSTRAINT_CONFLICT")
        assert len(u["message"]) > 0


def test_no_feasible_solution_window_impossible(client):
    """When no tasks can be scheduled due to mandatory resource requirements, plan returns NO_FEASIBLE_SOLUTION."""
    req_inf = copy.deepcopy(SECTION_19_REQUEST)
    req_inf["requestId"] = str(uuid.uuid4())
    
    # Require tower wagon for all tasks, and mark all tower wagons as OUT_OF_SERVICE
    for task in req_inf["maintenanceTasks"]:
        task["towerWagonRequired"] = True

    for resource in req_inf["resources"]:
        if resource["resourceType"] == "TOWER_WAGON":
            resource["status"] = "OUT_OF_SERVICE"

    resp = client.post("/api/v1/orchestrate", json=req_inf, headers=AUTH)
    assert resp.status_code == 200
    data = resp.json()

    assert data["status"] == "NO_FEASIBLE_SOLUTION"
    assert data["planId"] is None
    assert data["recommendedBlocks"] == []
    assert len(data["unscheduledTasks"]) == len(req_inf["maintenanceTasks"])
    assert data["optimizer"]["status"] == "INFEASIBLE"
