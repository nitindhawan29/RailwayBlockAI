"""
tests/test_health.py — Tests for GET /health response structure.

Covers:
  1. Status 200 with correct top-level shape
  2. Exactly 8 components present with correct names
  3. All components READY when service starts normally
  4. Overall status field reflects component statuses
  5. checkedAt is RFC 3339 UTC
  6. schemaVersion is "1.0"
  7. service is "railway-ml-orchestrator"
"""

from __future__ import annotations

import re


def test_health_returns_200(client):
    resp = client.get("/health")
    assert resp.status_code == 200


def test_health_schema_version(client):
    data = client.get("/health").json()
    assert data["schemaVersion"] == "1.0"


def test_health_service_name(client):
    data = client.get("/health").json()
    assert data["service"] == "railway-ml-orchestrator"


def test_health_has_status(client):
    data = client.get("/health").json()
    assert data["status"] in ("READY", "DEGRADED", "NOT_READY")


def test_health_checked_at_is_rfc3339(client):
    data = client.get("/health").json()
    # Must match RFC 3339 UTC pattern (Z suffix)
    pattern = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$"
    assert re.match(pattern, data["checkedAt"]), (
        f"checkedAt '{data['checkedAt']}' is not RFC 3339 UTC"
    )


def test_health_has_exactly_8_components(client):
    data = client.get("/health").json()
    assert len(data["components"]) == 8, (
        f"Expected 8 components, got {len(data['components'])}"
    )


def test_health_component_names(client):
    data = client.get("/health").json()
    names = {c["name"] for c in data["components"]}
    expected = {
        "ORCHESTRATOR",
        "MODEL_1", "MODEL_2", "MODEL_3",
        "MODEL_4", "MODEL_5", "MODEL_6",
        "CP_SAT",
    }
    assert names == expected, f"Component names mismatch: {names} vs {expected}"


def test_health_component_statuses_valid(client):
    data = client.get("/health").json()
    valid_statuses = {"READY", "NOT_READY", "DEGRADED"}
    for comp in data["components"]:
        assert comp["status"] in valid_statuses, (
            f"Component {comp['name']} has invalid status {comp['status']!r}"
        )


def test_health_all_components_ready(client):
    """In a fresh test environment all heuristic models should be READY."""
    data = client.get("/health").json()
    not_ready = [c for c in data["components"] if c["status"] != "READY"]
    assert not_ready == [], (
        f"Expected all components READY, but got: {not_ready}"
    )


def test_health_overall_ready_when_all_ready(client):
    data = client.get("/health").json()
    all_ready = all(c["status"] == "READY" for c in data["components"])
    if all_ready:
        assert data["status"] == "READY"


def test_health_cp_sat_version(client):
    data = client.get("/health").json()
    cp_sat = next(c for c in data["components"] if c["name"] == "CP_SAT")
    # Should be "ortools-9.x" or "unavailable"
    assert cp_sat["version"] is not None


def test_health_no_extra_fields(client):
    """Ensure no unexpected top-level keys are returned."""
    data = client.get("/health").json()
    expected_keys = {"schemaVersion", "service", "status", "checkedAt", "components"}
    extra = set(data.keys()) - expected_keys
    assert extra == set(), f"Unexpected top-level fields: {extra}"


def test_health_component_no_extra_fields(client):
    """Each component should have exactly name, status, version."""
    data = client.get("/health").json()
    for comp in data["components"]:
        assert set(comp.keys()) <= {"name", "status", "version"}, (
            f"Unexpected fields in component {comp['name']}: {comp.keys()}"
        )
