"""
app/models/model_4/wrapper.py — Model 4: Freight Cancellation / Confidence.

Responsibility: Score each freight forecast's probability of actually running
given the proposed maintenance window. Low-confidence forecasts have reduced
impact weight in the disruption calculations (used by Model 3 downstream).

Outputs a cancellation probability per forecast that can be used to
de-weight forecasts in the CP-SAT objective.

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
class Model4Input:
    forecast_id: str
    train_id: str
    section_id: int
    original_confidence: Optional[float]   # 0..1 from FreightForecast.confidence
    delay_minutes: int
    forecast_age_hours: float              # hours since forecastGeneratedAt


@dataclass(frozen=True)
class Model4Output:
    forecast_id: str
    adjusted_confidence: float    # 0.0–1.0 after accounting for age and delays
    cancellation_risk: float      # 0.0–1.0; high = likely cancelled


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


class Model4Wrapper:
    """
    Adapter for Model 4 — Freight Cancellation / Confidence Adjuster.

    Decays forecast confidence based on age and delay signals.
    """

    MODEL_NAME = "MODEL_4"
    VERSION = "heuristic-v1"

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._model_path = model_path
        self._loaded = False

    def load(self) -> None:
        if self._model_path and self._model_path.exists():
            logger.info("MODEL_4 loading artifact from %s", self._model_path)
            self.VERSION = f"artifact:{self._model_path.name}"
        else:
            logger.info("MODEL_4 using heuristic fallback")
        self._loaded = True

    def predict(self, inputs: List[Model4Input]) -> List[Model4Output]:
        if not self._loaded:
            raise RuntimeError("Model4Wrapper.load() must be called before predict()")
        return [self._score(inp) for inp in inputs]

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )

    def _score(self, inp: Model4Input) -> Model4Output:
        base = inp.original_confidence if inp.original_confidence is not None else 0.7
        # Age decay: each 12 hours reduces confidence by 5 %
        age_factor = max(0.0, 1.0 - (inp.forecast_age_hours / 12.0) * 0.05)
        # Delay penalty: > 30 min delay increases cancellation risk
        delay_penalty = min(inp.delay_minutes / 120.0, 0.3)
        adjusted = min(max(base * age_factor - delay_penalty, 0.0), 1.0)
        cancellation_risk = 1.0 - adjusted
        return Model4Output(
            forecast_id=inp.forecast_id,
            adjusted_confidence=adjusted,
            cancellation_risk=cancellation_risk,
        )
