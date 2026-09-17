"""
app/models/model_6/wrapper.py — Model 6: Operational Conflict / Risk Penalty.

Responsibility: Compute pairwise conflict/risk penalty scores between tasks
scheduled in the same section or overlapping windows.

Used by the CP-SAT objective to penalize schedules that place conflicting
tasks too close together (e.g., ST disconnection while TRD power block is
active on the same section).

Outputs:
  - conflict_pairs: list of (task_id_a, task_id_b, penalty_score)

The CP-SAT model uses penalty_score as a coefficient in the no-overlap or
soft-constraint objective.

ML CONFIRMATION REQUIRED: Section 27.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.api.schemas.common import ComponentStatus

logger = logging.getLogger(__name__)


# ── Internal DTOs ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Model6TaskSpec:
    task_id: str
    section_id: int
    department: str
    traffic_block_required: bool
    disconnection_required: bool
    power_block_required: bool
    tower_wagon_required: bool
    defect_severity: str
    risk_score: float      # from Model 1 output


@dataclass(frozen=True)
class ConflictPair:
    task_id_a: str
    task_id_b: str
    penalty_score: float     # 0.0–1.0; higher = stronger conflict


@dataclass
class Model6Output:
    conflict_pairs: List[ConflictPair] = field(default_factory=list)
    # Also provide a per-task total penalty for single-task scheduling cost
    per_task_penalty: Dict[str, float] = field(default_factory=dict)


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


# ── Conflict rules ─────────────────────────────────────────────────────────────
# Tasks on the same section with conflicting requirements accumulate a penalty.

def _requirement_conflict(a: Model6TaskSpec, b: Model6TaskSpec) -> float:
    """Return conflict penalty [0,1] between two tasks on the same section."""
    if a.section_id != b.section_id:
        return 0.0
    penalty = 0.0
    # Simultaneous power + ST work is high conflict
    if a.power_block_required and b.disconnection_required:
        penalty += 0.4
    if b.power_block_required and a.disconnection_required:
        penalty += 0.4
    # Both need traffic block — must be merged or serialized
    if a.traffic_block_required and b.traffic_block_required:
        penalty += 0.2
    # CRITICAL severity escalates any conflict
    if "CRITICAL" in (a.defect_severity, b.defect_severity):
        penalty = min(penalty * 1.5, 1.0)
    # Tower wagon blocking OHE access
    if a.tower_wagon_required and b.power_block_required:
        penalty += 0.3
    return min(penalty, 1.0)


class Model6Wrapper:
    """
    Adapter for Model 6 — Operational Conflict / Risk Penalty.
    """

    MODEL_NAME = "MODEL_6"
    VERSION = "heuristic-v1"

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._model_path = model_path
        self._loaded = False

    def load(self) -> None:
        if self._model_path and self._model_path.exists():
            logger.info("MODEL_6 loading artifact from %s", self._model_path)
            self.VERSION = f"artifact:{self._model_path.name}"
        else:
            logger.info("MODEL_6 using heuristic fallback")
        self._loaded = True

    def predict(self, tasks: List[Model6TaskSpec]) -> Model6Output:
        if not self._loaded:
            raise RuntimeError("Model6Wrapper.load() must be called before predict()")

        pairs: List[ConflictPair] = []
        per_task: Dict[str, float] = {t.task_id: 0.0 for t in tasks}

        for i, task_a in enumerate(tasks):
            for task_b in tasks[i + 1:]:
                penalty = _requirement_conflict(task_a, task_b)
                if penalty > 0:
                    pairs.append(ConflictPair(
                        task_id_a=task_a.task_id,
                        task_id_b=task_b.task_id,
                        penalty_score=penalty,
                    ))
                    per_task[task_a.task_id] = max(per_task[task_a.task_id], penalty)
                    per_task[task_b.task_id] = max(per_task[task_b.task_id], penalty)

        return Model6Output(conflict_pairs=pairs, per_task_penalty=per_task)

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )
