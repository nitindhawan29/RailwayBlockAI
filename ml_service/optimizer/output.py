from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum

from .cp_sat_solver import (
    ReplanFixedBlock,
    ReplanScheduleResult,
    ResourceScheduledCandidate,
)
from .grouping import ShadowBlockCandidate
from .schemas import (
    AvailableResource,
    FixedBlock,
    FreightForecast,
    PlanningStrategy,
    PlanningTask,
    PlanningResponse,
    ScheduledBlock,
    SolverStatus,
    TrainMovement,
    UnscheduledTask,
)
from .time_utils import SolverTimeGrid


CP_SAT_SOLVER_VERSION = "cp-sat-v1"
MOVABLE_BLOCK_ID_PREFIX = "BLOCK__"
TOWER_WAGON_RESOURCE_TYPE = "TOWER_WAGON"

FIXED_RESERVED_DURATION_CONTRACT_BLOCKER = (
    "ScheduledBlock.reservedDurationMin is required, but FixedBlock has no "
    "authoritative reservation value."
)
FIXED_TASK_IDS_CONTRACT_BLOCKER = (
    "ScheduledBlock.taskIds requires at least one task, but FixedBlock permits none."
)

UTILIZATION_WARNING = (
    "utilizationPct unavailable because no utilization formula is frozen"
)
TRAIN_IMPACT_WARNING = (
    "affectedTrainMinutes unavailable because no train-impact formula is frozen"
)
RESOURCE_TRAVEL_WARNING = "resource travel feasibility is not modeled"
AVAILABILITY_PROBABILITY_WARNING = (
    "availabilityProbability is metadata only"
)
TRAIN_AVAILABILITY_PROXY_WARNING = (
    "MAX_TRAIN_AVAILABILITY uses supplied corridor metrics, not affectedTrainMinutes"
)
FEASIBLE_STATUS_WARNING = (
    "solver returned FEASIBLE; global lexicographic optimality is not proven"
)
INFEASIBLE_STATUS_WARNING = (
    "mandatory constraints are inconsistent; no movable plan was produced"
)
MODEL_INVALID_STATUS_WARNING = "solver model is invalid; no movable plan was produced"
UNKNOWN_STATUS_WARNING = "solver returned UNKNOWN; no movable plan was produced"


class OutputMappingError(ValueError):
    """Raised when an already-solved result cannot be mapped safely."""


class OutputBlockSource(str, Enum):
    FIXED = "FIXED"
    MOVABLE = "MOVABLE"


class UnscheduledReason(str, Enum):
    NO_CANDIDATE = "NO_CANDIDATE"
    NO_USABLE_WINDOW = "NO_USABLE_WINDOW"
    INSUFFICIENT_TOWER_WAGON_CAPACITY = "INSUFFICIENT_TOWER_WAGON_CAPACITY"
    NOT_SELECTED_UNDER_JOINT_CONSTRAINTS = (
        "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS"
    )


@dataclass(frozen=True, slots=True)
class PlanningOutputBlock:
    """Truthfully supportable final block fields for CP-10 output."""

    block_id: str
    source: OutputBlockSource
    section_id: str
    start_time: datetime
    end_time: datetime
    task_ids: tuple[str, ...]
    block_types: tuple[str, ...]
    resource_ids: tuple[str, ...]
    reserved_duration_min: int | None


@dataclass(frozen=True, slots=True)
class PlanningOutputUnscheduledTask:
    task_id: str
    reason: UnscheduledReason


@dataclass(frozen=True, slots=True)
class PlanningOutput:
    """Immutable CP-10 result including the richer internal fixed-block view."""

    solver_status: SolverStatus
    solver_time_ms: int
    strategy: PlanningStrategy
    blocks: tuple[PlanningOutputBlock, ...]
    unscheduled_tasks: tuple[PlanningOutputUnscheduledTask, ...]
    warnings: tuple[str, ...]
    solver_version: str
    planning_response_blockers: tuple[str, ...]
    objective_value: float | None = None
    best_bound: float | None = None
    relative_gap: float | None = None


def _require_sequence(value: object, name: str) -> Sequence[object]:
    if isinstance(value, (str, bytes)) or not isinstance(value, Sequence):
        raise TypeError(f"{name} must be a sequence")
    return value


