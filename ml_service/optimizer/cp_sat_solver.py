from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from math import isfinite
from time import monotonic
from typing import cast

from ortools.sat.python import cp_model

from .grouping import ShadowBlockCandidate
from .objectives import (
    candidate_balanced_score_units,
    candidate_critical_score_units,
    candidate_traffic_penalty_units,
)
from .schemas import (
    AvailableResource,
    FixedBlock,
    FreightForecast,
    PlanningStrategy,
    PlanningTask,
    SolverStatus,
    TrainMovement,
    UnavailableSectionInterval,
)
from .time_utils import SolverTimeGrid


_TOWER_WAGON_RESOURCE_TYPE = "TOWER_WAGON"


@dataclass(frozen=True)
class BasicScheduledCandidate:
    """A selected maintenance candidate expressed on the solver time grid."""

    candidate_id: str
    section_id: str
    task_ids: tuple[str, ...]
    start_slot: int
    end_slot: int
    reserved_slots: int
    reserved_duration_min: int
    block_types: tuple[str, ...]


@dataclass(frozen=True)
class BasicScheduleResult:
    """The internal result of CP-5 basic structural maintenance scheduling."""

    solver_status: SolverStatus
    selected_candidates: tuple[BasicScheduledCandidate, ...]
    scheduled_task_count: int
    selected_block_count: int
    objective_value: float | None = None
    best_bound: float | None = None
    relative_gap: float | None = None


@dataclass(frozen=True)
class ResourceScheduledCandidate:
    """A selected maintenance candidate with physical resource assignments."""

    candidate_id: str
    section_id: str
    task_ids: tuple[str, ...]
    start_slot: int
    end_slot: int
    reserved_slots: int
    reserved_duration_min: int
    block_types: tuple[str, ...]
    resource_ids: tuple[str, ...]


@dataclass(frozen=True)
class ResourceScheduleResult:
    """The internal CP-7 resource-aware maintenance schedule result."""

    solver_status: SolverStatus
    selected_candidates: tuple[ResourceScheduledCandidate, ...]
    scheduled_task_count: int
    selected_block_count: int
    objective_value: float | None = None
    best_bound: float | None = None
    relative_gap: float | None = None


@dataclass(frozen=True)
class ReplanFixedBlock:
    """An authoritative fixed block preserved exactly in a replan result."""

    block_id: str
    section_id: str
    start_time: datetime
    end_time: datetime
    task_ids: tuple[str, ...]
    resource_ids: tuple[str, ...]
    block_types: tuple[str, ...]


@dataclass(frozen=True)
class ReplanScheduleResult:
    """The internal CP-8 result for fixed-plan-aware replanning."""

    solver_status: SolverStatus
    fixed_blocks: tuple[ReplanFixedBlock, ...]
    selected_candidates: tuple[ResourceScheduledCandidate, ...]
    scheduled_task_count: int
    selected_block_count: int
    fixed_block_count: int
    objective_value: float | None = None
    best_bound: float | None = None
    relative_gap: float | None = None


@dataclass(frozen=True)
class _CandidateVariables:
    candidate: ShadowBlockCandidate
    selected: cp_model.IntVar
    start: cp_model.IntVar
    end: cp_model.IntVar
    interval: cp_model.IntervalVar
    effective_start_slot: int
    effective_end_slot: int


@dataclass(frozen=True)
class _TrafficRecord:
    source_type: str
    train_id: str
    section_id: str
    entry_time: datetime
    exit_time: datetime


@dataclass(frozen=True)
class _TrafficOccupancy:
    source_type: str
    train_id: str
    section_id: str
    start_slot: int
    end_slot: int


@dataclass(frozen=True)
class _FixedOccupancy:
    block_id: str
    section_id: str
    start_slot: int
    end_slot: int
    resource_ids: tuple[str, ...]


@dataclass(frozen=True)
class _ResourceRequirement:
    task_id: str
    resource_type: str
    department: str
    minimum_capacity: int


_STATUS_MAP = {
    cp_model.OPTIMAL: SolverStatus.OPTIMAL,
    cp_model.FEASIBLE: SolverStatus.FEASIBLE,
    cp_model.INFEASIBLE: SolverStatus.INFEASIBLE,
    cp_model.MODEL_INVALID: SolverStatus.MODEL_INVALID,
    cp_model.UNKNOWN: SolverStatus.UNKNOWN,
}


def map_cp_sat_status(status: cp_model.CpSolverStatus | int) -> SolverStatus:
    """Map an OR-Tools CP-SAT status to the CP-1 solver status contract."""

    return _STATUS_MAP.get(status, SolverStatus.UNKNOWN)


def _configured_solver(
    max_solver_time_seconds: float | None = None,
) -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    if max_solver_time_seconds is not None:
        solver.parameters.max_time_in_seconds = max_solver_time_seconds
    return solver


