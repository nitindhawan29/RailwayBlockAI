"""
app/api/schemas/request.py — Complete frozen V1 input schema (Section 18).

Rules enforced here (not delegated to the caller):
  - extra = "forbid" at every nesting level
  - Arrays are always list (never None)
  - RFC 3339 with offset on all timestamp fields
  - maintenanceTasks must have >= 1 entry
  - requestId must be UUID v4 format
  - planningWindow.start < planningWindow.end (lexicographic RFC 3339 comparison)
  - String length limits from contract table
"""

from __future__ import annotations

import re
from typing import Annotated, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .common import (
    DefectSeverity,
    Department,
    Direction,
    ResourceStatus,
    ResourceType,
    validate_rfc3339,
)

# UUID v4 pattern
_UUID_V4_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


def _require_uuid_v4(v: str) -> str:
    if not _UUID_V4_RE.match(v):
        raise ValueError(f"must be a UUID v4, got: {v!r}")
    return v


# ── Shared base config ─────────────────────────────────────────────────────────

class _FrozenModel(BaseModel):
    """Base for all frozen input models."""
    model_config = ConfigDict(extra="forbid", frozen=True)


# ── Sub-models ────────────────────────────────────────────────────────────────

class PlanningWindow(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    start: str = Field(..., description="Inclusive start of planning horizon (RFC 3339 with offset)")
    end: str = Field(..., description="Exclusive end of planning horizon (RFC 3339 with offset)")

    @field_validator("start", "end", mode="before")
    @classmethod
    def _rfc3339(cls, v: str, info) -> str:
        return validate_rfc3339(v, info.field_name)

    @model_validator(mode="after")
    def _start_before_end(self) -> "PlanningWindow":
        if self.start >= self.end:
            raise ValueError("planningWindow.start must be strictly before planningWindow.end")
        return self


class PlanningContext(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    division: str = Field(..., min_length=1, max_length=100)
    zone: str = Field(..., min_length=1, max_length=100)
    timezone: str = Field(..., min_length=1, max_length=100, description="IANA timezone name")
    planningWindow: PlanningWindow


class MaintenanceTask(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    taskId: str = Field(..., min_length=1, max_length=128)
    assetId: str = Field(..., min_length=1, max_length=128)
    sectionId: int = Field(..., gt=0, description="Positive section DB key")
    department: Department
    workType: str = Field(..., min_length=1, max_length=200)
    defectSeverity: DefectSeverity
    dueDate: str = Field(..., description="RFC 3339 deadline")
    earliestStart: str = Field(..., description="RFC 3339 with offset")
    latestFinish: str = Field(..., description="RFC 3339 with offset")
    requestedDurationMin: int = Field(..., gt=0, description="Minutes; must be > 0")
    requestedCrewSize: Optional[int] = Field(None, gt=0, description="People; > 0 when set")
    trafficBlockRequired: bool
    machineRequired: Optional[str] = Field(None, description="Trimmed machine type token")
    disconnectionRequired: bool
    powerBlockRequired: bool
    towerWagonRequired: bool
    remarks: Optional[str] = Field(None, max_length=1000)

    @field_validator("dueDate", "earliestStart", "latestFinish", mode="before")
    @classmethod
    def _rfc3339(cls, v: str, info) -> str:
        return validate_rfc3339(v, info.field_name)

    @model_validator(mode="after")
    def _window_fits_duration(self) -> "MaintenanceTask":
        # earliestStart must be before latestFinish
        if self.earliestStart >= self.latestFinish:
            raise ValueError(
                f"Task {self.taskId}: earliestStart must be before latestFinish"
            )
        return self


class AssetRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    assetId: str = Field(..., min_length=1, max_length=128)
    department: Department
    assetType: str = Field(..., min_length=1, max_length=100, description="Normalized token")
    sectionId: int = Field(..., gt=0)
    kmFrom: Optional[float] = Field(None, ge=0)
    kmTo: Optional[float] = Field(None, ge=0)
    condition: Optional[str] = Field(None, description="GOOD|FAIR|POOR|CRITICAL")
    inspectionScore: Optional[float] = Field(None, ge=0, le=100)
    lastInspectionAt: Optional[str] = Field(None, description="RFC 3339")
    lastMaintenanceAt: Optional[str] = Field(None, description="RFC 3339")

    @field_validator("lastInspectionAt", "lastMaintenanceAt", mode="before")
    @classmethod
    def _rfc3339_optional(cls, v: Optional[str], info) -> Optional[str]:
        if v is None:
            return v
        return validate_rfc3339(v, info.field_name)


class StationRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    code: str = Field(..., min_length=1, max_length=20, description="Uppercase station code")
    name: str = Field(..., min_length=1, max_length=200)
    division: Optional[str] = Field(None, max_length=100)
    zone: Optional[str] = Field(None, max_length=100)


class SectionRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    sectionId: int = Field(..., gt=0)
    externalId: Optional[str] = Field(None, min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=200)
    fromStationCode: str = Field(..., min_length=1, max_length=20)
    toStationCode: str = Field(..., min_length=1, max_length=20)
    distanceKm: float = Field(..., gt=0)


class TrainMovementRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    movementId: str = Field(..., min_length=1, max_length=128)
    trainId: str = Field(..., min_length=1, max_length=128)
    trainClass: str = Field(..., min_length=1, max_length=100)
    priorityCategory: Optional[str] = Field(None, max_length=100)
    sectionId: int = Field(..., gt=0)
    direction: Optional[Direction] = None
    entryTime: str = Field(..., description="RFC 3339 with offset")
    exitTime: str = Field(..., description="RFC 3339 with offset")
    delayMinutes: int = Field(..., ge=0)

    @field_validator("entryTime", "exitTime", mode="before")
    @classmethod
    def _rfc3339(cls, v: str, info) -> str:
        return validate_rfc3339(v, info.field_name)

    @model_validator(mode="after")
    def _exit_after_entry(self) -> "TrainMovementRecord":
        if self.entryTime >= self.exitTime:
            raise ValueError(
                f"Movement {self.movementId}: exitTime must be after entryTime"
            )
        return self


class FreightForecastRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    forecastId: str = Field(..., min_length=1, max_length=128)
    trainId: str = Field(..., min_length=1, max_length=128)
    sectionId: int = Field(..., gt=0)
    direction: Optional[Direction] = None
    entryTime: str = Field(..., description="RFC 3339 with offset")
    exitTime: str = Field(..., description="RFC 3339 with offset")
    confidence: Optional[float] = Field(None, ge=0.0, le=1.0)
    delayMinutes: int = Field(..., ge=0)
    forecastGeneratedAt: str = Field(..., description="RFC 3339")

    @field_validator("entryTime", "exitTime", "forecastGeneratedAt", mode="before")
    @classmethod
    def _rfc3339(cls, v: str, info) -> str:
        return validate_rfc3339(v, info.field_name)

    @model_validator(mode="after")
    def _exit_after_entry(self) -> "FreightForecastRecord":
        if self.entryTime >= self.exitTime:
            raise ValueError(
                f"Forecast {self.forecastId}: exitTime must be after entryTime"
            )
        return self


class ResourceAvailabilityInterval(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    availableFrom: str = Field(..., description="RFC 3339 with offset")
    availableTo: str = Field(..., description="RFC 3339 with offset")

    @field_validator("availableFrom", "availableTo", mode="before")
    @classmethod
    def _rfc3339(cls, v: str, info) -> str:
        return validate_rfc3339(v, info.field_name)

    @model_validator(mode="after")
    def _to_after_from(self) -> "ResourceAvailabilityInterval":
        if self.availableFrom >= self.availableTo:
            raise ValueError("availableTo must be after availableFrom")
        return self


class ResourceRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    resourceId: str = Field(..., min_length=1, max_length=128)
    resourceType: ResourceType
    department: Optional[Department] = Field(None, description="Null means shared resource")
    baseStationCode: Optional[str] = Field(None, max_length=20)
    currentStationCode: Optional[str] = Field(None, max_length=20)
    skills: List[str] = Field(default_factory=list, description="Unique capability tokens")
    capacity: int = Field(..., gt=0)
    status: ResourceStatus
    availability: List[ResourceAvailabilityInterval] = Field(default_factory=list)


class HistoricalBlockRecord(_FrozenModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    blockId: str = Field(..., min_length=1, max_length=128)
    department: Department
    sectionId: int = Field(..., gt=0)
    requestedDurationMin: int = Field(..., ge=0)
    grantedDurationMin: Optional[int] = Field(None, ge=0)
    actualDurationMin: Optional[int] = Field(None, ge=0)
    blockOverrun: bool
    previousConditionPoor: bool
    assetFailedWithin30Days: bool
    trainsAffected: int = Field(..., ge=0)
    blockDate: Optional[str] = Field(None, description="RFC 3339")

    @field_validator("blockDate", mode="before")
    @classmethod
    def _rfc3339_optional(cls, v: Optional[str], info) -> Optional[str]:
        if v is None:
            return v
        return validate_rfc3339(v, info.field_name)


# ── Top-level request ─────────────────────────────────────────────────────────

class PlanningRequest(_FrozenModel):
    """
    Complete frozen V1 input schema (Section 18).
    Backend sends exactly this object; unknown fields are rejected.
    """
    model_config = ConfigDict(extra="forbid", frozen=True)

    schemaVersion: str = Field(..., description="Must be '1.0'")
    requestId: str = Field(..., description="UUID v4 — idempotency/correlation key")
    requestedAt: str = Field(..., description="RFC 3339 UTC — request construction time")

    planningContext: PlanningContext

    # Arrays: always present, never null
    maintenanceTasks: List[MaintenanceTask] = Field(..., min_length=1)
    assets: List[AssetRecord] = Field(default_factory=list)
    stations: List[StationRecord] = Field(default_factory=list)
    sections: List[SectionRecord] = Field(default_factory=list)
    trainMovements: List[TrainMovementRecord] = Field(default_factory=list)
    freightForecasts: List[FreightForecastRecord] = Field(default_factory=list)
    resources: List[ResourceRecord] = Field(default_factory=list)
    historicalBlocks: List[HistoricalBlockRecord] = Field(default_factory=list)

    @field_validator("schemaVersion")
    @classmethod
    def _schema_version(cls, v: str) -> str:
        if v != "1.0":
            raise ValueError("schemaVersion must be '1.0'")
        return v

    @field_validator("requestId")
    @classmethod
    def _uuid_v4(cls, v: str) -> str:
        return _require_uuid_v4(v)

    @field_validator("requestedAt", mode="before")
    @classmethod
    def _rfc3339(cls, v: str) -> str:
        return validate_rfc3339(v, "requestedAt")

    @model_validator(mode="after")
    def _reference_integrity(self) -> "PlanningRequest":
        """
        Every assetId referenced by maintenanceTasks must exist in assets[].
        Every sectionId referenced must exist in sections[].
        """
        asset_ids = {a.assetId for a in self.assets}
        section_ids = {s.sectionId for s in self.sections}

        for task in self.maintenanceTasks:
            if task.assetId not in asset_ids:
                raise ValueError(
                    f"Task {task.taskId}: assetId '{task.assetId}' not found in assets[]"
                )
            if section_ids and task.sectionId not in section_ids:
                raise ValueError(
                    f"Task {task.taskId}: sectionId {task.sectionId} not found in sections[]"
                )
        return self
