from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Annotated, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)
from pydantic.alias_generators import to_camel


NonEmptyString = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Probability = Annotated[float, Field(ge=0, le=1)]
Percentage = Annotated[float, Field(ge=0, le=100)]
PositiveMinutes = Annotated[int, Field(gt=0)]
NonNegativeMinutes = Annotated[int, Field(ge=0)]
PositiveInteger = Annotated[int, Field(gt=0)]


def _require_increasing_interval(
    start: datetime,
    end: datetime,
    start_name: str,
    end_name: str,
) -> None:
    if end <= start:
        raise ValueError(f"{end_name} must be strictly after {start_name}")


def _require_unique(values: list[str], field_name: str) -> None:
    if len(values) != len(set(values)):
        raise ValueError(f"{field_name} must not contain duplicate values")


class ContractModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        extra="forbid",
        serialize_by_alias=True,
        validate_by_alias=True,
        validate_by_name=True,
    )


class PlanningStrategy(str, Enum):
    BALANCED = "BALANCED"
    CRITICAL_FIRST = "CRITICAL_FIRST"
    MAX_MAINTENANCE_CLEARANCE = "MAX_MAINTENANCE_CLEARANCE"
    MAX_TRAIN_AVAILABILITY = "MAX_TRAIN_AVAILABILITY"


class SolverStatus(str, Enum):
    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE = "INFEASIBLE"
    MODEL_INVALID = "MODEL_INVALID"
    UNKNOWN = "UNKNOWN"


class OptimizationMode(str, Enum):
    NORMAL = "NORMAL"
    REPLAN = "REPLAN"


class PlanningHorizon(ContractModel):
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(self.start, self.end, "start", "end")
        return self


class PlanningTask(ContractModel):
    task_id: NonEmptyString
    section_id: NonEmptyString
    # Canonical department labels are not frozen, so this remains a string.
    department: NonEmptyString
    work_type: NonEmptyString
    priority_score: Percentage
    failure_risk: Probability
    requested_duration_min: PositiveMinutes
    predicted_duration_min: PositiveMinutes
    overrun_probability: Probability
    earliest_start: AwareDatetime
    latest_finish: AwareDatetime
    requested_crew_size: PositiveInteger | None = None
    machine_required: NonEmptyString | None = None
    traffic_block_required: bool = True
    power_block_required: bool = False
    tower_wagon_required: bool = False
    disconnection_required: bool = False

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(
            self.earliest_start,
            self.latest_finish,
            "earliestStart",
            "latestFinish",
        )
        return self


class CandidateWindow(ContractModel):
    section_id: NonEmptyString
    start_time: AwareDatetime
    end_time: AwareDatetime
    estimated_trains_affected: Annotated[int, Field(ge=0)]
    traffic_load_score: float

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(
            self.start_time,
            self.end_time,
            "startTime",
            "endTime",
        )
        return self


class AvailableResource(ContractModel):
    """A hard-eligible resource with explicit capacity and availability."""

    resource_id: NonEmptyString
    resource_type: NonEmptyString
    availability_probability: Probability
    department: NonEmptyString | None = None
    capacity: PositiveInteger = 1
    eligible_task_ids: list[NonEmptyString] = Field(default_factory=list)
    availability_windows: list["ResourceAvailabilityWindow"] = Field(
        default_factory=list
    )

    @model_validator(mode="after")
    def validate_contract(self) -> Self:
        _require_unique(self.eligible_task_ids, "eligibleTaskIds")
        return self


class ResourceAvailabilityWindow(ContractModel):
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(self.start, self.end, "start", "end")
        return self


class TrainMovement(ContractModel):
    train_id: NonEmptyString
    section_id: NonEmptyString
    entry_time: AwareDatetime
    exit_time: AwareDatetime

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(
            self.entry_time,
            self.exit_time,
            "entryTime",
            "exitTime",
        )
        return self


class FreightForecast(ContractModel):
    train_id: NonEmptyString
    section_id: NonEmptyString
    entry_time: AwareDatetime
    exit_time: AwareDatetime

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(
            self.entry_time,
            self.exit_time,
            "entryTime",
            "exitTime",
        )
        return self


class FixedBlock(ContractModel):
    block_id: NonEmptyString
    section_id: NonEmptyString
    start_time: AwareDatetime
    end_time: AwareDatetime
    task_ids: list[NonEmptyString] = Field(default_factory=list)
    resource_ids: list[NonEmptyString] = Field(default_factory=list)
    block_types: list[NonEmptyString] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_contract(self) -> Self:
        _require_increasing_interval(
            self.start_time,
            self.end_time,
            "startTime",
            "endTime",
        )
        _require_unique(self.task_ids, "taskIds")
        _require_unique(self.resource_ids, "resourceIds")
        return self