def _solve_lexicographically(
    model: cp_model.CpModel,
    phases: Sequence[tuple[bool, cp_model.LinearExpr | int]],
    max_solver_time_seconds: float | None = None,
) -> tuple[cp_model.CpSolver, SolverStatus]:
    """Solve exact ordered objectives, refining only proven OPTIMAL phases."""

    if not phases:
        raise ValueError("at least one objective phase is required")

    solver_status = SolverStatus.UNKNOWN
    deadline = (
        monotonic() + max_solver_time_seconds
        if max_solver_time_seconds is not None
        else None
    )
    for index, (maximize, expression) in enumerate(phases):
        if maximize:
            model.maximize(expression)
        else:
            model.minimize(expression)

        remaining = None if deadline is None else max(0.001, deadline - monotonic())
        solver = (
            _configured_solver()
            if remaining is None
            else _configured_solver(remaining)
        )
        solver_status = map_cp_sat_status(solver.solve(model))
        if solver_status is not SolverStatus.OPTIMAL:
            return solver, solver_status

        if index < len(phases) - 1:
            optimum = (
                expression
                if isinstance(expression, int)
                else solver.value(expression)
            )
            model.add(expression == optimum)

    return solver, solver_status


def _solver_metadata(
    solver: cp_model.CpSolver,
) -> tuple[float | None, float | None, float | None]:
    objective_value = float(solver.objective_value)
    best_bound = float(solver.best_objective_bound)
    if not isfinite(objective_value) or not isfinite(best_bound):
        return None, None, None
    relative_gap = abs(best_bound - objective_value) / max(
        1.0,
        abs(objective_value),
    )
    return objective_value, best_bound, relative_gap


def _empty_result(status: SolverStatus = SolverStatus.OPTIMAL) -> BasicScheduleResult:
    return BasicScheduleResult(
        solver_status=status,
        selected_candidates=(),
        scheduled_task_count=0,
        selected_block_count=0,
    )


def _empty_resource_result(
    status: SolverStatus = SolverStatus.OPTIMAL,
) -> ResourceScheduleResult:
    return ResourceScheduleResult(
        solver_status=status,
        selected_candidates=(),
        scheduled_task_count=0,
        selected_block_count=0,
    )


def _empty_replan_result(
    fixed_blocks: tuple[ReplanFixedBlock, ...],
    status: SolverStatus = SolverStatus.OPTIMAL,
) -> ReplanScheduleResult:
    return ReplanScheduleResult(
        solver_status=status,
        fixed_blocks=fixed_blocks,
        selected_candidates=(),
        scheduled_task_count=0,
        selected_block_count=0,
        fixed_block_count=len(fixed_blocks),
    )


def _require_aware_datetime(value: datetime, name: str) -> None:
    if not isinstance(value, datetime):
        raise TypeError(f"{name} must be a datetime")
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{name} must be timezone-aware")


def _validate_candidate(candidate: ShadowBlockCandidate, index: int) -> None:
    prefix = f"candidates[{index}]"
    if not isinstance(candidate.candidate_id, str) or not candidate.candidate_id:
        raise ValueError(f"{prefix}.candidate_id must be a non-empty string")
    if not isinstance(candidate.section_id, str) or not candidate.section_id:
        raise ValueError(f"{prefix}.section_id must be a non-empty string")
    if not isinstance(candidate.task_ids, tuple) or not candidate.task_ids:
        raise ValueError(f"{prefix}.task_ids must be a non-empty tuple")
    if any(not isinstance(task_id, str) or not task_id for task_id in candidate.task_ids):
        raise ValueError(f"{prefix}.task_ids must contain non-empty strings")
    if len(candidate.task_ids) != len(set(candidate.task_ids)):
        raise ValueError(f"{prefix}.task_ids must be unique")

    for field_name, value in (
        ("window_start_slot", candidate.window_start_slot),
        ("window_end_slot", candidate.window_end_slot),
    ):
        if isinstance(value, bool) or not isinstance(value, int):
            raise TypeError(f"{prefix}.{field_name} must be an integer")

    if isinstance(candidate.reserved_slots, bool) or not isinstance(
        candidate.reserved_slots, int
    ):
        raise TypeError(f"{prefix}.reserved_slots must be an integer")
    if candidate.reserved_slots <= 0:
        raise ValueError(f"{prefix}.reserved_slots must be positive")
    if not isinstance(candidate.window_feasible, bool):
        raise TypeError(f"{prefix}.window_feasible must be a boolean")

    _require_aware_datetime(candidate.earliest_start, f"{prefix}.earliest_start")
    _require_aware_datetime(candidate.latest_finish, f"{prefix}.latest_finish")
    if candidate.latest_finish.astimezone(timezone.utc) <= candidate.earliest_start.astimezone(
        timezone.utc
    ):
        raise ValueError(f"{prefix}.latest_finish must be after earliest_start")


def _validate_inputs(
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
) -> tuple[ShadowBlockCandidate, ...]:
    if isinstance(candidates, (str, bytes)) or not isinstance(candidates, Sequence):
        raise TypeError("candidates must be a sequence of ShadowBlockCandidate objects")
    if not isinstance(time_grid, SolverTimeGrid):
        raise TypeError("time_grid must be a SolverTimeGrid")

    _require_aware_datetime(horizon_end, "horizon_end")
    if horizon_end.astimezone(timezone.utc) <= time_grid.origin.astimezone(timezone.utc):
        raise ValueError("horizon_end must be strictly after time_grid.origin")

    validated: list[ShadowBlockCandidate] = []
    candidate_ids: set[str] = set()
    for index, candidate in enumerate(candidates):
        if not isinstance(candidate, ShadowBlockCandidate):
            raise TypeError(f"candidates[{index}] must be a ShadowBlockCandidate")
        _validate_candidate(candidate, index)
        if candidate.candidate_id in candidate_ids:
            raise ValueError("candidate IDs must be unique")
        candidate_ids.add(candidate.candidate_id)
        validated.append(candidate)

    return tuple(sorted(validated, key=lambda candidate: candidate.candidate_id))


