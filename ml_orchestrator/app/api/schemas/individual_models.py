"""
app/api/schemas/individual_models.py

Exact Pydantic v2 schemas for sections 7.1–7.7 of the contract.

These are the per-model API contracts:
  7.1  Priority Engine          POST /api/v1/priority
  7.2  Asset Failure Risk       POST /api/v1/failure-risk
  7.3  Corridor Window Engine   POST /api/v1/corridor-windows
  7.4  Resource Matching        POST /api/v1/resource-match
  7.5  Block Duration           POST /api/v1/block-duration
  7.6  Block Overrun            POST /api/v1/block-overrun
  7.7  CP-SAT Planner           POST /api/v1/plan
"""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


# ── Shared base ────────────────────────────────────────────────────────────────

class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ═══════════════════════════════════════════════════════════════════════════════
# 7.1  Priority Engine
# ═══════════════════════════════════════════════════════════════════════════════

class PriorityRequest(_Strict):
    """Backend → AI  (Section 7.1)"""
    taskId: str
    assetId: str
    sectionId: str
    department: str
    workType: str
    defectSeverity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    overdueDays: int = Field(..., ge=0)
    daysSinceLastMaintenance: int = Field(..., ge=0)
    trafficLoad: float = Field(..., ge=0, le=100)
    lengthKm: float = Field(..., gt=0)
    lineType: Literal["SINGLE", "DOUBLE", "MULTIPLE"]
    electrified: bool
    towerWagonRequired: bool


class PriorityFeatureContribution(_Strict):
    feature: str
    contribution: float


class PriorityResponse(_Strict):
    """AI → Backend  (Section 7.1)"""
    taskId: str
    priorityScore: float = Field(..., ge=0, le=100)
    priorityClass: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    reasons: List[PriorityFeatureContribution] = Field(default_factory=list)
    modelVersion: str


# ═══════════════════════════════════════════════════════════════════════════════
# 7.2  Asset Failure Risk (30-day)
# ═══════════════════════════════════════════════════════════════════════════════

class FailureRiskRequest(_Strict):
    """Backend → AI  (Section 7.2)"""
    taskId: str
    assetId: str
    department: str
    sectionId: str
    defectSeverity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    assetAge: int = Field(..., ge=0, description="Asset age in months")
    daysSinceLastMaintenance: int = Field(..., ge=0)
    failureCount30d: int = Field(..., ge=0)
    failureCount180d: int = Field(..., ge=0)
    repeatedDefectCount: int = Field(..., ge=0)
    inspectionScore: float = Field(..., ge=0, le=100)
    codalLifeRemaining: int = Field(..., ge=0, description="Remaining codal life in months")
    trafficLoad: float = Field(..., ge=0, le=100)
    sectionCriticality: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


class FailureRiskResponse(_Strict):
    """AI → Backend  (Section 7.2)"""
    taskId: str
    failureProbability30d: float = Field(..., ge=0.0, le=1.0)
    riskClass: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    modelVersion: str


# ═══════════════════════════════════════════════════════════════════════════════
# 7.3  Corridor Candidate Window Engine
# ═══════════════════════════════════════════════════════════════════════════════

class TrainMovement73(_Strict):
    trainId: str
    entryTime: str
    exitTime: str


class CorridorWindowRequest(_Strict):
    """Backend → AI/Engine  (Section 7.3)"""
    sectionId: str
    blockDurationMin: int = Field(..., gt=0)
    planningStart: str = Field(..., description="RFC 3339 UTC")
    planningEnd: str = Field(..., description="RFC 3339 UTC")
    passengerMovements: List[TrainMovement73] = Field(default_factory=list)
    freightMovements: List[TrainMovement73] = Field(default_factory=list)


class CandidateWindow(_Strict):
    startTime: str
    endTime: str
    estimatedTrainsAffected: int = Field(..., ge=0)
    trafficLoadScore: float = Field(..., ge=0)


class CorridorWindowResponse(_Strict):
    """AI/Engine → Backend  (Section 7.3)"""
    sectionId: str
    corridorAvailabilityScore: float = Field(..., ge=0, le=100)
    candidateWindows: List[CandidateWindow] = Field(default_factory=list)


# ═══════════════════════════════════════════════════════════════════════════════
# 7.4  Resource Matching
# ═══════════════════════════════════════════════════════════════════════════════

class ResourceMatchRequest(_Strict):
    """Backend → AI  (Section 7.4)"""
    sectionId: str
    requiredStart: str = Field(..., description="RFC 3339 UTC")
    requiredEnd: str = Field(..., description="RFC 3339 UTC")
    requiredResources: List[str] = Field(..., min_length=1)


class ResourceMatch(_Strict):
    resourceId: str
    resourceType: str
    availabilityProbability: float = Field(..., ge=0.0, le=1.0)


class ResourceMatchResponse(_Strict):
    """AI → Backend  (Section 7.4)"""
    allResourcesAvailable: bool
    matches: List[ResourceMatch] = Field(default_factory=list)
    modelVersion: str


# ═══════════════════════════════════════════════════════════════════════════════
# 7.5  Block Duration Prediction
# ═══════════════════════════════════════════════════════════════════════════════

