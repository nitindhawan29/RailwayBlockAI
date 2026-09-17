"""
app/models/model_5/wrapper.py — Model 5: Block Duration Prediction.

Real model: duration_model.pkl + duration_features.pkl
Output: predicted_duration_min (regression), adjusted_duration_min.

This replaces the previous heuristic overrun-based duration estimator.
adjusted_duration_min = max(requestedDurationMin, predicted_duration_min).

Feature derivation (V1 sources):
  department_encoded         ← task.department          (LabelEncoder)
  requested_duration_min     ← task.requestedDurationMin (direct)
  previous_condition_poor    ← asset.condition: 1 if POOR or CRITICAL else 0
  crew_size                  ← task.requestedCrewSize; default 10.0
  number_of_tasks            ← count tasks with same sectionId
  time_of_day                ← hour-of-day from task.earliestStart (parsed datetime)
  historical_productivity    ← actualDurationMin/requestedDurationMin for (dept,section)
                               from historicalBlocks; default 0.8
  length_km                  ← SectionRecord.distanceKm or sections_df; default 10.0
  line_type_encoded          ← sections_df[line_type] → LabelEncoder; default "Double"
  electrified_encoded        ← sections_df[electrified] → LabelEncoder; default "Yes"

All features can be derived exactly from V1 request fields.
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
class Model5Input:
    task_id: str
    department: str
    requested_duration_min: int
    previous_condition_poor: int   # 0 or 1
    crew_size: float
    number_of_tasks: float         # tasks in same section
    time_of_day: float             # hour (0–23) from earliestStart
    historical_productivity: float # actual/requested ratio from historicalBlocks
    length_km: float
    line_type: str
    electrified: str


@dataclass(frozen=True)
class Model5Output:
    task_id: str
    predicted_duration_min: int        # raw model output (min ≥ 30)
    adjusted_duration_min: int         # max(requested, predicted)
    overrun_expected: bool             # predicted > requested


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


class Model5Wrapper:
    """
    Adapter for Model 5 — Block Duration Prediction.

    Predicts actual block duration in minutes per task.
    adjusted_duration_min is used directly by CP-SAT as task interval width.
    """

    MODEL_NAME = "MODEL_5"
    _ARTIFACT_KEYS = ("duration_model", "duration_features")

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
                self.VERSION = "duration-v1"
                logger.info("MODEL_5 using real artifact: duration_model.pkl")
            else:
                missing = [k for k in self._ARTIFACT_KEYS if not self._store.is_loaded(k)]
                logger.warning("MODEL_5 artifacts missing %s; using heuristic fallback", missing)
                self.VERSION = "duration-v1-fallback"
        else:
            logger.warning("MODEL_5 no artifact store; using heuristic fallback")
            self.VERSION = "duration-v1-fallback"
        self._loaded = True

    def predict(self, inputs: List[Model5Input]) -> List[Model5Output]:
        if not self._loaded:
            raise RuntimeError("Model5Wrapper.load() must be called before predict()")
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

    def _predict_real(self, inputs: List[Model5Input]) -> List[Model5Output]:
        model = self._store.get("duration_model")
        features = self._store.get("duration_features")
        results = []
        for inp in inputs:
            try:
                row = self._build_row(inp)
                df = pd.DataFrame([row])[features]
                predicted = float(model.predict(df)[0])
                predicted_min = max(30, int(round(predicted)))
            except Exception as exc:
                logger.error("MODEL_5 real inference failed for %s: %s — heuristic", inp.task_id, exc)
                predicted_min = self._heuristic_duration(inp)
            results.append(self._make_output(inp, predicted_min))
        return results

    def _build_row(self, inp: Model5Input) -> dict:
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

    def _predict_heuristic(self, inputs: List[Model5Input]) -> List[Model5Output]:
        return [self._make_output(inp, self._heuristic_duration(inp)) for inp in inputs]

    @staticmethod
    def _heuristic_duration(inp: Model5Input) -> int:
        base = inp.requested_duration_min
        if inp.previous_condition_poor:
            base = int(base * 1.15)
        if inp.historical_productivity > 0 and inp.historical_productivity < 1.0:
            base = int(base / inp.historical_productivity)
        return max(30, base)

    @staticmethod
    def _make_output(inp: Model5Input, predicted_min: int) -> Model5Output:
        adjusted = max(inp.requested_duration_min, predicted_min)
        return Model5Output(
            task_id=inp.task_id,
            predicted_duration_min=predicted_min,
            adjusted_duration_min=adjusted,
            overrun_expected=predicted_min > inp.requested_duration_min,
        )
