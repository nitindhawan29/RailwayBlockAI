"""
app/api/routes/planning.py — POST /api/v1/orchestrate implementation.

Authentication: Authorization: Bearer <BACKEND_API_KEY>
Required headers: X-Contract-Version: 1.0

Idempotency:
  - X-Request-Id header should match body.requestId
  - SHA-256 body digest computed once; delegated to Orchestrator

Timeout: asyncio.wait_for with ORCHESTRATION_TIMEOUT_MS ceiling (120 s).
"""

from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse, Response

from app.api.schemas.request import PlanningRequest
from app.api.schemas.response import PlanningResponse
from app.config import get_settings
from app.exceptions import AuthenticationError

logger = logging.getLogger(__name__)
router = APIRouter(tags=["planning"])


@router.post(
    "/api/v1/orchestrate",
    status_code=200,
    summary="V1 planning orchestration",
    description=(
        "Accepts a canonical planning snapshot and returns the final "
        "maintenance block schedule or NO_FEASIBLE_SOLUTION. "
        "Requires Authorization: Bearer <BACKEND_API_KEY> and "
        "X-Contract-Version: 1.0 headers."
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

    # ── Contract version check ─────────────────────────────────────────────────
    if x_contract_version and x_contract_version != "1.0":
        from app.api.schemas.errors import ErrorCode, ErrorDetail, ErrorEnvelope, ErrorResponse
        from datetime import datetime, timezone

        now = datetime.now(timezone.utc)
        ms = now.microsecond // 1000
        generated_at = now.strftime(f"%Y-%m-%dT%H:%M:%S.{ms:03d}Z")

        body = ErrorResponse(
            schemaVersion="1.0",
            requestId=None,
            status="ERROR",
            generatedAt=generated_at,
            error=ErrorEnvelope(
                code=ErrorCode.INVALID_INPUT,
                message=f"X-Contract-Version must be '1.0', got '{x_contract_version}'",
                component="ORCHESTRATOR",
                retryable=False,
                details=[ErrorDetail(
                    path="header.X-Contract-Version",
                    issue="must be '1.0'",
                    rejectedValue=x_contract_version,
                )],
            ),
        )
        return JSONResponse(status_code=422, content=body.model_dump())

    # ── Read and parse body ────────────────────────────────────────────────────
    body_bytes: bytes = await raw_request.body()

    # FastAPI will parse + validate via Pydantic; we get the raw bytes first
    # then parse manually so we can capture body_bytes for idempotency.
    try:
        request_obj = PlanningRequest.model_validate_json(body_bytes)
    except Exception as exc:
        # Re-raise so the global handler returns the correct error envelope
        from fastapi.exceptions import RequestValidationError
        raise RequestValidationError(errors=getattr(exc, "errors", lambda: [{"msg": str(exc), "loc": [], "input": None}])())

    # Validate X-Request-Id matches body if both provided
    if x_request_id and x_request_id != request_obj.requestId:
        logger.warning(
            "X-Request-Id header '%s' does not match body requestId '%s'",
            x_request_id,
            request_obj.requestId,
        )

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