def _canonical_tasks(tasks: Sequence[PlanningTask]) -> tuple[PlanningTask, ...]:
    values = _require_sequence(tasks, "tasks")
    validated: list[PlanningTask] = []
    task_ids: set[str] = set()
    for index, task in enumerate(values):
        if not isinstance(task, PlanningTask):
            raise TypeError(f"tasks[{index}] must be a PlanningTask")
        if task.task_id in task_ids:
            raise OutputMappingError("task IDs must be unique")
        task_ids.add(task.task_id)
        validated.append(task)
    return tuple(sorted(validated, key=lambda task: task.task_id))


def _canonical_candidates(
    candidates: Sequence[ShadowBlockCandidate],
) -> tuple[ShadowBlockCandidate, ...]:
    values = _require_sequence(candidates, "candidates")
    validated: list[ShadowBlockCandidate] = []
    candidate_ids: set[str] = set()
    for index, candidate in enumerate(values):
        if not isinstance(candidate, ShadowBlockCandidate):
            raise TypeError(
                f"candidates[{index}] must be a ShadowBlockCandidate"
            )
        if candidate.candidate_id in candidate_ids:
            raise OutputMappingError("candidate IDs must be unique")
        if len(candidate.task_ids) != len(set(candidate.task_ids)):
            raise OutputMappingError(
                f"candidate {candidate.candidate_id!r} has duplicate task IDs"
            )
        candidate_ids.add(candidate.candidate_id)
        validated.append(candidate)
    return tuple(sorted(validated, key=lambda candidate: candidate.candidate_id))


def _canonical_fixed_blocks(
    fixed_blocks: Sequence[FixedBlock],
) -> tuple[FixedBlock, ...]:
    values = _require_sequence(fixed_blocks, "fixed_blocks")
    validated: list[FixedBlock] = []
    block_ids: set[str] = set()
    fixed_task_ids: set[str] = set()
    for index, block in enumerate(values):
        if not isinstance(block, FixedBlock):
            raise TypeError(f"fixed_blocks[{index}] must be a FixedBlock")
        if block.block_id in block_ids:
            raise OutputMappingError("fixed block IDs must be unique")
        block_ids.add(block.block_id)
        for task_id in block.task_ids:
            if task_id in fixed_task_ids:
                raise OutputMappingError(
                    f"fixed task ID {task_id!r} appears in more than one fixed block"
                )
            fixed_task_ids.add(task_id)
        validated.append(block)
    return tuple(
        sorted(
            validated,
            key=lambda block: (
                block.start_time.astimezone(timezone.utc),
                block.section_id,
                block.block_id,
            ),
        )
    )


def _canonical_resources(
    resources: Sequence[AvailableResource],
) -> tuple[AvailableResource, ...]:
    values = _require_sequence(resources, "available_resources")
    validated: list[AvailableResource] = []
    resource_ids: set[str] = set()
    for index, resource in enumerate(values):
        if not isinstance(resource, AvailableResource):
            raise TypeError(
                f"available_resources[{index}] must be an AvailableResource"
            )
        if resource.resource_id in resource_ids:
            raise OutputMappingError("resource IDs must be unique")
        resource_ids.add(resource.resource_id)
        validated.append(resource)
    return tuple(
        sorted(
            validated,
            key=lambda resource: (resource.resource_type, resource.resource_id),
        )
    )


def _validate_traffic(
    values: Sequence[TrainMovement] | Sequence[FreightForecast],
    expected_type: type[TrainMovement] | type[FreightForecast],
    name: str,
) -> None:
    sequence = _require_sequence(values, name)
    for index, value in enumerate(sequence):
        if not isinstance(value, expected_type):
            raise TypeError(f"{name}[{index}] must be a {expected_type.__name__}")


def _fixed_snapshot(block: FixedBlock) -> tuple[object, ...]:
    return (
        block.block_id,
        block.section_id,
        block.start_time,
        block.end_time,
        tuple(block.task_ids),
        tuple(block.resource_ids),
        tuple(block.block_types),
    )


def _result_fixed_snapshot(block: ReplanFixedBlock) -> tuple[object, ...]:
    return (
        block.block_id,
        block.section_id,
        block.start_time,
        block.end_time,
        block.task_ids,
        block.resource_ids,
        block.block_types,
    )


