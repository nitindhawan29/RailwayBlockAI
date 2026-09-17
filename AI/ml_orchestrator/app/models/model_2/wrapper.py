"""
app/models/model_2/wrapper.py — Model 2: Asset Failure Risk.

Real model: failure_risk_model.pkl + failure_risk_features.pkl
Output: failure_probability (0–1 classification), risk_class.

This is a CLASSIFIER (predict_proba), not a duration estimator.
Block duration prediction is now Model 5 (duration_model.pkl).

Feature derivation (V1 sources):
  department_encoded        ← task.department         (LabelEncoder)
  defect_severity_encoded   ← task.defectSeverity      (LabelEncoder)
  asset_age                 ← NOT IN V1 → default 10.0 years  [V1.1 needed]
  days_since_last_maint     ← (requestedAt - asset.lastMaintenanceAt).days; default 180
  failure_count_30d         ← count historicalBlocks.assetFailedWithin30Days for
                              (dept, sectionId); default 0.0  [proxy]
  failure_count_180d        ← 3 × failure_count_30d (rough proxy)  [V1.1 needed]
  repeated_defect_count     ← NOT IN V1 → default 0.0  [V1.1 needed]
  inspection_score          ← asset.inspectionScore; default 100.0
  codal_life_remaining      ← NOT IN V1 → default 50.0  [V1.1 needed]
  traffic_load              ← section_traffic artifact; default 0.0
  section_criticality_encoded ← NOT IN V1 → default "Medium"  [V1.1 needed]

Fields marked [V1.1 needed] are fabricated constants. Once the contract is
versioned to V1.1 and these fields are added to the request, update this
wrapper's feature derivation accordingly.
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
class Model2Input:
    task_id: str
    department: str
    defect_severity: str
    asset_age: float              # years; default 10.0 (V1.1 needed)
    days_since_last_maintenance: float
    failure_count_30d: float      # proxy from historicalBlocks
    failure_count_180d: float     # 3× failure_count_30d proxy
    repeated_defect_count: float  # default 0.0 (V1.1 needed)
    inspection_score: float       # asset.inspectionScore; default 100.0
    codal_life_remaining: float   # default 50.0 (V1.1 needed)
    traffic_load: float           # from section_traffic artifact
    section_criticality: str      # default "Medium" (V1.1 needed)


@dataclass(frozen=True)
class Model2Output:
    task_id: str
    failure_probability: float   # 0.0 – 1.0 (predict_proba output)
    risk_class: str              # LOW / MEDIUM / HIGH


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


# ── Wrapper ────────────────────────────────────────────────────────────────────

class Model2Wrapper:
    """
    Adapter for Model 2 — Asset Failure Risk.

    Predicts 30-day asset failure probability using the real failure_risk_model.pkl.
    Outputs feed the CP-SAT objective as a risk penalty signal.
    """

    MODEL_NAME = "MODEL_2"
    _ARTIFACT_KEYS = ("failure_risk_model", "failure_risk_features")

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
                self.VERSION = "failure-risk-v1"
                logger.info("MODEL_2 using real artifact: failure_risk_model.pkl")
            else:
                missing = [k for k in self._ARTIFACT_KEYS if not self._store.is_loaded(k)]
                logger.warning("MODEL_2 artifacts missing %s; using heuristic fallback", missing)
                self.VERSION = "failure-risk-v1-fallback"
        else:
            logger.warning("MODEL_2 no artifact store injected; using heuristic fallback")
            self.VERSION = "failure-risk-v1-fallback"
        self._loaded = True

    def predict(self, inputs: List[Model2Input]) -> List[Model2Output]:
        if not self._loaded:
            raise RuntimeError("Model2Wrapper.load() must be called before predict()")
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

    def _predict_real(self, inputs: List[Model2Input]) -> List[Model2Output]:
        model = self._store.get("failure_risk_model")
        features = self._store.get("failure_risk_features")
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
                logger.error("MODEL_2 real inference failed for %s: %s — using heuristic", inp.task_id, exc)
                prob = self._heuristic_prob(inp)
            results.append(self._make_output(inp.task_id, prob))
        return results

    def _build_row(self, inp: Model2Input) -> dict:
        store = self._store
        return {
            "department_encoded": store.encode_categorical_or_default("department", inp.department, "ENGINEERING"),
            "defect_severity_encoded": store.encode_categorical_or_default("defect_severity", inp.defect_severity, "MEDIUM"),
            "asset_age": inp.asset_age,
            "days_since_last_maintenance": inp.days_since_last_maintenance,
            "failure_count_30d": inp.failure_count_30d,
            "failure_count_180d": inp.failure_count_180d,
            "repeated_defect_count": inp.repeated_defect_count,
            "inspection_score": inp.inspection_score,
            "codal_life_remaining": inp.codal_life_remaining,
            "traffic_load": inp.traffic_load,
            "section_criticality_encoded": store.encode_categorical_or_default(
                "section_criticality", inp.section_criticality, "Medium"
            ),
        }

    # ── Heuristic fallback ────────────────────────────────────────────────────

    def _predict_heuristic(self, inputs: List[Model2Input]) -> List[Model2Output]:
        return [self._make_output(inp.task_id, self._heuristic_prob(inp)) for inp in inputs]

    def _heuristic_prob(self, inp: Model2Input) -> float:
        _SEV = {"LOW": 0.1, "MEDIUM": 0.3, "HIGH": 0.6, "CRITICAL": 0.85}
        base = _SEV.get(inp.defect_severity.upper(), 0.3)
        inspection_penalty = max(0.0, (100.0 - inp.inspection_score) / 100.0) * 0.2
        age_penalty = min(inp.asset_age / 30.0, 0.2)
        return min(base + inspection_penalty + age_penalty, 1.0)

    @staticmethod
    def _make_output(task_id: str, prob: float) -> Model2Output:
        if prob >= 0.70:
            cls = "HIGH"
        elif prob >= 0.35:
            cls = "MEDIUM"
        else:
            cls = "LOW"
        return Model2Output(
            task_id=task_id,
            failure_probability=round(prob, 4),
            risk_class=cls,
        )
