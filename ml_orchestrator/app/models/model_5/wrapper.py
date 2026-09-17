"""
app/models/model_5/wrapper.py — Model 5: Resource Utilization / Sizing.

Responsibility: For each resource, predict the optimal utilization rate and
whether crew sizing is adequate for the assigned tasks.

Outputs:
  - utilization_score (0.0–1.0): predicted fraction of resource capacity used
  - recommended_units: how many units of this resource to assign
  - adequacy_flag: True if the resource is sufficient, False if shortage risk

Used by CP-SAT as a soft constraint and by the aggregator to emit
RESOURCE_SHORTAGE warnings.

ML CONFIRMATION REQUIRED: Section 27.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

from app.api.schemas.common import ComponentStatus

logger = logging.getLogger(__name__)


# ── Internal DTOs ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Model5Input:
    resource_id: str
    resource_type: str         # MAINTENANCE_CREW / TAMPING_MACHINE / BCM / TOWER_WAGON
    capacity: int
    status: str                # AVAILABLE / IN_USE / UNDER_MAINTENANCE / OUT_OF_SERVICE
    skills: List[str]
    requested_crew_size: Optional[int]   # from assigned task
    task_duration_min: int
    task_defect_severity: str


@dataclass(frozen=True)
class Model5Output:
    resource_id: str
    utilization_score: float      # 0.0–1.0
    recommended_units: int        # >= 1
    adequacy_flag: bool           # True = sufficient
    shortage_probability: float   # 0.0–1.0


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


_SEVERITY_CREW_FACTOR = {
    "LOW": 0.8,
    "MEDIUM": 1.0,
    "HIGH": 1.2,
    "CRITICAL": 1.5,
}


class Model5Wrapper:
    """
    Adapter for Model 5 — Resource Utilization / Sizing.
    """

    MODEL_NAME = "MODEL_5"
    VERSION = "heuristic-v1"

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._model_path = model_path
        self._loaded = False

    def load(self) -> None:
        if self._model_path and self._model_path.exists():
            logger.info("MODEL_5 loading artifact from %s", self._model_path)
            self.VERSION = f"artifact:{self._model_path.name}"
        else:
            logger.info("MODEL_5 using heuristic fallback")
        self._loaded = True

    def predict(self, inputs: List[Model5Input]) -> List[Model5Output]:
        if not self._loaded:
            raise RuntimeError("Model5Wrapper.load() must be called before predict()")
        return [self._size(inp) for inp in inputs]

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )

    def _size(self, inp: Model5Input) -> Model5Output:
        severity_factor = _SEVERITY_CREW_FACTOR.get(inp.task_defect_severity, 1.0)
        requested = inp.requested_crew_size or 1
        recommended = max(1, int(requested * severity_factor))
        recommended = min(recommended, inp.capacity)

        utilization = min(recommended / inp.capacity, 1.0) if inp.capacity > 0 else 1.0
        shortage = max(0.0, (requested * severity_factor - inp.capacity) / max(inp.capacity, 1))
        adequate = shortage <= 0.0

        return Model5Output(
            resource_id=inp.resource_id,
            utilization_score=utilization,
            recommended_units=recommended,
            adequacy_flag=adequate,
            shortage_probability=min(shortage, 1.0),
        )