def _validate_fixed_result(
    fixed_blocks: tuple[FixedBlock, ...],
    solve_result: ReplanScheduleResult,
) -> None:
    expected = tuple(sorted(_fixed_snapshot(block) for block in fixed_blocks))
    actual = tuple(
        sorted(_result_fixed_snapshot(block) for block in solve_result.fixed_blocks)
    )
    if expected != actual:
        raise OutputMappingError(
            "solve_result.fixed_blocks does not match the authoritative fixed_blocks input"
        )
    if solve_result.fixed_block_count != len(fixed_blocks):
        raise OutputMappingError(
            "solve_result.fixed_block_count does not match fixed_blocks"
        )


def _validate_selected_candidate(
    selected: ResourceScheduledCandidate,
    candidate: ShadowBlockCandidate,
    *,
    time_grid: SolverTimeGrid,
    horizon_slots: int,
) -> None:
    authoritative_fields = (
        ("section_id", selected.section_id, candidate.section_id),
        ("task_ids", selected.task_ids, candidate.task_ids),
        ("reserved_slots", selected.reserved_slots, candidate.reserved_slots),
        (
            "reserved_duration_min",
            selected.reserved_duration_min,
            candidate.reserved_duration_min,
        ),
        ("block_types", selected.block_types, candidate.block_types),
    )
    for name, actual, expected in authoritative_fields:
        if actual != expected:
            raise OutputMappingError(
                f"selected candidate {selected.candidate_id!r} has inconsistent {name}"
            )
    if selected.end_slot - selected.start_slot != selected.reserved_slots:
        raise OutputMappingError(
            f"selected candidate {selected.candidate_id!r} has an inconsistent slot duration"
        )
    effective_start = max(candidate.window_start_slot, 0)
    effective_end = min(candidate.window_end_slot, horizon_slots)
    if (
        not candidate.window_feasible
        or effective_end - effective_start < candidate.reserved_slots
        or selected.start_slot < effective_start
        or selected.end_slot > effective_end
    ):
        raise OutputMappingError(
            f"selected candidate {selected.candidate_id!r} is outside its usable window"
        )
    if len(selected.resource_ids) != len(set(selected.resource_ids)):
        raise OutputMappingError(
            f"selected candidate {selected.candidate_id!r} has duplicate resource IDs"
        )
    if selected.reserved_duration_min != time_grid.slots_to_duration_minutes(
        selected.reserved_slots
    ):
        raise OutputMappingError(
            f"selected candidate {selected.candidate_id!r} has an inconsistent reserved duration"
        )


def _map_movable_blocks(
    *,
    candidates_by_id: dict[str, ShadowBlockCandidate],
    solve_result: ReplanScheduleResult,
    task_ids: frozenset[str],
    fixed_task_ids: frozenset[str],
    fixed_block_ids: frozenset[str],
    time_grid: SolverTimeGrid,
    horizon_slots: int,
) -> tuple[PlanningOutputBlock, ...]:
    mapped: list[PlanningOutputBlock] = []
    selected_candidate_ids: set[str] = set()
    selected_task_ids: set[str] = set()
    generated_block_ids: set[str] = set()

    for index, selected in enumerate(solve_result.selected_candidates):
        if not isinstance(selected, ResourceScheduledCandidate):
            raise TypeError(
                "solve_result.selected_candidates"
                f"[{index}] must be a ResourceScheduledCandidate"
            )
        if selected.candidate_id in selected_candidate_ids:
            raise OutputMappingError("selected candidate IDs must be unique")
        selected_candidate_ids.add(selected.candidate_id)
        candidate = candidates_by_id.get(selected.candidate_id)
        if candidate is None:
            raise OutputMappingError(
                f"selected candidate {selected.candidate_id!r} is absent from candidates"
            )
        _validate_selected_candidate(
            selected,
            candidate,
            time_grid=time_grid,
            horizon_slots=horizon_slots,
        )
        unknown_task_ids = set(selected.task_ids) - task_ids
        if unknown_task_ids:
            raise OutputMappingError(
                f"selected candidate {selected.candidate_id!r} references unknown task ID "
                f"{min(unknown_task_ids)!r}"
            )
        duplicate_selected_task_ids = selected_task_ids.intersection(selected.task_ids)
        if duplicate_selected_task_ids:
            raise OutputMappingError(
                f"task ID {min(duplicate_selected_task_ids)!r} is selected more than once"
            )
        duplicated_fixed_task_ids = fixed_task_ids.intersection(selected.task_ids)
        if duplicated_fixed_task_ids:
            raise OutputMappingError(
                f"fixed task ID {min(duplicated_fixed_task_ids)!r} is selected again"
            )
        selected_task_ids.update(selected.task_ids)

        block_id = f"{MOVABLE_BLOCK_ID_PREFIX}{selected.candidate_id}"
        if block_id in fixed_block_ids:
            raise OutputMappingError(
                f"generated movable block ID {block_id!r} collides with a fixed block ID"
            )
        if block_id in generated_block_ids:
            raise OutputMappingError(
                f"generated movable block ID {block_id!r} is not unique"
            )
        generated_block_ids.add(block_id)
        mapped.append(
            PlanningOutputBlock(
                block_id=block_id,
                source=OutputBlockSource.MOVABLE,
                section_id=selected.section_id,
                start_time=time_grid.slot_to_datetime(selected.start_slot),
                end_time=time_grid.slot_to_datetime(selected.end_slot),
                task_ids=selected.task_ids,
                block_types=selected.block_types,
                resource_ids=selected.resource_ids,
                reserved_duration_min=selected.reserved_duration_min,
            )
        )

    if solve_result.selected_block_count != len(mapped):
        raise OutputMappingError(
            "solve_result.selected_block_count does not match selected_candidates"
        )
    if solve_result.scheduled_task_count != len(selected_task_ids):
        raise OutputMappingError(
            "solve_result.scheduled_task_count does not match selected task IDs"
        )
    if solve_result.solver_status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE):
        if mapped:
            raise OutputMappingError(
                "a non-success solver result must not contain selected movable candidates"
            )
    return tuple(mapped)


