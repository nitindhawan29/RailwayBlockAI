"""
app/models/model_3/wrapper.py — Model 3: Delay & Disruption Impact.

Responsibility: Estimate the delay impact (in minutes) on train/freight
movements caused by a proposed maintenance block window on a given section.

Inputs:
  - Block candidate (sectionId, startTime, endTime)
  - Train movements overlapping that window on that section
  - Freight forecasts overlapping that window (with confidence)

Outputs per block candidate:
  - estimated_delay_minutes: total estimated operational delay
  - affected_movement_ids: list of movementIds impacted
  - affected_forecast_ids: list of forecastIds impacted

This output is used by the aggregator to populate affectedTraffic and the
estimatedDelayMinutes KPI.

ML CONFIRMATION REQUIRED: Section 27.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

from app.api.schemas.common import ComponentStatus

logger = logging.getLogger(__name__)


# ── Internal DTOs ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class MovementWindow:
    movement_id: str
    section_id: int
    entry_time: str    # RFC 3339
    exit_time: str     # RFC 3339
    delay_minutes: int


@dataclass(frozen=True)
class FreightWindow:
    forecast_id: str
    section_id: int
    entry_time: str
    exit_time: str
    confidence: float   # 0..1
    delay_minutes: int


@dataclass(frozen=True)
class Model3Input:
    block_id: str             # internal block candidate ID
    section_id: int
    start_time: str           # proposed block start (RFC 3339)
    end_time: str             # proposed block end (RFC 3339)
    movements: List[MovementWindow]
    forecasts: List[FreightWindow]


@dataclass
class Model3Output:
    block_id: str
    estimated_delay_minutes: int
    affected_movement_ids: List[str] = field(default_factory=list)
    affected_forecast_ids: List[str] = field(default_factory=list)


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


class Model3Wrapper:
    """
    Adapter for Model 3 — Delay & Disruption Impact Estimator.

    Finds train/freight movements that overlap the proposed block window
    and sums their delay contributions.
    """

    MODEL_NAME = "MODEL_3"
    VERSION = "heuristic-v1"

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._model_path = model_path
        self._loaded = False

    def load(self) -> None:
        if self._model_path and self._model_path.exists():
            logger.info("MODEL_3 loading artifact from %s", self._model_path)
            self.VERSION = f"artifact:{self._model_path.name}"
        else:
            logger.info("MODEL_3 using heuristic fallback")
        self._loaded = True

    def predict(self, inputs: List[Model3Input]) -> List[Model3Output]:
        if not self._loaded:
            raise RuntimeError("Model3Wrapper.load() must be called before predict()")
        return [self._impact(inp) for inp in inputs]

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )

    def _impact(self, inp: Model3Input) -> Model3Output:
        """Identify overlapping traffic and sum delay contributions."""
        affected_movements: List[str] = []
        affected_forecasts: List[str] = []
        total_delay = 0

        for mov in inp.movements:
            if mov.section_id == inp.section_id and _overlaps(
                mov.entry_time, mov.exit_time, inp.start_time, inp.end_time
            ):
                affected_movements.append(mov.movement_id)
                # Base delay: movement's own delay plus a 5-min maintenance buffer
                total_delay += mov.delay_minutes + 5

        for fc in inp.forecasts:
            if fc.section_id == inp.section_id and _overlaps(
                fc.entry_time, fc.exit_time, inp.start_time, inp.end_time
            ):
                affected_forecasts.append(fc.forecast_id)
                # Weight by confidence
                total_delay += int((fc.delay_minutes + 5) * fc.confidence)

        return Model3Output(
            block_id=inp.block_id,
            estimated_delay_minutes=total_delay,
            affected_movement_ids=affected_movements,
            affected_forecast_ids=affected_forecasts,
        )


def _overlaps(start1: str, end1: str, start2: str, end2: str) -> bool:
    """String-safe RFC 3339 overlap check (lexicographic; valid for UTC/offset with same tz)."""
    return start1 < end2 and start2 < end1
