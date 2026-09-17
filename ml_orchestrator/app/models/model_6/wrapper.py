"""
app/models/model_6/wrapper.py — Model 6: Block Overrun Prediction.

Real model: overrun_model.pkl + overrun_features.pkl
Output: overrun_probability (0–1 classification), risk_class.

The overrun_probability feeds the CP-SAT objective as a penalty:
  - High overrun probability → scheduler uses more conservative time slots.
  - Also adds a soft-penalty coefficient in the objective function.

Feature derivation: identical to Model 5 (duration_model) — same 10 features.
Both models share the same feature list but produce different outputs:
  duration_model  → predicted duration in minutes (regression)
  overrun_model   → probability of overrun (classification, 0–1)

Feature derivation (V1 sources): see Model 5 docstring for full derivation.
All 10 features are fully derivable from V1 request — no V1.1 gaps.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import List, Optional

import pandas as pd

from app.api.schemas.common import ComponentStatus

logger = logging.getLogger(__name__)


# ── Internal DTOs ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Model6Input:
    task_id: str
    department: str
    requested_duration_min: int
    previous_condition_poor: int   # 0 or 1
    crew_size: float
    number_of_tasks: float
    time_of_day: float
    historical_productivity: float
    length_km: float
    line_type: str
    electrified: str


@dataclass(frozen=True)
class Model6Output:
    task_id: str
    overrun_probability: float   # 0.0 – 1.0
    risk_class: str              # LOW / MEDIUM / HIGH


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


class Model6Wrapper:
    """
    Adapter for Model 6 — Block Overrun Prediction.

    Predicts per-task probability of a block overrun.
    High overrun_probability tasks get extra penalty terms in the CP-SAT objective
    to prefer scheduling them conservatively (larger buffers, safer windows).
    """

    MODEL_NAME = "MODEL_6"
    _ARTIFACT_KEYS = ("overrun_model", "overrun_features")

    def __init__(self, store=None) -> None:
        self._store = store
        self._loaded = False
        self._using_real_model = False
        self.VERSION = "heuristic-v1"

    def load(self) -> None:
        if self._store is not None:
            all_ok = all(self._store.is_loaded(k) for k in self._ARTIFACT_KEYS)
            if all_ok:
                self._using_real_model = True
                self.VERSION = "overrun-v1"
                logger.info("MODEL_6 using real artifact: overrun_model.pkl")
            else:
                missing = [k for k in self._ARTIFACT_KEYS if not self._store.is_loaded(k)]
                logger.warning("MODEL_6 artifacts missing %s; using heuristic fallback", missing)
                self.VERSION = "overrun-v1-fallback"
        else:
            logger.warning("MODEL_6 no artifact store; using heuristic fallback")
            self.VERSION = "overrun-v1-fallback"
        self._loaded = True

    def predict(self, inputs: List[Model6Input]) -> List[Model6Output]:
        if not self._loaded:
            raise RuntimeError("Model6Wrapper.load() must be called before predict()")
        if self._using_real_model:
            return self._predict_real(inputs)
        return self._predict_heuristic(inputs)

    def health(self) -> ComponentHealth:
        if not self._loaded:
            status = ComponentStatus.NOT_READY
        elif self._using_real_model:
            status = ComponentStatus.READY
        else:
            status = ComponentStatus.DEGRADED
        return ComponentHealth(name=self.MODEL_NAME, status=status, version=self.VERSION)

    # ── Real inference ─────────────────────────────────────────────────────────

    def _predict_real(self, inputs: List[Model6Input]) -> List[Model6Output]:
        model = self._store.get("overrun_model")
        features = self._store.get("overrun_features")
        results = []
        for inp in inputs:
            try:
                row = self._build_row(inp)
                df = pd.DataFrame([row])[features]
                if hasattr(model, "predict_proba"):
                    prob = float(model.predict_proba(df)[0, 1])
                else:
                    prob = float(model.predict(df)[0])
                prob = max(0.0, min(1.0, prob))
            except Exception as exc:
                logger.error("MODEL_6 real inference failed for %s: %s — heuristic", inp.task_id, exc)
                prob = self._heuristic_prob(inp)
            results.append(self._make_output(inp.task_id, prob))
        return results

    def _build_row(self, inp: Model6Input) -> dict:
        store = self._store
        return {
            "department_encoded": store.encode_categorical_or_default("department", inp.department, "ENGINEERING"),
            "requested_duration_min": float(inp.requested_duration_min),
            "previous_condition_poor": inp.previous_condition_poor,
            "crew_size": inp.crew_size,
            "number_of_tasks": inp.number_of_tasks,
            "time_of_day": inp.time_of_day,
            "historical_productivity": inp.historical_productivity,
            "length_km": inp.length_km,
            "line_type_encoded": store.encode_categorical_or_default("line_type", inp.line_type, "Double"),
            "electrified_encoded": store.encode_categorical_or_default("electrified", inp.electrified, "Yes"),
        }

    # ── Heuristic fallback ─────────────────────────────────────────────────────

    def _predict_heuristic(self, inputs: List[Model6Input]) -> List[Model6Output]:
        return [self._make_output(inp.task_id, self._heuristic_prob(inp)) for inp in inputs]

    @staticmethod
    def _heuristic_prob(inp: Model6Input) -> float:
        base = 0.2
        if inp.previous_condition_poor:
            base += 0.25
        if inp.historical_productivity < 0.8:
            base += 0.20
        if inp.number_of_tasks > 2:
            base += 0.10
        return min(base, 1.0)

    @staticmethod
    def _make_output(task_id: str, prob: float) -> Model6Output:
        if prob >= 0.70:
            cls = "HIGH"
        elif prob >= 0.35:
            cls = "MEDIUM"
        else:
            cls = "LOW"
        return Model6Output(
            task_id=task_id,
            overrun_probability=round(prob, 4),
            risk_class=cls,
        )
