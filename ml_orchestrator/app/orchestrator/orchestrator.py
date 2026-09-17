"""
app/orchestrator/orchestrator.py — Public orchestration facade & idempotency cache.

This is the single public entry point for all orchestration runs.

Idempotency rules (Section 26):
  1. SHA-256 digest of raw request body bytes computed here.
  2. Same requestId + same digest + completed → return byte-equivalent cached response.
  3. Same requestId + same digest + in-progress → raise IdempotencyConflict (409).
  4. Same requestId + different digest → raise RequestIdConflict (409).
  5. New requestId → proceed, store IN_PROGRESS, run pipeline, cache result for TTL.
  6. Cache entries expire after IDEMPOTENCY_TTL_SECONDS (default 24 h).
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, Optional

from app.api.schemas.request import PlanningRequest
from app.api.schemas.response import PlanningResponse
from app.config import get_settings
from app.exceptions import IdempotencyConflict, RequestIdConflict
from app.orchestrator.pipeline import OrchestratorPipeline
from app.services.aggregator import Aggregator

logger = logging.getLogger(__name__)


# ── Cache entry ────────────────────────────────────────────────────────────────

_STATUS_IN_PROGRESS = "IN_PROGRESS"
_STATUS_COMPLETE = "COMPLETE"


@dataclass
class _CacheEntry:
    digest: str
    status: str                      # IN_PROGRESS | COMPLETE
    response: Optional[bytes] = None  # JSON bytes of the completed response
    created_at: float = field(default_factory=time.monotonic)
    expires_at: float = 0.0          # absolute monotonic time


# ── Orchestrator ───────────────────────────────────────────────────────────────

class Orchestrator:
    """
    Public orchestration facade.

    Maintains an in-memory idempotency cache and delegates actual work
    to OrchestratorPipeline + Aggregator.

    Thread-safety: uses asyncio.Lock; safe for single-process async use.
    """

    def __init__(
        self,
        pipeline: OrchestratorPipeline,
        aggregator: Aggregator,
    ) -> None:
        self._pipeline = pipeline
        self._aggregator = aggregator
        self._cache: Dict[str, _CacheEntry] = {}
        self._lock = asyncio.Lock()

    def compute_digest(self, body_bytes: bytes) -> str:
        """Compute SHA-256 hex digest of the raw request body."""
        return hashlib.sha256(body_bytes).hexdigest()

    async def run(
        self,
        request: PlanningRequest,
        body_bytes: bytes,
        attempt: int = 1,
    ) -> PlanningResponse:
        """
        Execute the full orchestration pipeline with idempotency enforcement.

        Args:
            request:    Validated PlanningRequest
            body_bytes: Raw HTTP request body bytes (for digest)
            attempt:    Attempt number (>= 1)

        Returns:
            PlanningResponse — either fresh or cached
        """
        settings = get_settings()
        request_id = request.requestId
        digest = self.compute_digest(body_bytes)

        # ── Idempotency check (under lock) ────────────────────────────────────
        async with self._lock:
            self._evict_expired()
            entry = self._cache.get(request_id)

            if entry is not None:
                if entry.digest != digest:
                    raise RequestIdConflict(request_id)
                if entry.status == _STATUS_IN_PROGRESS:
                    raise IdempotencyConflict(request_id)
                if entry.status == _STATUS_COMPLETE and entry.response is not None:
                    logger.info(
                        "Returning cached response for requestId=%s digest=%s",
                        request_id,
                        digest[:16],
                    )
                    import json
                    return PlanningResponse.model_validate_json(entry.response)

            # New or cache-miss entry — mark as in-progress
            ttl = settings.idempotency_ttl_seconds
            self._cache[request_id] = _CacheEntry(
                digest=digest,
                status=_STATUS_IN_PROGRESS,
                expires_at=time.monotonic() + ttl,
            )

        # ── Run pipeline (outside lock) ────────────────────────────────────────
        logger.info(
            "Starting orchestration requestId=%s digest=%s attempt=%d",
            request_id,
            digest[:16],
            attempt,
        )
        try:
            pipeline_result = await asyncio.get_event_loop().run_in_executor(
                None, self._pipeline.run, request
            )

            response = self._aggregator.build_response(
                request=request,
                pipeline_result=pipeline_result,
                attempt=attempt,
                digest=digest,
            )

            logger.info(
                "Orchestration complete requestId=%s status=%s blocks=%d attempt=%d",
                request_id,
                response.status,
                len(response.recommendedBlocks),
                attempt,
            )

        except Exception:
            # Remove in-progress entry so future retries can proceed
            async with self._lock:
                self._cache.pop(request_id, None)
            raise

        # ── Cache completed response ───────────────────────────────────────────
        response_bytes = response.model_dump_json().encode("utf-8")
        async with self._lock:
            self._cache[request_id] = _CacheEntry(
                digest=digest,
                status=_STATUS_COMPLETE,
                response=response_bytes,
                expires_at=time.monotonic() + settings.idempotency_ttl_seconds,
            )

        return response

    def _evict_expired(self) -> None:
        """Remove expired cache entries. Must be called under self._lock."""
        now = time.monotonic()
        expired = [k for k, v in self._cache.items() if v.expires_at < now]
        for k in expired:
            del self._cache[k]
        if expired:
            logger.debug("Evicted %d expired idempotency cache entries", len(expired))