def _validate_traffic_collection(
    values: Sequence[TrainMovement] | Sequence[FreightForecast],
    expected_type: type[TrainMovement] | type[FreightForecast],
    name: str,
) -> tuple[TrainMovement | FreightForecast, ...]:
    if isinstance(values, (str, bytes)) or not isinstance(values, Sequence):
        raise TypeError(f"{name} must be a sequence of {expected_type.__name__} objects")

    validated: list[TrainMovement | FreightForecast] = []
    for index, value in enumerate(values):
        if not isinstance(value, expected_type):
            raise TypeError(f"{name}[{index}] must be a {expected_type.__name__}")
        validated.append(value)
    return tuple(validated)


def _canonical_traffic_records(
    train_movements: Sequence[TrainMovement],
    freight_forecasts: Sequence[FreightForecast],
) -> tuple[_TrafficRecord, ...]:
    passengers = _validate_traffic_collection(
        train_movements,
        TrainMovement,
        "train_movements",
    )
    freight = _validate_traffic_collection(
        freight_forecasts,
        FreightForecast,
        "freight_forecasts",
    )
    records = [
        _TrafficRecord(
            source_type=source_type,
            train_id=movement.train_id,
            section_id=movement.section_id,
            entry_time=movement.entry_time,
            exit_time=movement.exit_time,
        )
        for source_type, movements in (
            ("PASSENGER", passengers),
            ("FREIGHT", freight),
        )
        for movement in movements
    ]
    return tuple(
        sorted(
            records,
            key=lambda record: (
                record.section_id,
                record.entry_time.astimezone(timezone.utc),
                record.exit_time.astimezone(timezone.utc),
                record.train_id,
                record.source_type,
            ),
        )
    )


def _traffic_occupancies(
    records: Sequence[_TrafficRecord],
    time_grid: SolverTimeGrid,
    horizon_slots: int,
) -> tuple[_TrafficOccupancy, ...]:
    occupancies: list[_TrafficOccupancy] = []
    for record in records:
        raw_interval = time_grid.occupancy_interval_to_slots(
            record.entry_time,
            record.exit_time,
        )
        start_slot = max(raw_interval.start_slot, 0)
        end_slot = min(raw_interval.end_slot, horizon_slots)
        if start_slot >= end_slot:
            continue
        occupancies.append(
            _TrafficOccupancy(
                source_type=record.source_type,
                train_id=record.train_id,
                section_id=record.section_id,
                start_slot=start_slot,
                end_slot=end_slot,
            )
        )
    return tuple(occupancies)


def _section_disruption_occupancies(
    values: Sequence[UnavailableSectionInterval],
    time_grid: SolverTimeGrid,
    horizon_slots: int,
) -> tuple[_TrafficOccupancy, ...]:
    if isinstance(values, (str, bytes)) or not isinstance(values, Sequence):
        raise TypeError("unavailable_section_intervals must be a sequence")
    records: list[_TrafficRecord] = []
    for index, value in enumerate(values):
        if not isinstance(value, UnavailableSectionInterval):
            raise TypeError(
                "unavailable_section_intervals"
                f"[{index}] must be an UnavailableSectionInterval"
            )
        records.append(
            _TrafficRecord(
                source_type="DISRUPTION",
                train_id=f"DISRUPTION_{index}",
                section_id=value.section_id,
                entry_time=value.unavailable_from,
                exit_time=value.unavailable_to,
            )
        )
    return _traffic_occupancies(records, time_grid, horizon_slots)


def _task_lookup(tasks: Sequence[PlanningTask]) -> dict[str, PlanningTask]:
    if isinstance(tasks, (str, bytes)) or not isinstance(tasks, Sequence):
        raise TypeError("tasks must be a sequence of PlanningTask objects")

    validated: list[PlanningTask] = []
    task_ids: set[str] = set()
    for index, task in enumerate(tasks):
        if not isinstance(task, PlanningTask):
            raise TypeError(f"tasks[{index}] must be a PlanningTask")
        if task.task_id in task_ids:
            raise ValueError("task IDs must be unique")
        task_ids.add(task.task_id)
        validated.append(task)
    return {
        task.task_id: task
        for task in sorted(validated, key=lambda task: task.task_id)
    }


