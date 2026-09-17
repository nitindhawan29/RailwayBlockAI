"""
app/api/schemas/response.py — Complete frozen V1 output schema (Section 20).

Rules:
  - extra = "forbid" at every level
  - planId is null only when status == NO_FEASIBLE_SOLUTION
  - recommendedBlocks[] is empty only for infeasible
  - All arrays always present (never null)
  - Reference integrity is enforced by the aggregator before construction
"""

from __future__ import annotations

from typing import List, Optional

from pydantic import ConfigDict, Field, field_validator, model_validator

from .common import (
    ComponentName,
    OptimizerStatus,
    PipelineComponentStatus,
    PlanStatus,
    ResourceRole,
    UnscheduledReasonCode,
    WarningCode,
    validate_rfc3339,
)


from pydantic import BaseModel


class _FrozenOut(BaseModel):
    """Base for all frozen output models."""
    model_config = ConfigDict(extra="forbid", frozen=True)


# ── Block-level sub-models ────────────────────────────────────────────────────

class ResourceAssignment(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    resourceId: str = Field(..., min_length=1, max_length=128)
    role: ResourceRole
    units: int = Field(..., gt=0)


class BlockRequirements(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    trafficBlockRequired: bool
    disconnectionRequired: bool
    powerBlockRequired: bool


class AffectedTraffic(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    trainMovementIds: List[str] = Field(default_factory=list)
    freightForecastIds: List[str] = Field(default_factory=list)
    estimatedDelayMinutes: int = Field(..., ge=0)


class RecommendedBlock(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    blockId: str = Field(..., description="UUID v4 — plan-local stable block identifier")
    sectionId: int = Field(..., gt=0)
    startTime: str = Field(..., description="RFC 3339 with offset")
    endTime: str = Field(..., description="RFC 3339 with offset; end > start")
    durationMin: int = Field(..., gt=0, description="Exact elapsed minutes")
    maintenanceTaskIds: List[str] = Field(..., min_length=1, description="Non-empty, unique, input refs")
    resourceAssignments: List[ResourceAssignment] = Field(default_factory=list)
    requirements: BlockRequirements
    affectedTraffic: AffectedTraffic

    @field_validator("startTime", "endTime", mode="before")
    @classmethod
    def _rfc3339(cls, v: str, info) -> str:
        return validate_rfc3339(v, info.field_name)

    @model_validator(mode="after")
    def _end_after_start(self) -> "RecommendedBlock":
        if self.startTime >= self.endTime:
            raise ValueError(f"Block {self.blockId}: endTime must be after startTime")
        return self


# ── Unscheduled tasks ─────────────────────────────────────────────────────────

class UnscheduledTask(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    maintenanceTaskId: str = Field(..., min_length=1, max_length=128)
    reasonCode: UnscheduledReasonCode
    message: str = Field(..., max_length=500, description="Non-sensitive human-readable reason")


# ── Summary & KPIs ────────────────────────────────────────────────────────────

class PlanningWindowOut(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    start: str
    end: str


class PlanSummary(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    planningWindow: PlanningWindowOut
    totalMaintenanceTasks: int = Field(..., ge=0)
    scheduledMaintenanceTasks: int = Field(..., ge=0)
    unscheduledMaintenanceTasks: int = Field(..., ge=0)
    recommendedBlockCount: int = Field(..., ge=0)
    totalBlockMinutes: int = Field(..., ge=0)

    @model_validator(mode="after")
    def _counts_sum(self) -> "PlanSummary":
        if self.scheduledMaintenanceTasks + self.unscheduledMaintenanceTasks != self.totalMaintenanceTasks:
            raise ValueError(
                "scheduledMaintenanceTasks + unscheduledMaintenanceTasks must equal totalMaintenanceTasks"
            )
        return self


class KPIs(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    taskCoveragePct: float = Field(..., ge=0.0, le=100.0)
    totalBlockMinutes: int = Field(..., ge=0)
    resourceAssignments: int = Field(..., ge=0)
    affectedTrainCount: int = Field(..., ge=0)
    affectedFreightCount: int = Field(..., ge=0)
    estimatedDelayMinutes: int = Field(..., ge=0)


# ── Optimizer diagnostics ─────────────────────────────────────────────────────

class OptimizerResult(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    solver: str = Field(default="CP-SAT", description="Always 'CP-SAT'")
    status: OptimizerStatus
    solveDurationMs: int = Field(..., ge=0)
    objectiveValue: Optional[float] = None
    bestBound: Optional[float] = None
    gapPercent: Optional[float] = Field(None, ge=0.0, le=100.0)

    @field_validator("solver")
    @classmethod
    def _must_be_cpsat(cls, v: str) -> str:
        if v != "CP-SAT":
            raise ValueError("solver must be 'CP-SAT'")
        return v


# ── Per-component run result ──────────────────────────────────────────────────

class ComponentResult(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: ComponentName
    status: PipelineComponentStatus
    durationMs: int = Field(..., ge=0)
    version: Optional[str] = None


# ── Warnings ──────────────────────────────────────────────────────────────────

class PlanWarning(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    code: WarningCode
    message: str = Field(..., max_length=500)
    component: Optional[ComponentName] = None
    entityRefs: List[str] = Field(default_factory=list)


# ── Response metadata ─────────────────────────────────────────────────────────

class ResponseMetadata(_FrozenOut):
    model_config = ConfigDict(extra="forbid", frozen=True)

    orchestratorVersion: str = Field(..., min_length=1)
    inputDigestSha256: str = Field(
        ...,
        min_length=64,
        max_length=64,
        description="64 lowercase hex characters",
    )
    attempt: int = Field(..., ge=1)

    @field_validator("inputDigestSha256")
    @classmethod
    def _hex64(cls, v: str) -> str:
        import re
        if not re.fullmatch(r"[0-9a-f]{64}", v):
            raise ValueError("inputDigestSha256 must be exactly 64 lowercase hex chars")
        return v


# ── Top-level response ────────────────────────────────────────────────────────

class PlanningResponse(_FrozenOut):
    """
    Complete frozen V1 output schema (Section 20).
    Returned as HTTP 200 for both SUCCESS and NO_FEASIBLE_SOLUTION.
    """
    model_config = ConfigDict(extra="forbid", frozen=True)

    schemaVersion: str = Field(default="1.0")
    requestId: str = Field(..., description="Echoed from request")
    status: PlanStatus
    generatedAt: str = Field(..., description="RFC 3339 UTC")
    planId: Optional[str] = Field(None, description="UUID v4; null only when infeasible")

    summary: PlanSummary
    recommendedBlocks: List[RecommendedBlock] = Field(default_factory=list)
    unscheduledTasks: List[UnscheduledTask] = Field(default_factory=list)
    kpis: KPIs
    optimizer: OptimizerResult
    components: List[ComponentResult] = Field(..., min_length=7, max_length=7)
    warnings: List[PlanWarning] = Field(default_factory=list)
    metadata: ResponseMetadata

    @field_validator("schemaVersion")
    @classmethod
    def _schema_version(cls, v: str) -> str:
        if v != "1.0":
            raise ValueError("schemaVersion must be '1.0'")
        return v

    @field_validator("generatedAt", mode="before")
    @classmethod
    def _rfc3339(cls, v: str) -> str:
        return validate_rfc3339(v, "generatedAt")

    @model_validator(mode="after")
    def _feasibility_invariants(self) -> "PlanningResponse":
        if self.status == PlanStatus.NO_FEASIBLE_SOLUTION:
            if self.planId is not None:
                raise ValueError("planId must be null for NO_FEASIBLE_SOLUTION")
            if self.recommendedBlocks:
                raise ValueError("recommendedBlocks must be empty for NO_FEASIBLE_SOLUTION")
        return self