def _map_fixed_blocks(
    fixed_blocks: tuple[FixedBlock, ...],
) -> tuple[PlanningOutputBlock, ...]:
    return tuple(
        PlanningOutputBlock(
            block_id=block.block_id,
            source=OutputBlockSource.FIXED,
            section_id=block.section_id,
            start_time=block.start_time,
            end_time=block.end_time,
            task_ids=tuple(block.task_ids),
            block_types=tuple(block.block_types),
            resource_ids=tuple(block.resource_ids),
            reserved_duration_min=None,
        )
        for block in fixed_blocks
    )


def _candidate_is_structurally_usable(
    candidate: ShadowBlockCandidate,
    horizon_slots: int,
) -> bool:
    effective_start_slot = max(candidate.window_start_slot, 0)
    effective_end_slot = min(candidate.window_end_slot, horizon_slots)
    return (
        candidate.window_feasible
        and effective_end_slot - effective_start_slot >= candidate.reserved_slots
    )


def _tower_wagon_demand(
    candidate: ShadowBlockCandidate,
    tasks_by_id: dict[str, PlanningTask],
) -> int:
    return sum(
        tasks_by_id[task_id].tower_wagon_required
        for task_id in candidate.task_ids
    )


def _unscheduled_reason(
    *,
    task_id: str,
    candidates: tuple[ShadowBlockCandidate, ...],
    tasks_by_id: dict[str, PlanningTask],
    horizon_slots: int,
    tower_wagon_capacity: int,
    solver_status: SolverStatus,
) -> UnscheduledReason:
    if solver_status is SolverStatus.INFEASIBLE:
        return UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS

    alternatives = tuple(
        candidate for candidate in candidates if task_id in candidate.task_ids
    )
    if not alternatives:
        return UnscheduledReason.NO_CANDIDATE
    usable = tuple(
        candidate
        for candidate in alternatives
        if _candidate_is_structurally_usable(candidate, horizon_slots)
    )
    if not usable:
        return UnscheduledReason.NO_USABLE_WINDOW
    if all(
        _tower_wagon_demand(candidate, tasks_by_id) > tower_wagon_capacity
        for candidate in usable
    ):
        return UnscheduledReason.INSUFFICIENT_TOWER_WAGON_CAPACITY
    return UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS


