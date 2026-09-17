"""
app/models/model_1/wrapper.py — Model 1: Priority Engine.

Real model: priority_model.pkl + priority_features.pkl
Output: priority_score (0–100 regression), priority_class, priority_weight for CP-SAT.

Feature derivation (V1 contract sources):
  department_encoded      ← task.department           (LabelEncoder)
  work_type_encoded       ← task.workType             (LabelEncoder; "Other" if unseen)
  defect_severity_encoded ← task.defectSeverity       (LabelEncoder)
  overdue_days            ← max(0, (requestedAt - dueDate).days)
  days_since_last_maint   ← (requestedAt - asset.lastMaintenanceAt).days; default 180
  traffic_load            ← section_traffic artifact: pass_count×avg_pass_occ +
                            freight_count×avg_freight_occ; default 0
  length_km               ← SectionRecord.distanceKm or sections_df lookup; default 10
  line_type_encoded       ← sections_df[line_type] → LabelEncoder; default "Double"
  electrified_encoded     ← sections_df[electrified] → LabelEncoder; default "Yes"
  tower_wagon_required    ← int(task.towerWagonRequired)

Health:
  READY   — artifact loaded and inference live
  DEGRADED — heuristic fallback active (artifact not loaded)
  NOT_READY — required artifact missing (won't serve)
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

import pandas as pd

from app.api.schemas.common import ComponentStatus

logger = logging.getLogger(__name__)


# ── Internal DTOs ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Model1Input:
    """Pre-derived feature vector for Model 1 Priority Engine."""
    task_id: str
    department: str              # raw string — encoding done in wrapper
    work_type: str
    defect_severity: str
    overdue_days: float          # max(0, (requestedAt - dueDate).days)
    days_since_last_maintenance: float
    traffic_load: float          # from section_traffic artifact
    length_km: float
    line_type: str               # from sections_df artifact
    electrified: str             # from sections_df artifact
    tower_wagon_required: int    # 0 or 1


@dataclass(frozen=True)
class Model1Output:
    task_id: str
    priority_score: float        # 0.0 – 100.0 (model output)
    priority_class: str          # LOW / MEDIUM / HIGH / CRITICAL
    priority_weight: float       # priority_score / 10.0 → 0–10 for CP-SAT objective
    risk_score: float            # priority_score / 100.0 (legacy compat for pipeline)


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


# ── Wrapper ────────────────────────────────────────────────────────────────────

class Model1Wrapper:
    """
    Adapter for Model 1 — Priority Engine.

    Requires an injected ModelArtifactStore. Reports READY when the real
    artifact is loaded, DEGRADED when using calibrated heuristic fallback.
    """

    MODEL_NAME = "MODEL_1"
    _ARTIFACT_KEYS = ("priority_model", "priority_features")

    def __init__(self, store=None) -> None:
        self._store = store
        self._loaded = False
        self._using_real_model = False
        self.VERSION = "heuristic-v1"

    def load(self) -> None:
        """Check artifact availability and configure inference mode."""
        if self._store is not None:
            all_ok = all(self._store.is_loaded(k) for k in self._ARTIFACT_KEYS)
            if all_ok:
                self._using_real_model = True
                self.VERSION = "priority-v1"
                logger.info("MODEL_1 using real artifact: priority_model.pkl")
            else:
                missing = [k for k in self._ARTIFACT_KEYS if not self._store.is_loaded(k)]
                logger.warning("MODEL_1 artifacts missing %s; using heuristic fallback", missing)
                self.VERSION = "heuristic-v1-fallback"
        else:
            logger.warning("MODEL_1 no artifact store injected; using heuristic fallback")
            self.VERSION = "heuristic-v1-fallback"
        self._loaded = True

    def predict(self, inputs: List[Model1Input]) -> List[Model1Output]:
        if not self._loaded:
            raise RuntimeError("Model1Wrapper.load() must be called before predict()")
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

    # ── Real model inference ──────────────────────────────────────────────────

    def _predict_real(self, inputs: List[Model1Input]) -> List[Model1Output]:
        model = self._store.get("priority_model")
        features = self._store.get("priority_features")
        results = []
        for inp in inputs:
            try:
                row = self._build_row(inp)
                df = pd.DataFrame([row])[features]
                score = float(model.predict(df)[0])
                score = max(0.0, min(100.0, score))
            except Exception as exc:
                logger.error("MODEL_1 real inference failed for %s: %s — using heuristic", inp.task_id, exc)
                score = self._heuristic_score(inp)
            results.append(self._make_output(inp.task_id, score))
        return results

    def _build_row(self, inp: Model1Input) -> dict:
        store = self._store
        return {
            "department_encoded": store.encode_categorical_or_default("department", inp.department, "ENGINEERING"),
            "work_type_encoded": store.encode_categorical_or_default("work_type", inp.work_type, "Other"),
            "defect_severity_encoded": store.encode_categorical_or_default("defect_severity", inp.defect_severity, "MEDIUM"),
            "overdue_days": inp.overdue_days,
            "days_since_last_maintenance": inp.days_since_last_maintenance,
            "traffic_load": inp.traffic_load,
            "length_km": inp.length_km,
            "line_type_encoded": store.encode_categorical_or_default("line_type", inp.line_type, "Double"),
            "electrified_encoded": store.encode_categorical_or_default("electrified", inp.electrified, "Yes"),
            "tower_wagon_required": inp.tower_wagon_required,
        }

    # ── Heuristic fallback (DEGRADED mode) ────────────────────────────────────

    def _predict_heuristic(self, inputs: List[Model1Input]) -> List[Model1Output]:
        return [self._make_output(inp.task_id, self._heuristic_score(inp)) for inp in inputs]

    def _heuristic_score(self, inp: Model1Input) -> float:
        """Calibrated heuristic producing a 0–100 score."""
        _SEV = {"LOW": 10, "MEDIUM": 35, "HIGH": 65, "CRITICAL": 90}
        base = _SEV.get(inp.defect_severity.upper(), 35)
        base += min(inp.overdue_days / 3.0, 10.0)
        base += min(inp.days_since_last_maintenance / 30.0, 10.0)
        return min(max(base, 0.0), 100.0)

    @staticmethod
    def _make_output(task_id: str, score: float) -> Model1Output:
        if score >= 75.0:
            cls = "CRITICAL"
        elif score >= 50.0:
            cls = "HIGH"
        elif score >= 25.0:
            cls = "MEDIUM"
        else:
            cls = "LOW"
        return Model1Output(
            task_id=task_id,
            priority_score=round(score, 2),
            priority_class=cls,
            priority_weight=score / 10.0,
            risk_score=score / 100.0,
        )
