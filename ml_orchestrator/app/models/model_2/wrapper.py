"""
app/models/model_2/wrapper.py — Model 2: Block Duration / Overrun Estimator.

Responsibility: Predict the actual block duration required for each task,
potentially adjusting upward from requestedDurationMin based on:
  - Asset condition and historical overrun patterns
  - Crew size relative to work scope
  - Time-of-day / environmental factors (heuristic proxy)

Output feeds the CP-SAT time-window constraint as `adjustedDurationMin`.

ML CONFIRMATION REQUIRED: Exact feature contracts, model semantics per Section 27.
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
class Model2Input:
    task_id: str
    requested_duration_min: int       # requestedDurationMin from input
    requested_crew_size: Optional[int]
    defect_severity: str              # LOW / MEDIUM / HIGH / CRITICAL
    condition: Optional[str]          # GOOD / FAIR / POOR / CRITICAL
    historical_overrun_rate: float    # 0.0–1.0 derived from historicalBlocks
    historical_avg_overrun_min: float # average extra minutes historically
    machine_required: Optional[str]


@dataclass(frozen=True)
class Model2Output:
    task_id: str
    adjusted_duration_min: int    # >= requestedDurationMin
    overrun_probability: float    # 0.0–1.0; used in warnings
    confidence: float             # 0.0–1.0; model confidence


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


# ── Severity overrun multipliers ──────────────────────────────────────────────

_SEVERITY_OVERRUN = {
    "LOW": 0.0,
    "MEDIUM": 0.05,
    "HIGH": 0.12,
    "CRITICAL": 0.20,
}

_CONDITION_OVERRUN = {
    "GOOD": 0.0,
    "FAIR": 0.05,
    "POOR": 0.15,
    "CRITICAL": 0.25,
}


class Model2Wrapper:
    """
    Adapter for Model 2 — Block Duration / Overrun Estimator.

    Adjusts requestedDurationMin upward based on risk signals so the
    CP-SAT solver allocates sufficient time for each task.
    """

    MODEL_NAME = "MODEL_2"
    VERSION = "heuristic-v1"

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._model_path = model_path
        self._loaded = False

    def load(self) -> None:
        if self._model_path and self._model_path.exists():
            logger.info("MODEL_2 loading artifact from %s", self._model_path)
            self.VERSION = f"artifact:{self._model_path.name}"
        else:
            logger.info("MODEL_2 using heuristic fallback")
        self._loaded = True

    def predict(self, inputs: List[Model2Input]) -> List[Model2Output]:
        if not self._loaded:
            raise RuntimeError("Model2Wrapper.load() must be called before predict()")
        return [self._estimate(inp) for inp in inputs]

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )

    def _estimate(self, inp: Model2Input) -> Model2Output:
        overrun_factor = 0.0
        overrun_factor += _SEVERITY_OVERRUN.get(inp.defect_severity, 0.10)
        overrun_factor += _CONDITION_OVERRUN.get(inp.condition or "GOOD", 0.05)
        # Historical data dominates when available
        if inp.historical_overrun_rate > 0:
            overrun_factor = overrun_factor * 0.3 + inp.historical_overrun_rate * 0.7

        extra_min = int(
            inp.historical_avg_overrun_min * inp.historical_overrun_rate
            + inp.requested_duration_min * overrun_factor
        )
        adjusted = inp.requested_duration_min + max(extra_min, 0)
        overrun_prob = min(overrun_factor, 1.0)

        return Model2Output(
            task_id=inp.task_id,
            adjusted_duration_min=adjusted,
            overrun_probability=overrun_prob,
            confidence=0.70 if inp.historical_overrun_rate > 0 else 0.50,
        )