def _build_warnings(
    *,
    blocks: tuple[PlanningOutputBlock, ...],
    strategy: PlanningStrategy,
    solver_status: SolverStatus,
    available_resources: tuple[AvailableResource, ...],
) -> tuple[str, ...]:
    warnings: list[str] = []
    if any(block.source is OutputBlockSource.MOVABLE for block in blocks):
        warnings.extend((TRAIN_IMPACT_WARNING, UTILIZATION_WARNING))
    if any(block.resource_ids for block in blocks):
        warnings.append(RESOURCE_TRAVEL_WARNING)
    if available_resources:
        warnings.append(AVAILABILITY_PROBABILITY_WARNING)
    if strategy is PlanningStrategy.MAX_TRAIN_AVAILABILITY:
        warnings.append(TRAIN_AVAILABILITY_PROXY_WARNING)
    if solver_status is SolverStatus.FEASIBLE:
        warnings.append(FEASIBLE_STATUS_WARNING)
    elif solver_status is SolverStatus.INFEASIBLE:
        warnings.append(INFEASIBLE_STATUS_WARNING)
    elif solver_status is SolverStatus.MODEL_INVALID:
        warnings.append(MODEL_INVALID_STATUS_WARNING)
    elif solver_status is SolverStatus.UNKNOWN:
        warnings.append(UNKNOWN_STATUS_WARNING)
    return tuple(warnings)


def _contract_blockers(
    blocks: tuple[PlanningOutputBlock, ...],
) -> tuple[str, ...]:
    blockers: list[str] = []
    fixed_blocks = tuple(
        block for block in blocks if block.source is OutputBlockSource.FIXED
    )
    if fixed_blocks:
        blockers.append(FIXED_RESERVED_DURATION_CONTRACT_BLOCKER)
    if any(not block.task_ids for block in fixed_blocks):
        blockers.append(FIXED_TASK_IDS_CONTRACT_BLOCKER)
    return tuple(blockers)


def build_planning_output(
    *,
    tasks: Sequence[PlanningTask],
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    strategy: PlanningStrategy,
    solve_result: ReplanScheduleResult,
    fixed_blocks: Sequence[FixedBlock] = (),
    available_resources: Sequence[AvailableResource] = (),
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
    solver_time_ms: int,
    solver_version: str = CP_SAT_SOLVER_VERSION,
) -> PlanningOutput:
    """Map an existing CP-9 result without solving or inventing KPI semantics.

    This richer immutable representation keeps fixed blocks for inspection.
    Fixed-block blockers describe why those authoritative inputs must not be
    naively reconstructed as public ``ScheduledBlock`` records.
    """

    if not isinstance(time_grid, SolverTimeGrid):
        raise TypeError("time_grid must be a SolverTimeGrid")
    if not isinstance(horizon_end, datetime):
        raise TypeError("horizon_end must be a datetime")
    if horizon_end.tzinfo is None or horizon_end.utcoffset() is None:
        raise ValueError("horizon_end must be timezone-aware")
    horizon_slots = time_grid.complete_horizon_slots(horizon_end)
    if not isinstance(strategy, PlanningStrategy):
        raise TypeError("strategy must be a PlanningStrategy")
    if not isinstance(solve_result, ReplanScheduleResult):
        raise TypeError("solve_result must be a ReplanScheduleResult")
    if not isinstance(solve_result.solver_status, SolverStatus):
        raise TypeError("solve_result.solver_status must be a SolverStatus")
    if isinstance(solver_time_ms, bool) or not isinstance(solver_time_ms, int):
        raise TypeError("solver_time_ms must be an integer")
    if solver_time_ms < 0:
        raise ValueError("solver_time_ms must not be negative")
    if not isinstance(solver_version, str):
        raise TypeError("solver_version must be a string")
    if not solver_version.strip():
        raise ValueError("solver_version must be a non-empty string")

    canonical_tasks = _canonical_tasks(tasks)
    canonical_candidates = _canonical_candidates(candidates)
    canonical_fixed_blocks = _canonical_fixed_blocks(fixed_blocks)
    canonical_resources = _canonical_resources(available_resources)
    _validate_traffic(train_movements, TrainMovement, "train_movements")
    _validate_traffic(freight_forecasts, FreightForecast, "freight_forecasts")
    _validate_fixed_result(canonical_fixed_blocks, solve_result)

    tasks_by_id = {task.task_id: task for task in canonical_tasks}
    for candidate in canonical_candidates:
        unknown_task_ids = set(candidate.task_ids) - tasks_by_id.keys()
        if unknown_task_ids:
            raise OutputMappingError(
                f"candidate {candidate.candidate_id!r} references unknown task ID "
                f"{min(unknown_task_ids)!r}"
            )
    candidates_by_id = {
        candidate.candidate_id: candidate for candidate in canonical_candidates
    }
    fixed_task_ids = frozenset(
        task_id
        for block in canonical_fixed_blocks
        for task_id in block.task_ids
    )
    fixed_block_ids = frozenset(
        block.block_id for block in canonical_fixed_blocks
    )
    movable_blocks = _map_movable_blocks(
        candidates_by_id=candidates_by_id,
        solve_result=solve_result,
        task_ids=frozenset(tasks_by_id),
        fixed_task_ids=fixed_task_ids,
        fixed_block_ids=fixed_block_ids,
        time_grid=time_grid,
        horizon_slots=horizon_slots,
    )
    fixed_output_blocks = _map_fixed_blocks(canonical_fixed_blocks)
    blocks = tuple(
        sorted(
            fixed_output_blocks + movable_blocks,
            key=lambda block: (
                block.start_time.astimezone(timezone.utc),
                block.section_id,
                block.block_id,
            ),
        )
    )

    selected_task_ids = frozenset(
        task_id
        for block in movable_blocks
        for task_id in block.task_ids
    )
    unscheduled_task_ids = tuple(
        task_id
        for task_id in sorted(tasks_by_id)
        if task_id not in selected_task_ids and task_id not in fixed_task_ids
    )
    tower_wagon_capacity = sum(
        resource.resource_type == TOWER_WAGON_RESOURCE_TYPE
        for resource in canonical_resources
    )
    unscheduled_tasks = tuple(
        PlanningOutputUnscheduledTask(
            task_id=task_id,
            reason=_unscheduled_reason(
                task_id=task_id,
                candidates=canonical_candidates,
                tasks_by_id=tasks_by_id,
                horizon_slots=horizon_slots,
                tower_wagon_capacity=tower_wagon_capacity,
                solver_status=solve_result.solver_status,
            ),
        )
        for task_id in unscheduled_task_ids
    )
    warnings = _build_warnings(
        blocks=blocks,
        strategy=strategy,
        solver_status=solve_result.solver_status,
        available_resources=canonical_resources,
    )
    return PlanningOutput(
        solver_status=solve_result.solver_status,
        solver_time_ms=solver_time_ms,
        strategy=strategy,
        blocks=blocks,
        unscheduled_tasks=unscheduled_tasks,
        warnings=warnings,
        solver_version=solver_version,
        planning_response_blockers=_contract_blockers(blocks),
        objective_value=solve_result.objective_value,
        best_bound=solve_result.best_bound,
        relative_gap=solve_result.relative_gap,
    )


