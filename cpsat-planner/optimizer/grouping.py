from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from itertools import combinations
from urllib.parse import quote

from optimizer.buffer import DurationReservation, calculate_duration_reservation
from optimizer.schemas import PlanningTask
from optimizer.time_utils import SlotInterval, SolverTimeGrid


@dataclass(frozen=True)
class ShadowBlockCandidate:
    """An internal, unscheduled maintenance candidate on a half-open slot window."""

    candidate_id: str
    section_id: str
    task_ids: tuple[str, ...]
    departments: tuple[str, ...]
    earliest_start: datetime
    latest_finish: datetime
    window_start_slot: int
    window_end_slot: int
    reserved_slots: int
    reserved_duration_min: int
    block_types: tuple[str, ...]
    window_feasible: bool


def _candidate_id(section_id: str, task_ids: tuple[str, ...]) -> str:
    components = (section_id, *task_ids)
    encoded = tuple(quote(component, safe="") for component in components)
    length_prefixed = tuple(f"{len(component)}:{component}" for component in encoded)
    return "CAND__" + "__".join(length_prefixed)


def _block_types(tasks: tuple[PlanningTask, ...]) -> tuple[str, ...]:
    requires_power = any(
        task.power_block_required or task.tower_wagon_required for task in tasks
    )
    requires_disconnection = any(
        task.disconnection_required or task.tower_wagon_required for task in tasks
    )

    block_types = ["TRAFFIC"]
    if requires_power:
        block_types.append("POWER")
    if requires_disconnection:
        block_types.append("DISCONNECTION")
    return tuple(block_types)


def _common_window(
    tasks: tuple[PlanningTask, ...],
) -> tuple[datetime, datetime] | None:
    earliest_start = max(
        (task.earliest_start for task in tasks),
        key=lambda value: value.astimezone(timezone.utc),
    )
    latest_finish = min(
        (task.latest_finish for task in tasks),
        key=lambda value: value.astimezone(timezone.utc),
    )
    if latest_finish.astimezone(timezone.utc) <= earliest_start.astimezone(
        timezone.utc
    ):
        return None
    return earliest_start, latest_finish


def _build_candidate(
    tasks: tuple[PlanningTask, ...],
    reservations: dict[str, DurationReservation],
    time_grid: SolverTimeGrid,
    *,
    require_feasible_window: bool,
) -> ShadowBlockCandidate | None:
    canonical_tasks = tuple(sorted(tasks, key=lambda task: task.task_id))
    common_window = _common_window(canonical_tasks)
    if common_window is None:
        return None

    earliest_start, latest_finish = common_window
    slot_window: SlotInterval = time_grid.feasible_window_to_slots(
        earliest_start,
        latest_finish,
    )
    reserved_slots = max(
        reservations[task.task_id].reserved_slots for task in canonical_tasks
    )
    window_feasible = slot_window.duration_slots >= reserved_slots
    if require_feasible_window and not window_feasible:
        return None

    task_ids = tuple(task.task_id for task in canonical_tasks)
    return ShadowBlockCandidate(
        candidate_id=_candidate_id(canonical_tasks[0].section_id, task_ids),
        section_id=canonical_tasks[0].section_id,
        task_ids=task_ids,
        departments=tuple(task.department for task in canonical_tasks),
        earliest_start=earliest_start,
        latest_finish=latest_finish,
        window_start_slot=slot_window.start_slot,
        window_end_slot=slot_window.end_slot,
        reserved_slots=reserved_slots,
        reserved_duration_min=time_grid.slots_to_duration_minutes(reserved_slots),
        block_types=_block_types(canonical_tasks),
        window_feasible=window_feasible,
    )


def generate_shadow_block_candidates(
    tasks: Sequence[PlanningTask],
    time_grid: SolverTimeGrid,
) -> tuple[ShadowBlockCandidate, ...]:
    """Generate deterministic singleton and conservative cross-department options."""

    if not isinstance(time_grid, SolverTimeGrid):
        raise TypeError("time_grid must be a SolverTimeGrid")
    if isinstance(tasks, (str, bytes)) or not isinstance(tasks, Sequence):
        raise TypeError("tasks must be a sequence of PlanningTask objects")

    for index, task in enumerate(tasks):
        if not isinstance(task, PlanningTask):
            raise TypeError(f"tasks[{index}] must be a PlanningTask")
    canonical_tasks = tuple(sorted(tasks, key=lambda task: task.task_id))

    task_ids = tuple(task.task_id for task in canonical_tasks)
    if len(task_ids) != len(set(task_ids)):
        raise ValueError("task IDs must be unique")
    if not canonical_tasks:
        return ()

    reservations = {
        task.task_id: calculate_duration_reservation(
            task.predicted_duration_min,
            task.overrun_probability,
            time_grid,
        )
        for task in canonical_tasks
    }

    tasks_by_section: dict[str, list[PlanningTask]] = defaultdict(list)
    for task in canonical_tasks:
        tasks_by_section[task.section_id].append(task)

    candidates: list[ShadowBlockCandidate] = []
    for section_id in sorted(tasks_by_section):
        section_tasks = tuple(
            sorted(tasks_by_section[section_id], key=lambda task: task.task_id)
        )

        for task in section_tasks:
            candidate = _build_candidate(
                (task,),
                reservations,
                time_grid,
                require_feasible_window=False,
            )
            if candidate is None:
                raise ValueError(f"task {task.task_id!r} has an invalid time window")
            candidates.append(candidate)

        for group_size in (2, 3):
            for selected_tasks in combinations(section_tasks, group_size):
                departments = tuple(task.department for task in selected_tasks)
                if len(departments) != len(set(departments)):
                    continue
                candidate = _build_candidate(
                    selected_tasks,
                    reservations,
                    time_grid,
                    require_feasible_window=True,
                )
                if candidate is not None:
                    candidates.append(candidate)

    return tuple(
        sorted(
            candidates,
            key=lambda candidate: (
                candidate.section_id,
                len(candidate.task_ids),
                candidate.task_ids,
            ),
        )
    )