class UnavailableResource(ContractModel):
    resource_id: NonEmptyString
    unavailable_from: AwareDatetime
    unavailable_to: AwareDatetime

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(
            self.unavailable_from,
            self.unavailable_to,
            "unavailableFrom",
            "unavailableTo",
        )
        return self


class UnavailableSectionInterval(ContractModel):
    section_id: NonEmptyString
    unavailable_from: AwareDatetime
    unavailable_to: AwareDatetime

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        _require_increasing_interval(
            self.unavailable_from,
            self.unavailable_to,
            "unavailableFrom",
            "unavailableTo",
        )
        return self


class PlanningDisruptions(ContractModel):
    unavailable_resources: list[UnavailableResource] = Field(default_factory=list)
    unavailable_section_intervals: list[UnavailableSectionInterval] = Field(
        default_factory=list
    )

    @model_validator(mode="after")
    def validate_contract(self) -> Self:
        _require_unique(
            [item.resource_id for item in self.unavailable_resources],
            "unavailable resourceIds",
        )
        _require_unique(
            [
                (
                    item.section_id,
                    item.unavailable_from,
                    item.unavailable_to,
                )
                for item in self.unavailable_section_intervals
            ],
            "unavailable section intervals",
        )
        return self


class PlanningRequest(ContractModel):
    run_id: NonEmptyString
    planning_horizon: PlanningHorizon
    strategy: PlanningStrategy
    max_solver_time_seconds: Annotated[float, Field(gt=0, le=3600)] = 40.0
    mode: OptimizationMode = OptimizationMode.NORMAL
    effective_at: AwareDatetime | None = None
    disruptions: PlanningDisruptions = Field(default_factory=PlanningDisruptions)
    tasks: list[PlanningTask]
    candidate_windows: list[CandidateWindow] = Field(default_factory=list)
    use_candidate_windows: bool = False
    available_resources: list[AvailableResource] = Field(default_factory=list)
    train_movements: list[TrainMovement] = Field(default_factory=list)
    freight_forecasts: list[FreightForecast] = Field(default_factory=list)
    fixed_blocks: list[FixedBlock] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_contract(self) -> Self:
        _require_unique([task.task_id for task in self.tasks], "taskIds")
        _require_unique(
            [block.block_id for block in self.fixed_blocks],
            "fixed blockIds",
        )

        horizon = self.planning_horizon
        if self.mode is OptimizationMode.REPLAN:
            if self.effective_at is None:
                raise ValueError("effectiveAt is required in REPLAN mode")
            if not horizon.start <= self.effective_at < horizon.end:
                raise ValueError("effectiveAt must be inside the planning horizon")
        for task in self.tasks:
            if (
                task.latest_finish <= horizon.start
                or task.earliest_start >= horizon.end
            ):
                raise ValueError(
                    f"task {task.task_id!r} does not overlap the planning horizon"
                )
        return self


class ScheduledBlock(ContractModel):
    block_id: NonEmptyString
    section_id: NonEmptyString
    start_time: AwareDatetime
    end_time: AwareDatetime
    task_ids: list[NonEmptyString] = Field(min_length=1)
    block_types: list[NonEmptyString]
    resource_ids: list[NonEmptyString]
    reserved_duration_min: PositiveMinutes
    utilization_pct: Percentage | None = None
    affected_train_minutes: NonNegativeMinutes | None = None

    @model_validator(mode="after")
    def validate_contract(self) -> Self:
        _require_increasing_interval(
            self.start_time,
            self.end_time,
            "startTime",
            "endTime",
        )
        _require_unique(self.task_ids, "taskIds")
        _require_unique(self.resource_ids, "resourceIds")
        return self


class UnscheduledTask(ContractModel):
    task_id: NonEmptyString
    # The complete reason taxonomy is intentionally deferred until CP-10.
    reason: NonEmptyString


class PlanningResponse(ContractModel):
    solver_status: SolverStatus
    solver_time_ms: Annotated[int, Field(ge=0)]
    blocks: list[ScheduledBlock] = Field(default_factory=list)
    unscheduled_tasks: list[UnscheduledTask] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    solver_version: NonEmptyString
    objective_value: float | None = None
    best_bound: float | None = None
    relative_gap: Annotated[float, Field(ge=0)] | None = None