def build_planning_response(
    *,
    tasks: Sequence[PlanningTask],
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    strategy: PlanningStrategy,
    solve_result: ReplanScheduleResult,
    fixed_blocks: Sequence[FixedBlock] = (),
    available_resources: Sequence[AvailableResource] = (),
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
    solver_time_ms: int,
    solver_version: str = CP_SAT_SOLVER_VERSION,
) -> PlanningResponse:
    """Build the public movable-only optimizer response from a solved result."""

    output = build_planning_output(
        tasks=tasks,
        candidates=candidates,
        time_grid=time_grid,
        horizon_end=horizon_end,
        strategy=strategy,
        solve_result=solve_result,
        fixed_blocks=fixed_blocks,
        available_resources=available_resources,
        train_movements=train_movements,
        freight_forecasts=freight_forecasts,
        solver_time_ms=solver_time_ms,
        solver_version=solver_version,
    )
    movable_blocks: list[ScheduledBlock] = []
    for block in output.blocks:
        if block.source is not OutputBlockSource.MOVABLE:
            continue
        if block.reserved_duration_min is None:
            raise OutputMappingError(
                f"movable block {block.block_id!r} has no reserved duration"
            )
        movable_blocks.append(
            ScheduledBlock(
                block_id=block.block_id,
                section_id=block.section_id,
                start_time=block.start_time,
                end_time=block.end_time,
                task_ids=list(block.task_ids),
                block_types=list(block.block_types),
                resource_ids=list(block.resource_ids),
                reserved_duration_min=block.reserved_duration_min,
                utilization_pct=None,
                affected_train_minutes=None,
            )
        )

    return PlanningResponse(
        solver_status=output.solver_status,
        solver_time_ms=output.solver_time_ms,
        blocks=movable_blocks,
        unscheduled_tasks=[
            UnscheduledTask(task_id=task.task_id, reason=task.reason.value)
            for task in output.unscheduled_tasks
        ],
        warnings=list(output.warnings),
        solver_version=output.solver_version,
        objective_value=output.objective_value,
        best_bound=output.best_bound,
        relative_gap=output.relative_gap,
    )