class BlockDurationRequest(_Strict):
    """Backend → AI  (Section 7.5)"""
    department: str
    sectionId: str
    requestedDurationMin: int = Field(..., gt=0)
    previousConditionPoor: int = Field(..., ge=0, le=1, description="Binary flag: 1 = poor")
    crewSize: int = Field(..., gt=0)
    numberOfTasks: int = Field(..., gt=0)
    timeOfDay: int = Field(..., ge=0, le=1, description="Binary: 0=day, 1=night")
    historicalProductivity: float = Field(..., ge=0.0, le=1.0)
    lengthKm: float = Field(..., gt=0)
    lineType: Literal["SINGLE", "DOUBLE", "MULTIPLE"]
    electrified: bool


class BlockDurationDriver(_Strict):
    feature: str
    contribution: float


class BlockDurationResponse(_Strict):
    """AI → Backend  (Section 7.5)"""
    predictedDurationMin: int = Field(..., gt=0)
    drivers: List[BlockDurationDriver] = Field(default_factory=list)
    modelVersion: str


# ═══════════════════════════════════════════════════════════════════════════════
# 7.6  Block Overrun Prediction
# ═══════════════════════════════════════════════════════════════════════════════

class BlockOverrunRequest(_Strict):
    """Backend → AI  (Section 7.6) — same feature set as 7.5"""
    department: str
    sectionId: str
    requestedDurationMin: int = Field(..., gt=0)
    previousConditionPoor: int = Field(..., ge=0, le=1)
    crewSize: int = Field(..., gt=0)
    numberOfTasks: int = Field(..., gt=0)
    timeOfDay: int = Field(..., ge=0, le=1)
    historicalProductivity: float = Field(..., ge=0.0, le=1.0)
    lengthKm: float = Field(..., gt=0)
    lineType: Literal["SINGLE", "DOUBLE", "MULTIPLE"]
    electrified: bool


class BlockOverrunResponse(_Strict):
    """AI → Backend  (Section 7.6)"""
    overrunProbability: float = Field(..., ge=0.0, le=1.0)
    riskClass: Literal["LOW", "MEDIUM", "HIGH"]
    modelVersion: str


# ═══════════════════════════════════════════════════════════════════════════════
# 7.7  CP-SAT Integrated Planner
# ═══════════════════════════════════════════════════════════════════════════════

class PlanningHorizon77(_Strict):
    start: str = Field(..., description="RFC 3339 UTC")
    end: str = Field(..., description="RFC 3339 UTC")


class PlanTask77(_Strict):
    taskId: str
    sectionId: str
    department: str
    workType: str
    priorityScore: float = Field(..., ge=0, le=100)
    failureRisk: float = Field(..., ge=0.0, le=1.0)
    requestedDurationMin: int = Field(..., gt=0)
    predictedDurationMin: int = Field(..., gt=0)
    overrunProbability: float = Field(..., ge=0.0, le=1.0)
    earliestStart: str
    latestFinish: str
    powerBlockRequired: bool = False
    towerWagonRequired: bool = False
    trafficBlockRequired: bool = False
    disconnectionRequired: bool = False


class CandidateWindow77(_Strict):
    sectionId: str
    startTime: str
    endTime: str
    estimatedTrainsAffected: int = Field(default=0, ge=0)
    trafficLoadScore: float = Field(default=0, ge=0)


class AvailableResource77(_Strict):
    resourceId: str
    resourceType: str
    sectionId: Optional[str] = None
    availableFrom: str
    availableTo: str
    availabilityProbability: float = Field(default=1.0, ge=0.0, le=1.0)


class TrainMovement77(_Strict):
    trainId: str
    sectionId: str
    entryTime: str
    exitTime: str
    priorityCategory: Optional[str] = None


class FreightForecast77(_Strict):
    trainId: str
    sectionId: str
    entryTime: str
    exitTime: str
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class FixedBlock77(_Strict):
    blockId: str
    sectionId: str
    startTime: str
    endTime: str


class PlanRequest(_Strict):
    """Backend → CP-SAT  (Section 7.7)"""
    runId: str
    planningHorizon: PlanningHorizon77
    strategy: Literal["BALANCED", "MINIMIZE_DISRUPTION", "MAXIMIZE_COVERAGE"] = "BALANCED"
    tasks: List[PlanTask77] = Field(..., min_length=1)
    candidateWindows: List[CandidateWindow77] = Field(default_factory=list)
    availableResources: List[AvailableResource77] = Field(default_factory=list)
    trainMovements: List[TrainMovement77] = Field(default_factory=list)
    freightForecasts: List[FreightForecast77] = Field(default_factory=list)
    fixedBlocks: List[FixedBlock77] = Field(default_factory=list)


class ScheduledBlock77(_Strict):
    blockId: str
    sectionId: str
    startTime: str
    endTime: str
    taskIds: List[str]
    blockTypes: List[str] = Field(default_factory=list)
    resourceIds: List[str] = Field(default_factory=list)
    reservedDurationMin: int = Field(..., gt=0)
    utilizationPct: float = Field(..., ge=0, le=100)
    affectedTrainMinutes: float = Field(..., ge=0)


class UnscheduledTask77(_Strict):
    taskId: str
    reason: Literal[
        "NO_FEASIBLE_WINDOW",
        "RESOURCE_UNAVAILABLE",
        "TRAFFIC_CONFLICT",
        "DEPENDENCY_CONFLICT",
        "CONSTRAINT_CONFLICT",
    ]


class PlanResponse(_Strict):
    """CP-SAT → Backend  (Section 7.7)"""
    solverStatus: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    solverTimeMs: int = Field(..., ge=0)
    blocks: List[ScheduledBlock77] = Field(default_factory=list)
    unscheduledTasks: List[UnscheduledTask77] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    solverVersion: str
