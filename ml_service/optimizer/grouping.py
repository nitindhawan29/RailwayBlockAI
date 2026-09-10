from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from itertools import combinations
from urllib.parse import quote

from .buffer import DurationReservation, calculate_duration_reservation
from .schemas import CandidateWindow, PlanningTask
from .time_utils import SlotInterval, SolverTimeGrid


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
    estimated_trains_affected: int = 0
    traffic_load_score: float = 0.0


def _candidate_id(
    section_id: str,
    task_ids: tuple[str, ...],
    window_key: str | None = None,
) -> str:
    components = (section_id, *task_ids, *((window_key,) if window_key else ()))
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

    block_types = ["TRAFFIC"] if any(
        task.traffic_block_required for task in tasks
    ) else []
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
    candidate_window: CandidateWindow | None = None,
    window_key: str | None = None,
) -> ShadowBlockCandidate | None:
    canonical_tasks = tuple(sorted(tasks, key=lambda task: task.task_id))
    common_window = _common_window(canonical_tasks)
    if common_window is None:
        return None

    earliest_start, latest_finish = common_window
    if candidate_window is not None:
        earliest_start = max(
            earliest_start,
            candidate_window.start_time,
            key=lambda value: value.astimezone(timezone.utc),
        )
        latest_finish = min(
            latest_finish,
            candidate_window.end_time,
            key=lambda value: value.astimezone(timezone.utc),
        )
        if latest_finish.astimezone(timezone.utc) <= earliest_start.astimezone(
            timezone.utc
        ):
            return None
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
        candidate_id=_candidate_id(
            canonical_tasks[0].section_id,
            task_ids,
            window_key,
        ),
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
        estimated_trains_affected=(
            candidate_window.estimated_trains_affected
            if candidate_window is not None
            else 0
        ),
        traffic_load_score=(
            candidate_window.traffic_load_score
            if candidate_window is not None
            else 0.0
        ),
    )


def generate_shadow_block_candidates(
    tasks: Sequence[PlanningTask],
    time_grid: SolverTimeGrid,
    candidate_windows: Sequence[CandidateWindow] = (),
) -> tuple[ShadowBlockCandidate, ...]:
    """Generate deterministic singleton and conservative cross-department options."""

    if not isinstance(time_grid, SolverTimeGrid):
        raise TypeError("time_grid must be a SolverTimeGrid")
    if isinstance(tasks, (str, bytes)) or not isinstance(tasks, Sequence):
        raise TypeError("tasks must be a sequence of PlanningTask objects")

    for index, task in enumerate(tasks):
        if not isinstance(task, PlanningTask):
            raise TypeError(f"tasks[{index}] must be a PlanningTask")
    if isinstance(candidate_windows, (str, bytes)) or not isinstance(
        candidate_windows, Sequence
    ):
        raise TypeError("candidate_windows must be a sequence of CandidateWindow objects")
    for index, window in enumerate(candidate_windows):
        if not isinstance(window, CandidateWindow):
            raise TypeError(
                f"candidate_windows[{index}] must be a CandidateWindow"
            )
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
    windows_by_section: dict[str, list[tuple[int, CandidateWindow]]] = defaultdict(list)
    for index, window in enumerate(candidate_windows):
        windows_by_section[window.section_id].append((index, window))

    def build_options(
        selected_tasks: tuple[PlanningTask, ...],
        *,
        require_feasible_window: bool,
    ) -> tuple[ShadowBlockCandidate, ...]:
        section_id = selected_tasks[0].section_id
        windows = windows_by_section.get(section_id)
        if not windows:
            candidate = _build_candidate(
                selected_tasks,
                reservations,
                time_grid,
                require_feasible_window=require_feasible_window,
            )
            return (candidate,) if candidate is not None else ()
        options: list[ShadowBlockCandidate] = []
        for index, window in windows:
            candidate = _build_candidate(
                selected_tasks,
                reservations,
                time_grid,
                require_feasible_window=True,
                candidate_window=window,
                window_key=f"W{index}",
            )
            if candidate is not None:
                options.append(candidate)
        return tuple(options)

    candidates: list[ShadowBlockCandidate] = []
    for section_id in sorted(tasks_by_section):
        section_tasks = tuple(
            sorted(tasks_by_section[section_id], key=lambda task: task.task_id)
        )

        for task in section_tasks:
            options = build_options(
                (task,),
                require_feasible_window=False,
            )
            if not options and not windows_by_section.get(section_id):
                raise ValueError(f"task {task.task_id!r} has an invalid time window")
            candidates.extend(options)

        for group_size in (2, 3):
            for selected_tasks in combinations(section_tasks, group_size):
                departments = tuple(task.department for task in selected_tasks)
                if len(departments) != len(set(departments)):
                    continue
                options = build_options(
                    selected_tasks,
                    require_feasible_window=True,
                )
                candidates.extend(options)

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
