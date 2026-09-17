"""
app/api/routes/planning.py — POST /api/v1/orchestrate implementation.

Authentication: Authorization: Bearer <BACKEND_API_KEY>
Required headers (both MANDATORY per frozen V1 contract):
  X-Contract-Version: 1.0  — missing or wrong value → 422
  X-Request-Id             — if present AND does not match body.requestId → 400

Idempotency:
  - SHA-256 body digest computed once; delegated to Orchestrator

Timeout: asyncio.wait_for with ORCHESTRATION_TIMEOUT_MS ceiling (120 s).
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse, Response

from app.api.schemas.errors import ErrorCode, ErrorDetail, ErrorEnvelope, ErrorResponse
from app.api.schemas.request import PlanningRequest
from app.api.schemas.response import PlanningResponse
from app.config import get_settings
from app.exceptions import AuthenticationError

logger = logging.getLogger(__name__)
router = APIRouter(tags=["planning"])


def _error_now() -> str:
    now = datetime.now(timezone.utc)
    ms = now.microsecond // 1000
    return now.strftime(f"%Y-%m-%dT%H:%M:%S.{ms:03d}Z")


def _build_error(
    code: ErrorCode,
    message: str,
    path: str,
    rejected_value: str,
    request_id: str | None = None,
    status_code: int = 422,
) -> tuple[ErrorResponse, int]:
    body = ErrorResponse(
        schemaVersion="1.0",
        requestId=request_id,
        status="ERROR",
        generatedAt=_error_now(),
        error=ErrorEnvelope(
            code=code,
            message=message,
            component="ORCHESTRATOR",
            retryable=False,
            details=[ErrorDetail(
                path=path,
                issue=message,
                rejectedValue=rejected_value,
            )],
        ),
    )
    return body, status_code


@router.post(
    "/api/v1/orchestrate",
    status_code=200,
    summary="V1 planning orchestration",
    description=(
        "Accepts a canonical planning snapshot and returns the final "
        "maintenance block schedule or NO_FEASIBLE_SOLUTION. "
        "Requires Authorization: Bearer <BACKEND_API_KEY>, "
        "X-Contract-Version: 1.0 headers (both mandatory)."
    ),
)
async def orchestrate(
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
    x_contract_version: str = Header(default="", alias="X-Contract-Version"),
    x_request_id: str = Header(default="", alias="X-Request-Id"),
) -> Response:
    settings = get_settings()

    # ── Bearer auth check ──────────────────────────────────────────────────────
    expected = f"Bearer {settings.backend_api_key}"
    if not authorization or authorization != expected:
        raise AuthenticationError("Missing or invalid Authorization: Bearer token")

    # ── Contract version — REQUIRED (not optional) ─────────────────────────────
    if not x_contract_version:
        body, sc = _build_error(
            ErrorCode.INVALID_INPUT,
            "X-Contract-Version header is required",
            "header.X-Contract-Version",
            "(missing)",
        )
        return JSONResponse(status_code=sc, content=body.model_dump())

    if x_contract_version != "1.0":
        body, sc = _build_error(
            ErrorCode.INVALID_INPUT,
            f"X-Contract-Version must be '1.0', got '{x_contract_version}'",
            "header.X-Contract-Version",
            x_contract_version,
        )
        return JSONResponse(status_code=sc, content=body.model_dump())

    # ── Read and parse body ────────────────────────────────────────────────────
    body_bytes: bytes = await raw_request.body()

    try:
        request_obj = PlanningRequest.model_validate_json(body_bytes)
    except Exception as exc:
        from fastapi.exceptions import RequestValidationError
        raise RequestValidationError(
            errors=getattr(exc, "errors", lambda: [{"msg": str(exc), "loc": [], "input": None}])()
        )

    # ── X-Request-Id mismatch — REJECT (not just warn) ────────────────────────
    if x_request_id and x_request_id != request_obj.requestId:
        body, sc = _build_error(
            ErrorCode.INVALID_INPUT,
            (
                f"X-Request-Id header '{x_request_id}' does not match "
                f"body requestId '{request_obj.requestId}'"
            ),
            "header.X-Request-Id",
            x_request_id,
            request_id=request_obj.requestId,
            status_code=400,
        )
        logger.warning(
            "Rejected: X-Request-Id '%s' ≠ body requestId '%s'",
            x_request_id,
            request_obj.requestId,
        )
        return JSONResponse(status_code=sc, content=body.model_dump())

    # ── Orchestrate with timeout ───────────────────────────────────────────────
    orchestrator = raw_request.app.state.orchestrator
    timeout_s = settings.orchestration_timeout_s

    response_obj: PlanningResponse = await asyncio.wait_for(
        orchestrator.run(
            request=request_obj,
            body_bytes=body_bytes,
            attempt=1,
        ),
        timeout=timeout_s,
    )

    return JSONResponse(
        content=response_obj.model_dump(),
        status_code=200,
        headers={
            "X-Request-Id": response_obj.requestId,
            "X-Contract-Version": "1.0",
        },
    )
