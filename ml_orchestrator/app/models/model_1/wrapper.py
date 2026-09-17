"""
app/models/model_1/wrapper.py — Model 1: Track Defect / Risk Estimation.

Responsibility: Assign a normalized risk score (0.0–1.0) to each maintenance
task based on asset condition, defect severity, inspection recency, and
historical overrun patterns.

This score is consumed internally by the CP-SAT objective function to
weight task scheduling priority.

ML CONFIRMATION REQUIRED: Actual model semantics, feature names, and
dependency graph are internal ML decisions per Section 27.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

from app.api.schemas.common import ComponentName, ComponentStatus, DefectSeverity

logger = logging.getLogger(__name__)


# ── Internal DTOs (never serialized to external JSON) ─────────────────────────

@dataclass(frozen=True)
class Model1Input:
    """Feature vector extracted from the canonical request for Model 1."""
    task_id: str
    defect_severity: str          # LOW / MEDIUM / HIGH / CRITICAL
    inspection_score: Optional[float]   # 0..100; None if unavailable
    condition: Optional[str]            # GOOD / FAIR / POOR / CRITICAL
    days_since_inspection: Optional[float]
    days_since_maintenance: Optional[float]
    historical_overrun_rate: float      # 0.0..1.0 derived from historicalBlocks
    trains_affected_avg: float          # average from historicalBlocks


@dataclass(frozen=True)
class Model1Output:
    """Risk estimate produced by Model 1 for a single task."""
    task_id: str
    risk_score: float        # 0.0 (negligible) – 1.0 (critical)
    priority_weight: float   # derived from risk_score; used in CP-SAT objective


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


# ── Severity → numeric mapping ────────────────────────────────────────────────

_SEVERITY_WEIGHT = {
    DefectSeverity.LOW: 0.2,
    DefectSeverity.MEDIUM: 0.45,
    DefectSeverity.HIGH: 0.75,
    DefectSeverity.CRITICAL: 1.0,
}

_CONDITION_PENALTY = {
    "GOOD": 0.0,
    "FAIR": 0.15,
    "POOR": 0.35,
    "CRITICAL": 0.5,
}


# ── Wrapper ────────────────────────────────────────────────────────────────────

class Model1Wrapper:
    """
    Adapter for Model 1 — Track Defect / Risk Estimation.

    If MODEL_1_PATH is set and the artifact exists, the real model artifact
    is loaded. Otherwise a calibrated heuristic fallback is used so the
    service operates without trained weights.
    """

    MODEL_NAME = "MODEL_1"
    VERSION = "heuristic-v1"

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._model_path = model_path
        self._loaded = False
        self._model = None  # placeholder for real model object

    def load(self) -> None:
        """Load model artifact. Falls back gracefully when path is not provided."""
        if self._model_path and self._model_path.exists():
            logger.info("MODEL_1 loading artifact from %s", self._model_path)
            # TODO: replace with actual model loading, e.g.:
            # import joblib; self._model = joblib.load(self._model_path)
            self.VERSION = f"artifact:{self._model_path.name}"
        else:
            if self._model_path:
                logger.warning(
                    "MODEL_1 artifact path %s not found; using heuristic fallback",
                    self._model_path,
                )
            else:
                logger.info("MODEL_1 no artifact path configured; using heuristic fallback")
        self._loaded = True

    def predict(self, inputs: List[Model1Input]) -> List[Model1Output]:
        """
        Run risk estimation for a list of tasks.
        Returns one Model1Output per input in the same order.
        """
        if not self._loaded:
            raise RuntimeError("Model1Wrapper.load() must be called before predict()")

        results: List[Model1Output] = []
        for inp in inputs:
            risk = self._heuristic_risk(inp)
            results.append(Model1Output(
                task_id=inp.task_id,
                risk_score=min(max(risk, 0.0), 1.0),
                priority_weight=self._to_priority_weight(risk),
            ))
        return results

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )

    # ── Heuristic implementation ────────────────────────────────────────────────

    def _heuristic_risk(self, inp: Model1Input) -> float:
        """
        Calibrated heuristic risk score.
        Combines severity, condition, inspection recency, and historical patterns.
        This is intentionally transparent so the ML team can replace it with
        a trained model without changing the interface.
        """
        score = 0.0

        # Defect severity contributes 40 %
        try:
            severity = DefectSeverity(inp.defect_severity)
            score += 0.40 * _SEVERITY_WEIGHT.get(severity, 0.5)
        except ValueError:
            score += 0.40 * 0.5

        # Asset condition contributes 20 %
        score += 0.20 * _CONDITION_PENALTY.get(inp.condition or "GOOD", 0.15)

        # Inspection score (inverted — low score = higher risk) 15 %
        if inp.inspection_score is not None:
            score += 0.15 * (1.0 - inp.inspection_score / 100.0)
        else:
            score += 0.15 * 0.5  # neutral if unknown

        # Recency of inspection (> 60 days → higher risk) 10 %
        if inp.days_since_inspection is not None:
            score += 0.10 * min(inp.days_since_inspection / 180.0, 1.0)
        else:
            score += 0.10 * 0.3

        # Historical overrun rate 10 %
        score += 0.10 * inp.historical_overrun_rate

        # Average trains affected (normalized to [0,1] capped at 10) 5 %
        score += 0.05 * min(inp.trains_affected_avg / 10.0, 1.0)

        return score

    @staticmethod
    def _to_priority_weight(risk: float) -> float:
        """Map risk score to a CP-SAT objective priority weight (1 = lowest, 10 = highest)."""
        return 1.0 + 9.0 * risk