def _eligible_tower_wagon_ids(
    available_resources: Sequence[AvailableResource],
) -> tuple[str, ...]:
    if isinstance(available_resources, (str, bytes)) or not isinstance(
        available_resources,
        Sequence,
    ):
        raise TypeError(
            "available_resources must be a sequence of AvailableResource objects"
        )

    validated: list[AvailableResource] = []
    resource_ids: set[str] = set()
    for index, resource in enumerate(available_resources):
        if not isinstance(resource, AvailableResource):
            raise TypeError(
                f"available_resources[{index}] must be an AvailableResource"
            )
        if resource.resource_id in resource_ids:
            raise ValueError("resource IDs must be unique")
        resource_ids.add(resource.resource_id)
        validated.append(resource)

    canonical_resources = sorted(
        validated,
        key=lambda resource: (resource.resource_type, resource.resource_id),
    )
    return tuple(
        resource.resource_id
        for resource in canonical_resources
        if resource.resource_type == _TOWER_WAGON_RESOURCE_TYPE
    )


def _canonical_resources(
    available_resources: Sequence[AvailableResource],
) -> tuple[AvailableResource, ...]:
    if isinstance(available_resources, (str, bytes)) or not isinstance(
        available_resources, Sequence
    ):
        raise TypeError(
            "available_resources must be a sequence of AvailableResource objects"
        )
    resources: list[AvailableResource] = []
    resource_ids: set[str] = set()
    for index, resource in enumerate(available_resources):
        if not isinstance(resource, AvailableResource):
            raise TypeError(
                f"available_resources[{index}] must be an AvailableResource"
            )
        if resource.resource_id in resource_ids:
            raise ValueError("resource IDs must be unique")
        resource_ids.add(resource.resource_id)
        resources.append(resource)
    return tuple(sorted(resources, key=lambda item: item.resource_id))


def _candidate_resource_requirements(
    candidate: ShadowBlockCandidate,
    tasks_by_id: dict[str, PlanningTask],
) -> tuple[_ResourceRequirement, ...]:
    requirements: list[_ResourceRequirement] = []
    for task_id in candidate.task_ids:
        task = tasks_by_id.get(task_id)
        if task is None:
            raise ValueError(
                f"candidate {candidate.candidate_id!r} references unknown task ID {task_id!r}"
            )
        if task.requested_crew_size is not None:
            requirements.append(
                _ResourceRequirement(
                    task_id=task_id,
                    resource_type="MAINTENANCE_CREW",
                    department=task.department,
                    minimum_capacity=task.requested_crew_size,
                )
            )
        if task.machine_required is not None:
            requirements.append(
                _ResourceRequirement(
                    task_id=task_id,
                    resource_type=task.machine_required,
                    department=task.department,
                    minimum_capacity=1,
                )
            )
        if task.tower_wagon_required:
            requirements.append(
                _ResourceRequirement(
                    task_id=task_id,
                    resource_type=_TOWER_WAGON_RESOURCE_TYPE,
                    department=task.department,
                    minimum_capacity=1,
                )
            )
    return tuple(requirements)


def _resource_matches_requirement(
    resource: AvailableResource,
    requirement: _ResourceRequirement,
) -> bool:
    return (
        resource.resource_type == requirement.resource_type
        and resource.capacity >= requirement.minimum_capacity
        and resource.department in (None, requirement.department)
        and (
            not resource.eligible_task_ids
            or requirement.task_id in resource.eligible_task_ids
        )
    )


def _resource_matches_requirement(
    resource: AvailableResource,
    requirement: _ResourceRequirement,
) -> bool:
    return (
        resource.resource_type == requirement.resource_type
        and resource.capacity >= requirement.minimum_capacity
        and resource.department in (None, requirement.department)
        and (
            not resource.eligible_task_ids
            or requirement.task_id in resource.eligible_task_ids
        )
    )


def _tower_wagon_requirements(
    candidates: Sequence[ShadowBlockCandidate],
    tasks_by_id: dict[str, PlanningTask],
) -> dict[str, int]:
    requirements: dict[str, int] = {}
    for candidate in candidates:
        missing_task_ids = tuple(
            task_id for task_id in candidate.task_ids if task_id not in tasks_by_id
        )
        if missing_task_ids:
            raise ValueError(
                f"candidate {candidate.candidate_id!r} references unknown task ID "
                f"{missing_task_ids[0]!r}"
            )
        requirements[candidate.candidate_id] = sum(
            tasks_by_id[task_id].tower_wagon_required
            for task_id in candidate.task_ids
        )
    return requirements


