"""
app/exceptions/handlers.py — Global FastAPI exception handlers.

Each handler maps a Python exception to the exact error envelope defined in
Section 22, returning the correct HTTP status code and JSON body.

No sensitive detail (stack traces, raw model outputs, DB content) ever leaves
the service boundary.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.api.schemas.errors import ErrorCode, ErrorDetail, ErrorEnvelope, ErrorResponse
from app.exceptions import (
    AuthenticationError,
    DependencyFailedError,
    IdempotencyConflict,
    ModelExecutionError,
    ModelNotReadyError,
    OptimizerError,
    RequestIdConflict,
)

logger = logging.getLogger(__name__)


# ── Helper ─────────────────────────────────────────────────────────────────────

def _now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + \
           f"{datetime.now(timezone.utc).microsecond // 1000:03d}Z"


def _extract_request_id(request: Request) -> Optional[str]:
    """Best-effort extraction of requestId from the request."""
    return request.headers.get("X-Request-Id")


def _make_error_response(
    request_id: Optional[str],
    code: ErrorCode,
    message: str,
    component: str,
    retryable: bool,
    details: list[ErrorDetail] | None = None,
) -> ErrorResponse:
    return ErrorResponse(
        schemaVersion="1.0",
        requestId=request_id,
        status="ERROR",
        generatedAt=_now_utc(),
        error=ErrorEnvelope(
            code=code,
            message=message,
            component=component,
            retryable=retryable,
            details=details or [],
        ),
    )


# ── Handlers ───────────────────────────────────────────────────────────────────

async def handle_request_validation_error(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """422 — Pydantic validation failures (schema / reference / invariant)."""
    request_id = _extract_request_id(request)
    logger.warning(
        "INVALID_INPUT requestId=%s errors=%d",
        request_id,
        len(exc.errors()),
    )
    details = [
        ErrorDetail(
            path=".".join(str(loc) for loc in e["loc"]) if e.get("loc") else "",
            issue=e["msg"],
            rejectedValue=str(e.get("input", "")) if e.get("input") is not None else None,
        )
        for e in exc.errors()
    ]
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.INVALID_INPUT,
        message="Request validation failed",
        component="ORCHESTRATOR",
        retryable=False,
        details=details,
    )
    return JSONResponse(status_code=422, content=body.model_dump())


async def handle_authentication_error(
    request: Request, exc: AuthenticationError
) -> JSONResponse:
    """401 — Missing or invalid Bearer token."""
    request_id = _extract_request_id(request)
    logger.warning("AUTHENTICATION_FAILED requestId=%s", request_id)
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.AUTHENTICATION_FAILED,
        message="Missing or invalid service credential",
        component="ORCHESTRATOR",
        retryable=False,
    )
    return JSONResponse(status_code=401, content=body.model_dump())


async def handle_idempotency_conflict(
    request: Request, exc: IdempotencyConflict
) -> JSONResponse:
    """409 REQUEST_IN_PROGRESS — same requestId is currently being processed."""
    logger.info("REQUEST_IN_PROGRESS requestId=%s", exc.request_id)
    body = _make_error_response(
        request_id=exc.request_id,
        code=ErrorCode.REQUEST_IN_PROGRESS,
        message="The same requestId is currently being processed",
        component="ORCHESTRATOR",
        retryable=True,
    )
    return JSONResponse(
        status_code=409,
        content=body.model_dump(),
        headers={"Retry-After": "5"},
    )


async def handle_request_id_conflict(
    request: Request, exc: RequestIdConflict
) -> JSONResponse:
    """409 REQUEST_ID_CONFLICT — same requestId with a different digest."""
    logger.warning("REQUEST_ID_CONFLICT requestId=%s", exc.request_id)
    body = _make_error_response(
        request_id=exc.request_id,
        code=ErrorCode.REQUEST_ID_CONFLICT,
        message="This requestId was already used with a different request payload",
        component="ORCHESTRATOR",
        retryable=False,
    )
    return JSONResponse(status_code=409, content=body.model_dump())


async def handle_model_not_ready(
    request: Request, exc: ModelNotReadyError
) -> JSONResponse:
    """503 MODEL_NOT_READY — a required model is not loaded."""
    request_id = _extract_request_id(request)
    logger.warning("MODEL_NOT_READY model=%s requestId=%s", exc.model_name, request_id)
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.MODEL_NOT_READY,
        message=f"Required model '{exc.model_name}' is not ready",
        component=exc.model_name,
        retryable=True,
    )
    return JSONResponse(
        status_code=503,
        content=body.model_dump(),
        headers={"Retry-After": "30"},
    )


async def handle_model_execution_error(
    request: Request, exc: ModelExecutionError
) -> JSONResponse:
    """502 MODEL_EXECUTION_FAILED — model predict() raised an error."""
    request_id = _extract_request_id(request)
    logger.error(
        "MODEL_EXECUTION_FAILED model=%s requestId=%s", exc.model_name, request_id
    )
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.MODEL_EXECUTION_FAILED,
        message=f"Model '{exc.model_name}' encountered a runtime error",
        component=exc.model_name,
        retryable=False,
    )
    return JSONResponse(status_code=502, content=body.model_dump())


async def handle_optimizer_error(
    request: Request, exc: OptimizerError
) -> JSONResponse:
    """502 OPTIMIZER_FAILED — CP-SAT technical failure (not infeasibility)."""
    request_id = _extract_request_id(request)
    logger.error("OPTIMIZER_FAILED requestId=%s detail=%s", request_id, exc.detail)
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.OPTIMIZER_FAILED,
        message="CP-SAT optimizer encountered a technical failure",
        component="CP_SAT",
        retryable=False,
    )
    return JSONResponse(status_code=502, content=body.model_dump())


async def handle_timeout_error(
    request: Request, exc: asyncio.TimeoutError
) -> JSONResponse:
    """504 TIMEOUT — orchestration exceeded 120 s."""
    request_id = _extract_request_id(request)
    logger.error("TIMEOUT requestId=%s", request_id)
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.TIMEOUT,
        message="Orchestration exceeded the maximum allowed duration (120 s)",
        component="ORCHESTRATOR",
        retryable=True,
    )
    return JSONResponse(status_code=504, content=body.model_dump())


async def handle_dependency_failed(
    request: Request, exc: DependencyFailedError
) -> JSONResponse:
    """503 DEPENDENCY_FAILED — required internal dependency unavailable."""
    request_id = _extract_request_id(request)
    logger.error("DEPENDENCY_FAILED component=%s requestId=%s", exc.component, request_id)
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.DEPENDENCY_FAILED,
        message=f"Required dependency '{exc.component}' is unavailable",
        component=exc.component,
        retryable=True,
    )
    return JSONResponse(
        status_code=503,
        content=body.model_dump(),
        headers={"Retry-After": "30"},
    )


async def handle_unhandled_exception(
    request: Request, exc: Exception
) -> JSONResponse:
    """500 INTERNAL_ERROR — catch-all; no sensitive detail exposed."""
    request_id = _extract_request_id(request)
    logger.exception("INTERNAL_ERROR requestId=%s type=%s", request_id, type(exc).__name__)
    body = _make_error_response(
        request_id=request_id,
        code=ErrorCode.INTERNAL_ERROR,
        message="An unexpected error occurred. Please retry or contact support.",
        component="ORCHESTRATOR",
        retryable=True,
    )
    return JSONResponse(status_code=500, content=body.model_dump())


def register_handlers(app) -> None:
    """Register all exception handlers on the FastAPI app."""
    app.add_exception_handler(RequestValidationError, handle_request_validation_error)
    app.add_exception_handler(ValidationError, handle_request_validation_error)
    app.add_exception_handler(AuthenticationError, handle_authentication_error)
    app.add_exception_handler(IdempotencyConflict, handle_idempotency_conflict)
    app.add_exception_handler(RequestIdConflict, handle_request_id_conflict)
    app.add_exception_handler(ModelNotReadyError, handle_model_not_ready)
    app.add_exception_handler(ModelExecutionError, handle_model_execution_error)
    app.add_exception_handler(OptimizerError, handle_optimizer_error)
    app.add_exception_handler(asyncio.TimeoutError, handle_timeout_error)
    app.add_exception_handler(DependencyFailedError, handle_dependency_failed)
    app.add_exception_handler(Exception, handle_unhandled_exception)
