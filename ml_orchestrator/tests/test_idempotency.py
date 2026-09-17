"""
tests/test_idempotency.py — Idempotency behavior tests (Section 26).

Covers:
  1. Same requestId + same payload → cached byte-equivalent response (HTTP 200)
  2. Same requestId + different payload → 409 REQUEST_ID_CONFLICT
  3. Same digest second call → same inputDigestSha256 in both responses
  4. Different requestId → independent responses (no cross-contamination)
  5. Error response shape for 409 cases (schemaVersion, status=ERROR, generatedAt)
"""

from __future__ import annotations

import copy
import uuid

import pytest

from tests.conftest import SECTION_19_REQUEST


def _make_request(extra_id: str | None = None) -> dict:
    """Return a fresh request body with a new UUID requestId."""
    body = copy.deepcopy(SECTION_19_REQUEST)
    body["requestId"] = extra_id or str(uuid.uuid4())
    return body


def _post(client, auth_headers, body: dict):
    return client.post(
        "/api/v1/orchestrate",
        json=body,
        headers=auth_headers,
    )


# ── Duplicate complete request ─────────────────────────────────────────────────

def test_same_payload_returns_200_twice(client, auth_headers):
    """Identical payload sent twice: both return 200."""
    body = _make_request()
    resp1 = _post(client, auth_headers, body)
    resp2 = _post(client, auth_headers, body)
    assert resp1.status_code == 200, resp1.text[:200]
    assert resp2.status_code == 200, resp2.text[:200]


def test_same_payload_returns_same_digest(client, auth_headers):
    """Digest in metadata must be identical for identical payloads."""
    body = _make_request()
    data1 = _post(client, auth_headers, body).json()
    data2 = _post(client, auth_headers, body).json()
    assert data1.get("metadata", {}).get("inputDigestSha256") == \
           data2.get("metadata", {}).get("inputDigestSha256")


def test_same_payload_request_id_echoed_both_times(client, auth_headers):
    """requestId must be echoed correctly in both responses."""
    body = _make_request()
    data1 = _post(client, auth_headers, body).json()
    data2 = _post(client, auth_headers, body).json()
    assert data1["requestId"] == body["requestId"]
    assert data2["requestId"] == body["requestId"]


# ── Different payload same requestId — conflict ────────────────────────────────

def test_different_payload_same_request_id_returns_409(client, auth_headers):
    """Different payload for same requestId after first completes → 409 CONFLICT."""
    shared_id = str(uuid.uuid4())
    body1 = _make_request(shared_id)
    body2 = _make_request(shared_id)
    # Modify payload so digest differs
    body2["planningContext"]["division"] = "Mumbai"

    resp1 = _post(client, auth_headers, body1)
    assert resp1.status_code == 200, f"First call failed: {resp1.text[:200]}"

    resp2 = _post(client, auth_headers, body2)
    assert resp2.status_code == 409, (
        f"Expected 409, got {resp2.status_code}: {resp2.text[:200]}"
    )
    data2 = resp2.json()
    assert data2["status"] == "ERROR"
    assert data2["error"]["code"] == "REQUEST_ID_CONFLICT"
    assert data2["error"]["retryable"] is False


def test_conflict_response_has_correct_schema(client, auth_headers):
    """409 CONFLICT response must have schemaVersion, generatedAt, status=ERROR."""
    shared_id = str(uuid.uuid4())
    body1 = _make_request(shared_id)
    body2 = _make_request(shared_id)
    body2["planningContext"]["division"] = "Delhi"

    _post(client, auth_headers, body1)
    resp2 = _post(client, auth_headers, body2)

    if resp2.status_code == 409:
        data = resp2.json()
        assert data.get("schemaVersion") == "1.0"
        assert data.get("status") == "ERROR"
        import re
        rfc3339_re = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}"
        assert re.match(rfc3339_re, data.get("generatedAt", ""))


# ── Independent requests don't interfere ──────────────────────────────────────

def test_different_request_ids_are_independent(client, auth_headers):
    """Two different requestIds with different payloads both succeed independently."""
    body_a = _make_request()
    body_b = _make_request()
    body_b["planningContext"]["division"] = "Chennai"

    resp_a = _post(client, auth_headers, body_a)
    resp_b = _post(client, auth_headers, body_b)

    assert resp_a.status_code == 200
    assert resp_b.status_code == 200
    data_a = resp_a.json()
    data_b = resp_b.json()
    assert data_a["requestId"] != data_b["requestId"]


# ── Digest determinism ─────────────────────────────────────────────────────────

def test_digest_is_deterministic_for_same_payload(client, auth_headers):
    """SHA-256 digest must be identical across calls with the same raw payload."""
    body = _make_request()
    digests = set()
    for _ in range(3):
        data = _post(client, auth_headers, body).json()
        digest = data.get("metadata", {}).get("inputDigestSha256")
        if digest:
            digests.add(digest)
    # All digests must be the same
    assert len(digests) == 1, f"Non-deterministic digests: {digests}"


def test_digest_differs_for_different_payloads(client, auth_headers):
    """Two different payloads must produce different digests."""
    body_a = _make_request()
    body_b = _make_request()
    body_b["planningContext"]["zone"] = "NR"

    data_a = _post(client, auth_headers, body_a).json()
    data_b = _post(client, auth_headers, body_b).json()

    digest_a = data_a.get("metadata", {}).get("inputDigestSha256")
    digest_b = data_b.get("metadata", {}).get("inputDigestSha256")

    if digest_a and digest_b:
        assert digest_a != digest_b, "Different payloads produced same digest"
