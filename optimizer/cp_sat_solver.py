from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone

from ortools.sat.python import cp_model

from optimizer.grouping import ShadowBlockCandidate
from optimizer.schemas import FreightForecast, SolverStatus, TrainMovement
from optimizer.time_utils import SolverTimeGrid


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


def _empty_result(status: SolverStatus = SolverStatus.OPTIMAL) -> BasicScheduleResult:
    return BasicScheduleResult(
        solver_status=status,
        selected_candidates=(),
        scheduled_task_count=0,
        selected_block_count=0,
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

    return _solve_schedule(
        candidates,
        time_grid,
        horizon_end,
        train_movements=(),
        freight_forecasts=(),
    )


def solve_traffic_protected_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    train_movements: Sequence[TrainMovement] = (),
    freight_forecasts: Sequence[FreightForecast] = (),
) -> BasicScheduleResult:
    """Schedule maintenance without same-section passenger or freight overlap."""

    return _solve_schedule(
        candidates,
        time_grid,
        horizon_end,
        train_movements=train_movements,
        freight_forecasts=freight_forecasts,
    )


def _solve_schedule(
    candidates: Sequence[ShadowBlockCandidate],
    time_grid: SolverTimeGrid,
    horizon_end: datetime,
    *,
    train_movements: Sequence[TrainMovement],
    freight_forecasts: Sequence[FreightForecast],
) -> BasicScheduleResult:
    canonical_candidates = _validate_inputs(candidates, time_grid, horizon_end)
    traffic_records = _canonical_traffic_records(
        train_movements,
        freight_forecasts,
    )
    horizon_slots = time_grid.complete_horizon_slots(horizon_end)
    occupancies = _traffic_occupancies(traffic_records, time_grid, horizon_slots)
    if not canonical_candidates:
        return _empty_result()

    model = cp_model.CpModel()
    variables: list[_CandidateVariables] = []

    for index, candidate in enumerate(canonical_candidates):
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

    if not variables:
        return _empty_result()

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
    for section_id in sorted(intervals_by_section):
        model.add_no_overlap(intervals_by_section[section_id])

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
        for traffic_interval in traffic_intervals_by_section.get(
            candidate_variables.candidate.section_id,
            (),
        ):
            model.add_no_overlap([candidate_variables.interval, traffic_interval])

    task_weight = len(variables) + 1
    scheduled_task_count = sum(
        len(item.candidate.task_ids) * item.selected for item in variables
    )
    selected_block_count = sum(item.selected for item in variables)
    model.maximize(task_weight * scheduled_task_count - selected_block_count)

    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    status = solver.solve(model)
    solver_status = map_cp_sat_status(status)
    if solver_status not in (SolverStatus.OPTIMAL, SolverStatus.FEASIBLE):
        return _empty_result(solver_status)

    selected_candidates = tuple(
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
                for item in variables
                if solver.value(item.selected)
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
        for candidate in selected_candidates
        for task_id in candidate.task_ids
    }
    return BasicScheduleResult(
        solver_status=solver_status,
        selected_candidates=selected_candidates,
        scheduled_task_count=len(unique_task_ids),
        selected_block_count=len(selected_candidates),
    )
