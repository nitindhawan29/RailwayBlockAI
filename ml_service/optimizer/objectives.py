from __future__ import annotations

from collections.abc import Callable, Mapping
from decimal import Decimal, ROUND_HALF_UP

from .grouping import ShadowBlockCandidate
from .schemas import PlanningTask


OBJECTIVE_SCORE_SCALE = 1000
_OBJECTIVE_SCORE_SCALE_DECIMAL = Decimal(OBJECTIVE_SCORE_SCALE)
TRAIN_COUNT_PENALTY_UNITS = 100_000
TRAFFIC_LOAD_PENALTY_SCALE = 1_000


def _require_task(task: PlanningTask) -> None:
    if not isinstance(task, PlanningTask):
        raise TypeError("task must be a PlanningTask")


def _scaled_score_units(score: Decimal) -> int:
    return int(
        (score * _OBJECTIVE_SCORE_SCALE_DECIMAL).to_integral_value(
            rounding=ROUND_HALF_UP
        )
    )


def balanced_task_score_units(task: PlanningTask) -> int:
    """Return deterministic integer units for ``10 * priorityScore``."""

    _require_task(task)
    score = Decimal("10") * Decimal(str(task.priority_score))
    return _scaled_score_units(score)


def critical_task_score_units(task: PlanningTask) -> int:
    """Return deterministic units for ``priorityScore + 100 * failureRisk``."""

    _require_task(task)
    score = Decimal(str(task.priority_score)) + (
        Decimal("100") * Decimal(str(task.failure_risk))
    )
    return _scaled_score_units(score)


def _candidate_score_units(
    candidate: ShadowBlockCandidate,
    task_lookup: Mapping[str, PlanningTask],
    task_score: Callable[[PlanningTask], int],
) -> int:
    if not isinstance(candidate, ShadowBlockCandidate):
        raise TypeError("candidate must be a ShadowBlockCandidate")

    score = 0
    for task_id in candidate.task_ids:
        if task_id not in task_lookup:
            raise ValueError(
                f"candidate {candidate.candidate_id!r} references unknown task ID "
                f"{task_id!r}"
            )
        score += task_score(task_lookup[task_id])
    return score


def candidate_balanced_score_units(
    candidate: ShadowBlockCandidate,
    task_lookup: Mapping[str, PlanningTask],
) -> int:
    """Sum BALANCED score units for every task represented by a candidate."""

    return _candidate_score_units(candidate, task_lookup, balanced_task_score_units)


def candidate_critical_score_units(
    candidate: ShadowBlockCandidate,
    task_lookup: Mapping[str, PlanningTask],
) -> int:
    """Sum CRITICAL_FIRST score units for every represented task."""

    return _candidate_score_units(candidate, task_lookup, critical_task_score_units)


def candidate_traffic_penalty_units(candidate: ShadowBlockCandidate) -> int:
    """Return the optimizer-owned traffic cost for a corridor candidate."""

    if not isinstance(candidate, ShadowBlockCandidate):
        raise TypeError("candidate must be a ShadowBlockCandidate")
    train_penalty = candidate.estimated_trains_affected * TRAIN_COUNT_PENALTY_UNITS
    load_penalty = int(
        (Decimal(str(candidate.traffic_load_score)) * TRAFFIC_LOAD_PENALTY_SCALE)
        .to_integral_value(rounding=ROUND_HALF_UP)
    )
    return train_penalty + load_penalty