def _canonical_fixed_blocks(
    fixed_blocks: Sequence[FixedBlock],
    time_grid: SolverTimeGrid,
    horizon_slots: int,
) -> tuple[
    tuple[ReplanFixedBlock, ...],
    frozenset[str],
    tuple[_FixedOccupancy, ...],
]:
    if isinstance(fixed_blocks, (str, bytes)) or not isinstance(
        fixed_blocks,
        Sequence,
    ):
        raise TypeError("fixed_blocks must be a sequence of FixedBlock objects")

    preserved: list[ReplanFixedBlock] = []
    block_ids: set[str] = set()
    fixed_task_ids: set[str] = set()
    for index, fixed_block in enumerate(fixed_blocks):
        if not isinstance(fixed_block, FixedBlock):
            raise TypeError(f"fixed_blocks[{index}] must be a FixedBlock")
        if fixed_block.block_id in block_ids:
            raise ValueError("fixed block IDs must be unique")
        block_ids.add(fixed_block.block_id)

        task_ids = tuple(fixed_block.task_ids)
        if len(task_ids) != len(set(task_ids)):
            raise ValueError("fixed block task IDs must be unique within each block")
        for task_id in task_ids:
            if task_id in fixed_task_ids:
                raise ValueError(
                    f"fixed task ID {task_id!r} appears in more than one fixed block"
                )
            fixed_task_ids.add(task_id)

        resource_ids = tuple(fixed_block.resource_ids)
        if len(resource_ids) != len(set(resource_ids)):
            raise ValueError(
                "fixed block resource IDs must be unique within each block"
            )
        _require_aware_datetime(
            fixed_block.start_time,
            f"fixed_blocks[{index}].start_time",
        )
        _require_aware_datetime(
            fixed_block.end_time,
            f"fixed_blocks[{index}].end_time",
        )
        preserved.append(
            ReplanFixedBlock(
                block_id=fixed_block.block_id,
                section_id=fixed_block.section_id,
                start_time=fixed_block.start_time,
                end_time=fixed_block.end_time,
                task_ids=task_ids,
                resource_ids=resource_ids,
                block_types=tuple(fixed_block.block_types),
            )
        )

    canonical = tuple(
        sorted(
            preserved,
            key=lambda fixed_block: (
                fixed_block.start_time.astimezone(timezone.utc),
                fixed_block.section_id,
                fixed_block.block_id,
            ),
        )
    )
    occupancies: list[_FixedOccupancy] = []
    for fixed_block in canonical:
        raw_interval = time_grid.occupancy_interval_to_slots(
            fixed_block.start_time,
            fixed_block.end_time,
        )
        start_slot = max(raw_interval.start_slot, 0)
        end_slot = min(raw_interval.end_slot, horizon_slots)
        if start_slot >= end_slot:
            continue
        occupancies.append(
            _FixedOccupancy(
                block_id=fixed_block.block_id,
                section_id=fixed_block.section_id,
                start_slot=start_slot,
                end_slot=end_slot,
                resource_ids=fixed_block.resource_ids,
            )
        )
    return canonical, frozenset(fixed_task_ids), tuple(occupancies)


def _strategy_objective_phases(
    strategy: PlanningStrategy,
    variables: Sequence[_CandidateVariables],
    tasks_by_id: dict[str, PlanningTask],
) -> tuple[tuple[bool, cp_model.LinearExpr | int], ...]:
    scheduled_task_count = sum(
        len(item.candidate.task_ids) * item.selected for item in variables
    )
    selected_block_count = sum(item.selected for item in variables)

    if strategy is PlanningStrategy.BALANCED:
        strategy_score = sum(
            (
                candidate_balanced_score_units(item.candidate, tasks_by_id)
                - candidate_traffic_penalty_units(item.candidate)
            )
            * item.selected
            for item in variables
        )
        return (
            (True, strategy_score),
            (True, scheduled_task_count),
            (False, selected_block_count),
        )

    if strategy is PlanningStrategy.CRITICAL_FIRST:
        strategy_score = sum(
            candidate_critical_score_units(item.candidate, tasks_by_id)
            * item.selected
            for item in variables
        )
        return (
            (True, strategy_score),
            (True, scheduled_task_count),
            (False, selected_block_count),
        )

    if strategy is PlanningStrategy.MAX_MAINTENANCE_CLEARANCE:
        return (
            (True, scheduled_task_count),
            (False, selected_block_count),
        )

    if strategy is PlanningStrategy.MAX_TRAIN_AVAILABILITY:
        traffic_impact = sum(
            candidate_traffic_penalty_units(item.candidate) * item.selected
            for item in variables
        )
        maintenance_closure_slots = sum(
            item.candidate.reserved_slots * item.selected for item in variables
        )
        return (
            (True, scheduled_task_count),
            (False, traffic_impact),
            (False, maintenance_closure_slots),
            (False, selected_block_count),
        )

    raise ValueError(f"unsupported planning strategy: {strategy!r}")


def solve_basic_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
) -> BasicScheduleResult:
    """Schedule CP-4 candidates using only CP-5 structural constraints.

    Candidate windows are clipped to ``[0, complete_horizon_slots)``. Results
    are returned in deterministic ``(section_id, start_slot, candidate_id)``
    order. BASIC_COVERAGE maximizes unique task coverage first and minimizes
    the number of selected maintenance blocks second.
    """

    return cast(
        BasicScheduleResult,
        _solve_schedule(
            candidates,
            time_grid,
            horizon_end,
            train_movements=(),
            freight_forecasts=(),
            resource_tasks=None,
            available_resources=(),
            fixed_blocks=None,
            strategy=None,
        ),
    )


def solve_traffic_protected_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
) -> BasicScheduleResult:
    """Schedule maintenance without same-section passenger or freight overlap."""

    return cast(
        BasicScheduleResult,
        _solve_schedule(
            candidates,
            time_grid,
            horizon_end,
            train_movements=train_movements,
            freight_forecasts=freight_forecasts,
            resource_tasks=None,
            available_resources=(),
            fixed_blocks=None,
            strategy=None,
        ),
    )


