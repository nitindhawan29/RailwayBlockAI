"""
app/api/routes/health.py — GET /health implementation.

Returns the exact health response shape from Section 17 of the contract:
  {
    schemaVersion: "1.0",
    service: "railway-ml-orchestrator",
    status: "READY" | "DEGRADED" | "NOT_READY",
    checkedAt: "<RFC 3339 UTC>",
    components: [
      { name: "ORCHESTRATOR", status: "READY", version: "..." },
      { name: "MODEL_1",      status: "READY", version: "..." },
      ... (MODEL_2 through MODEL_6),
      { name: "CP_SAT",       status: "READY", version: "ortools-9.x" }
    ]
  }

No authentication required.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from app.api.schemas.common import ComponentName, ComponentStatus

router = APIRouter(tags=["health"])


# ── Response models ────────────────────────────────────────────────────────────

class ComponentHealthItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: ComponentName
    status: ComponentStatus
    version: Optional[str] = None


class HealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schemaVersion: str = "1.0"
    service: str = "railway-ml-orchestrator"
    status: ComponentStatus
    checkedAt: str
    components: List[ComponentHealthItem]


# ── Route ──────────────────────────────────────────────────────────────────────

@router.get(
    "/health",
    response_model=HealthResponse,
    summary="8-component health status",
    description=(
        "Returns READY/DEGRADED/NOT_READY status for all 8 components: "
        "ORCHESTRATOR, MODEL_1 through MODEL_6, and CP_SAT."
    ),
)
async def get_health(request: Request) -> JSONResponse:
    app_state = request.app.state

    components: List[ComponentHealthItem] = []

    # ORCHESTRATOR is always READY if the service is running
    components.append(ComponentHealthItem(
        name=ComponentName.ORCHESTRATOR,
        status=ComponentStatus.READY,
        version=app_state.settings.orchestrator_version,
    ))

    # Models 1–6
    model_wrappers = [
        (ComponentName.MODEL_1, app_state.model1),
        (ComponentName.MODEL_2, app_state.model2),
        (ComponentName.MODEL_3, app_state.model3),
        (ComponentName.MODEL_4, app_state.model4),
        (ComponentName.MODEL_5, app_state.model5),
        (ComponentName.MODEL_6, app_state.model6),
    ]
    for name, wrapper in model_wrappers:
        try:
            h = wrapper.health()
            components.append(ComponentHealthItem(
                name=name,
                status=h.status,
                version=h.version,
            ))
        except Exception:
            components.append(ComponentHealthItem(
                name=name,
                status=ComponentStatus.NOT_READY,
                version=None,
            ))

    # CP-SAT
    try:
        cp_health = app_state.cp_sat.health()
        components.append(ComponentHealthItem(
            name=ComponentName.CP_SAT,
            status=cp_health.status,
            version=cp_health.version,
        ))
    except Exception:
        components.append(ComponentHealthItem(
            name=ComponentName.CP_SAT,
            status=ComponentStatus.NOT_READY,
            version=None,
        ))

    # Overall status: READY only if all components are READY
    all_ready = all(c.status == ComponentStatus.READY for c in components)
    any_ready = any(c.status == ComponentStatus.READY for c in components)
    overall = (
        ComponentStatus.READY if all_ready
        else ComponentStatus.DEGRADED if any_ready
        else ComponentStatus.NOT_READY
    )

    now_utc = datetime.now(timezone.utc)
    ms = now_utc.microsecond // 1000
    checked_at = now_utc.strftime(f"%Y-%m-%dT%H:%M:%S.{ms:03d}Z")

    body = HealthResponse(
        schemaVersion="1.0",
        service="railway-ml-orchestrator",
        status=overall,
        checkedAt=checked_at,
        components=components,
    )

    return JSONResponse(
        content=body.model_dump(),
        status_code=200,
    )
