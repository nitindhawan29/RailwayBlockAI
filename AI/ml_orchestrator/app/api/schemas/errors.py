"""
app/api/schemas/errors.py — Frozen error envelope & detail models (Section 22).

ErrorResponse is returned as HTTP body for all non-200 responses.
requestId may be null only when a valid UUID v4 could not be parsed.
"""

from __future__ import annotations

from enum import Enum
from typing import List, Optional

from pydantic import ConfigDict, Field

from .common import validate_rfc3339


class ErrorCode(str, Enum):
    INVALID_INPUT = "INVALID_INPUT"
    AUTHENTICATION_FAILED = "AUTHENTICATION_FAILED"
    MODEL_NOT_READY = "MODEL_NOT_READY"
    MODEL_EXECUTION_FAILED = "MODEL_EXECUTION_FAILED"
    OPTIMIZER_FAILED = "OPTIMIZER_FAILED"
    TIMEOUT = "TIMEOUT"
    DEPENDENCY_FAILED = "DEPENDENCY_FAILED"
    REQUEST_IN_PROGRESS = "REQUEST_IN_PROGRESS"
    REQUEST_ID_CONFLICT = "REQUEST_ID_CONFLICT"
    INTERNAL_ERROR = "INTERNAL_ERROR"


class ErrorDetail:
    model_config = ConfigDict(extra="forbid", frozen=True)


from pydantic import BaseModel


class ErrorDetail(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    path: str = Field(..., description="JSON path of the failing field")
    issue: str = Field(..., description="Human-readable description of the constraint violated")
    rejectedValue: Optional[str] = Field(None, description="String representation of the bad value")


class ErrorEnvelope(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    code: ErrorCode
    message: str = Field(..., max_length=500)
    component: str = Field(..., description="Component that raised the error (e.g. ORCHESTRATOR)")
    retryable: bool
    details: List[ErrorDetail] = Field(default_factory=list)


class ErrorResponse(BaseModel):
    """
    Top-level error response body matching Section 22 exactly.
    Returned alongside the appropriate HTTP status code.
    """
    model_config = ConfigDict(extra="forbid", frozen=True)

    schemaVersion: str = Field(default="1.0")
    requestId: Optional[str] = Field(None, description="Null only when UUID could not be parsed")
    status: str = Field(default="ERROR")
    generatedAt: str = Field(..., description="RFC 3339 UTC")
    error: ErrorEnvelope