def solve_resource_protected_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    tasks: Sequence[PlanningTask],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    available_resources: Sequence[AvailableResource] = (),
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
) -> ResourceScheduleResult:
    """Schedule traffic-safe maintenance with tower-wagon assignments."""

    return cast(
        ResourceScheduleResult,
        _solve_schedule(
            candidates,
            time_grid,
            horizon_end,
            train_movements=train_movements,
            freight_forecasts=freight_forecasts,
            resource_tasks=tasks,
            available_resources=available_resources,
            fixed_blocks=None,
            strategy=None,
        ),
    )


def solve_replanning_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    tasks: Sequence[PlanningTask],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    fixed_blocks: Sequence[FixedBlock] = (),
    available_resources: Sequence[AvailableResource] = (),
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
    unavailable_section_intervals: Sequence[UnavailableSectionInterval] = (),
) -> ReplanScheduleResult:
    """Re-optimize movable work around authoritative fixed maintenance blocks."""

    if fixed_blocks is None:
        raise TypeError("fixed_blocks must be a sequence of FixedBlock objects")

    return cast(
        ReplanScheduleResult,
        _solve_schedule(
            candidates,
            time_grid,
            horizon_end,
            train_movements=train_movements,
            freight_forecasts=freight_forecasts,
            resource_tasks=tasks,
            available_resources=available_resources,
            fixed_blocks=fixed_blocks,
            strategy=None,
            unavailable_section_intervals=unavailable_section_intervals,
        ),
    )


def solve_strategy_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    tasks: Sequence[PlanningTask],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    strategy: PlanningStrategy,
    fixed_blocks: Sequence[FixedBlock] = (),
    available_resources: Sequence[AvailableResource] = (),
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
    max_solver_time_seconds: float | None = None,
    unavailable_section_intervals: Sequence[UnavailableSectionInterval] = (),
) -> ReplanScheduleResult:
    """Optimize feasible movable work using an exact CP-9 strategy objective."""

    if not isinstance(strategy, PlanningStrategy):
        raise TypeError("strategy must be a PlanningStrategy")
    if fixed_blocks is None:
        raise TypeError("fixed_blocks must be a sequence of FixedBlock objects")

    return cast(
        ReplanScheduleResult,
        _solve_schedule(
            candidates,
            time_grid,
            horizon_end,
            train_movements=train_movements,
            freight_forecasts=freight_forecasts,
            resource_tasks=tasks,
            available_resources=available_resources,
            fixed_blocks=fixed_blocks,
            strategy=strategy,
            max_solver_time_seconds=max_solver_time_seconds,
            unavailable_section_intervals=unavailable_section_intervals,
        ),
    )


def _solve_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    *,
    train_movements: Sequence[TrainMovement],
    freight_forecasts: Sequence[FreightForecast],
    resource_tasks: Sequence[PlanningTask] | None,
    available_resources: Sequence[AvailableResource],
    fixed_blocks: Sequence[FixedBlock] | None,
    strategy: PlanningStrategy | None,
    max_solver_time_seconds: float | None = None,
    unavailable_section_intervals: Sequence[UnavailableSectionInterval] = (),
) -> BasicScheduleResult | ResourceScheduleResult | ReplanScheduleResult:
    canonical_candidates = _validate_inputs(candidates, time_grid, horizon_end)
    traffic_records = _canonical_traffic_records(
        train_movements,
        freight_forecasts,
    )
    horizon_slots = time_grid.complete_horizon_slots(horizon_end)
    occupancies = _traffic_occupancies(traffic_records, time_grid, horizon_slots)
    disruption_occupancies = _section_disruption_occupancies(
        unavailable_section_intervals,
        time_grid,
        horizon_slots,
    )
    resource_mode = resource_tasks is not None
    replan_mode = fixed_blocks is not None
    resources: tuple[AvailableResource, ...] = ()
    tasks_by_id: dict[str, PlanningTask] = {}
    if resource_mode:
        tasks_by_id = _task_lookup(resource_tasks)
        resources = _canonical_resources(available_resources)
        _tower_wagon_requirements(canonical_candidates, tasks_by_id)
    preserved_fixed_blocks: tuple[ReplanFixedBlock, ...] = ()
    fixed_task_ids: frozenset[str] = frozenset()
    fixed_occupancies: tuple[_FixedOccupancy, ...] = ()
    if replan_mode:
        preserved_fixed_blocks, fixed_task_ids, fixed_occupancies = (
            _canonical_fixed_blocks(fixed_blocks, time_grid, horizon_slots)
        )
    if not canonical_candidates and not replan_mode:
        return _empty_resource_result() if resource_mode else _empty_result()

    model = cp_model.CpModel()
    variables: list[_CandidateVariables] = []

    for index, candidate in enumerate(canonical_candidates):
        if fixed_task_ids.intersection(candidate.task_ids):
            continue
        effective_start_slot = max(candidate.window_start_slot, 0)
        effective_end_slot = min(candidate.window_end_slot, horizon_slots)
        if (
            not candidate.window_feasible
            or effective_end_slot - effective_start_slot < candidate.reserved_slots
        ):
            continue

        latest_start_slot = effective_end_slot - candidate.reserved_slots
        selected = model.new_bool_var(f"selected_{index}")
        start = model.new_int_var(
            effective_start_slot,
            latest_start_slot,
            f"start_{index}",
        )
        end = model.new_int_var(
            effective_start_slot + candidate.reserved_slots,
            effective_end_slot,
            f"end_{index}",
        )
        interval = model.new_optional_interval_var(
            start,
            candidate.reserved_slots,
            end,
            selected,
            f"interval_{index}",
        )
        variables.append(
            _CandidateVariables(
                candidate=candidate,
                selected=selected,
                start=start,
                end=end,
                interval=interval,
                effective_start_slot=effective_start_slot,
                effective_end_slot=effective_end_slot,
            )
        )

    if not variables and not replan_mode:
        return _empty_resource_result() if resource_mode else _empty_result()

    selections_by_task: dict[str, list[cp_model.IntVar]] = defaultdict(list)
    intervals_by_section: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
    for candidate_variables in variables:
        for task_id in candidate_variables.candidate.task_ids:
            selections_by_task[task_id].append(candidate_variables.selected)
        intervals_by_section[candidate_variables.candidate.section_id].append(
            candidate_variables.interval
        )

    for task_id in sorted(selections_by_task):
        model.add(sum(selections_by_task[task_id]) <= 1)

    fixed_intervals_by_section: dict[str, list[cp_model.IntervalVar]] = defaultdict(
        list
    )
    fixed_intervals_by_resource_id: dict[
        str,
        list[cp_model.IntervalVar],
    ] = defaultdict(list)
    for index, occupancy in enumerate(fixed_occupancies):
        fixed_interval = model.new_fixed_size_interval_var(
            occupancy.start_slot,
            occupancy.end_slot - occupancy.start_slot,
            f"fixed_{index}",
        )
        fixed_intervals_by_section[occupancy.section_id].append(fixed_interval)
        for resource_id in occupancy.resource_ids:
            fixed_intervals_by_resource_id[resource_id].append(fixed_interval)

    for section_id in sorted(
        set(intervals_by_section) | set(fixed_intervals_by_section)
    ):
        model.add_no_overlap(
            intervals_by_section[section_id]
            + fixed_intervals_by_section[section_id]
        )

    traffic_intervals_by_section: dict[str, list[cp_model.IntervalVar]] = defaultdict(
        list
    )
    for index, occupancy in enumerate(occupancies):
        interval = model.new_fixed_size_interval_var(
            occupancy.start_slot,
            occupancy.end_slot - occupancy.start_slot,
            f"traffic_{index}",
        )
        traffic_intervals_by_section[occupancy.section_id].append(interval)

    for candidate_variables in variables:
        if "TRAFFIC" not in candidate_variables.candidate.block_types:
            continue
        for traffic_interval in traffic_intervals_by_section.get(
            candidate_variables.candidate.section_id,
            (),
        ):
            model.add_no_overlap([candidate_variables.interval, traffic_interval])

    disruption_intervals_by_section: dict[
        str,
        list[cp_model.IntervalVar],
    ] = defaultdict(list)
    for index, occupancy in enumerate(disruption_occupancies):
        interval = model.new_fixed_size_interval_var(
            occupancy.start_slot,
            occupancy.end_slot - occupancy.start_slot,
            f"disruption_{index}",
        )
        disruption_intervals_by_section[occupancy.section_id].append(interval)
    for candidate_variables in variables:
        for disruption_interval in disruption_intervals_by_section.get(
            candidate_variables.candidate.section_id,
            (),
        ):
            model.add_no_overlap(
                [candidate_variables.interval, disruption_interval]
            )

    for section_id in sorted(fixed_intervals_by_section):
        for fixed_interval in fixed_intervals_by_section[section_id]:
            for traffic_interval in traffic_intervals_by_section.get(section_id, ()):
                model.add_no_overlap([fixed_interval, traffic_interval])

    assignments_by_candidate: dict[
        str,
        list[tuple[str, cp_model.IntVar]],
    ] = defaultdict(list)
    resource_intervals_by_id: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
    for resource_id, intervals in fixed_intervals_by_resource_id.items():
        resource_intervals_by_id[resource_id].extend(intervals)
    if resource_mode:
        for candidate_index, candidate_variables in enumerate(variables):
            requirements = _candidate_resource_requirements(
                candidate_variables.candidate,
                tasks_by_id,
            )
            if not requirements:
                continue

            for requirement_index, requirement in enumerate(requirements):
                assignment_variables: list[cp_model.IntVar] = []
                for resource_index, resource in enumerate(resources):
                    if not _resource_matches_requirement(resource, requirement):
                        continue
                    assigned = model.new_bool_var(
                        f"assign_{candidate_index}_{requirement_index}_{resource_index}"
                    )
                    resource_interval = model.new_optional_interval_var(
                        candidate_variables.start,
                        candidate_variables.candidate.reserved_slots,
                        candidate_variables.end,
                        assigned,
                        f"resource_{candidate_index}_{requirement_index}_{resource_index}",
                    )
                    assignment_variables.append(assigned)
                    assignments_by_candidate[
                        candidate_variables.candidate.candidate_id
                    ].append((resource.resource_id, assigned))
                    resource_intervals_by_id[resource.resource_id].append(
                        resource_interval
                    )

                    if resource.availability_windows:
                        window_choices: list[cp_model.IntVar] = []
                        for window_index, window in enumerate(
                            resource.availability_windows
                        ):
                            interval = time_grid.feasible_window_to_slots(
                                window.start,
                                window.end,
                            )
                            window_start = max(interval.start_slot, 0)
                            window_end = min(interval.end_slot, horizon_slots)
                            if (
                                window_end - window_start
                                < candidate_variables.candidate.reserved_slots
                            ):
                                continue
                            choice = model.new_bool_var(
                                "availability_"
                                f"{candidate_index}_{requirement_index}_"
                                f"{resource_index}_{window_index}"
                            )
                            model.add(
                                candidate_variables.start >= window_start
                            ).only_enforce_if(choice)
                            model.add(
                                candidate_variables.end <= window_end
                            ).only_enforce_if(choice)
                            window_choices.append(choice)
                        if window_choices:
                            model.add(sum(window_choices) == assigned)
                        else:
                            model.add(assigned == 0)

                if assignment_variables:
                    model.add(
                        sum(assignment_variables) == candidate_variables.selected
                    )
                else:
                    model.add(candidate_variables.selected == 0)

        for resource_id in sorted(resource_intervals_by_id):
            model.add_no_overlap(resource_intervals_by_id[resource_id])

    scheduled_task_count_expression = sum(
        len(item.candidate.task_ids) * item.selected for item in variables
    )
    selected_block_count_expression = sum(item.selected for item in variables)
    if strategy is None:
        task_weight = len(variables) + 1
        model.maximize(
            task_weight * scheduled_task_count_expression
            - selected_block_count_expression
        )
        solver = _configured_solver(max_solver_time_seconds)
        solver_status = map_cp_sat_status(solver.solve(model))
    else:
        solver, solver_status = _solve_lexicographically(
            model,
            _strategy_objective_phases(strategy, variables, tasks_by_id),
            max_solver_time_seconds,
        )
    if solver_status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE):
        if replan_mode:
            return _empty_replan_result(preserved_fixed_blocks, solver_status)
        return (
            _empty_resource_result(solver_status)
            if resource_mode
            else _empty_result(solver_status)
        )

    objective_value, best_bound, relative_gap = (
        _solver_metadata(solver) if variables else (None, None, None)
    )

    selected_variables = tuple(
        item for item in variables if solver.value(item.selected)
    )
    if resource_mode:
        resource_candidates = tuple(
            sorted(
                (
                    ResourceScheduledCandidate(
                        candidate_id=item.candidate.candidate_id,
                        section_id=item.candidate.section_id,
                        task_ids=item.candidate.task_ids,
                        start_slot=solver.value(item.start),
                        end_slot=solver.value(item.end),
                        reserved_slots=item.candidate.reserved_slots,
                        reserved_duration_min=item.candidate.reserved_duration_min,
                        block_types=item.candidate.block_types,
                        resource_ids=tuple(
                            sorted(
                                {
                                resource_id
                                for resource_id, assigned in assignments_by_candidate[
                                    item.candidate.candidate_id
                                ]
                                if solver.value(assigned)
                                }
                            )
                        ),
                    )
                    for item in selected_variables
                ),
                key=lambda candidate: (
                    candidate.section_id,
                    candidate.start_slot,
                    candidate.candidate_id,
                ),
            )
        )
        resource_task_ids = {
            task_id
            for candidate in resource_candidates
            for task_id in candidate.task_ids
        }
        if replan_mode:
            return ReplanScheduleResult(
                solver_status=solver_status,
                fixed_blocks=preserved_fixed_blocks,
                selected_candidates=resource_candidates,
                scheduled_task_count=len(resource_task_ids),
                selected_block_count=len(resource_candidates),
                fixed_block_count=len(preserved_fixed_blocks),
                objective_value=objective_value,
                best_bound=best_bound,
                relative_gap=relative_gap,
            )
        return ResourceScheduleResult(
            solver_status=solver_status,
            selected_candidates=resource_candidates,
            scheduled_task_count=len(resource_task_ids),
            selected_block_count=len(resource_candidates),
            objective_value=objective_value,
            best_bound=best_bound,
            relative_gap=relative_gap,
        )

    basic_candidates = tuple(
        sorted(
            (
                BasicScheduledCandidate(
                    candidate_id=item.candidate.candidate_id,
                    section_id=item.candidate.section_id,
                    task_ids=item.candidate.task_ids,
                    start_slot=solver.value(item.start),
                    end_slot=solver.value(item.end),
                    reserved_slots=item.candidate.reserved_slots,
                    reserved_duration_min=item.candidate.reserved_duration_min,
                    block_types=item.candidate.block_types,
                )
                for item in selected_variables
            ),
            key=lambda candidate: (
                candidate.section_id,
                candidate.start_slot,
                candidate.candidate_id,
            ),
        )
    )
    unique_task_ids = {
        task_id
        for candidate in basic_candidates
        for task_id in candidate.task_ids
    }
    return BasicScheduleResult(
        solver_status=solver_status,
        selected_candidates=basic_candidates,
        scheduled_task_count=len(unique_task_ids),
        selected_block_count=len(basic_candidates),
        objective_value=objective_value,
        best_bound=best_bound,
        relative_gap=relative_gap,
    )
