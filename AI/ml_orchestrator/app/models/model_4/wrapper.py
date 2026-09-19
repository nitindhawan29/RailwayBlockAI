"""
app/models/model_4/wrapper.py — Model 4: Resource Matching.

Real model: resource_model.pkl + resource_features.pkl
Output: availability_probability (0–1 classification) per resource.

The availability_probability feeds the CP-SAT resource selection:
resources with low probability are deprioritized in matching and
increase the soft-constraint cost when assigned.

Feature derivation (V1 sources):
  resource_type_encoded    ← resource.resourceType       (LabelEncoder)
  skills_encoded           ← resource.skills[0]          (LabelEncoder; first token only)
  working_hours_encoded    ← DERIVED: format availability window as "HH:00-HH:00";
                             LabelEncoder; OOV → fallback to most permissive class
  base_station_encoded     ← resource.baseStationCode    (LabelEncoder; OOV → 0)
  current_location_encoded ← DERIVED: "SEC_{from}_{to}" from currentStationCode lookup
                             in sections; OOV → 0
  capacity                 ← resource.capacity (float)

Note: working_hours and current_location require best-effort derivation
and may produce OOV values for stations not present in training data.
OOV values fall back to encoder class index 0.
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
class Model4Input:
    resource_id: str
    resource_type: str
    skills: List[str]
    working_hours: str           # derived from availability windows
    base_station: str            # resource.baseStationCode
    current_location: str        # derived section string
    capacity: float
    status: str                  # AVAILABLE / IN_USE / UNDER_MAINTENANCE / OUT_OF_SERVICE


@dataclass(frozen=True)
class Model4Output:
    resource_id: str
    availability_probability: float   # 0.0 – 1.0


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


class Model4Wrapper:
    """
    Adapter for Model 4 — Resource Matching.

    Predicts availability probability per resource.
    OUT_OF_SERVICE resources receive probability 0.0 without model call.
    """

    MODEL_NAME = "MODEL_4"
    _ARTIFACT_KEYS = ("resource_model", "resource_features")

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
                self.VERSION = "resource-v1"
                logger.info("MODEL_4 using real artifact: resource_model.pkl")
            else:
                missing = [k for k in self._ARTIFACT_KEYS if not self._store.is_loaded(k)]
                logger.warning("MODEL_4 artifacts missing %s; using heuristic fallback", missing)
                self.VERSION = "resource-v1-fallback"
        else:
            logger.warning("MODEL_4 no artifact store; using heuristic fallback")
            self.VERSION = "resource-v1-fallback"
        self._loaded = True

    def predict(self, inputs: List[Model4Input]) -> List[Model4Output]:
        if not self._loaded:
            raise RuntimeError("Model4Wrapper.load() must be called before predict()")
        results = []
        for inp in inputs:
            # OUT_OF_SERVICE resources are always unavailable
            if inp.status.upper() == "OUT_OF_SERVICE":
                results.append(Model4Output(resource_id=inp.resource_id, availability_probability=0.0))
                continue
            if self._using_real_model:
                prob = self._infer_real(inp)
            else:
                prob = self._heuristic_prob(inp)
            results.append(Model4Output(resource_id=inp.resource_id, availability_probability=round(prob, 4)))
        return results

    def health(self) -> ComponentHealth:
        if not self._loaded:
            status = ComponentStatus.NOT_READY
        elif self._using_real_model:
            status = ComponentStatus.READY
        else:
            status = ComponentStatus.DEGRADED
        return ComponentHealth(name=self.MODEL_NAME, status=status, version=self.VERSION)

    # ── Real inference ─────────────────────────────────────────────────────────

    def _infer_real(self, inp: Model4Input) -> float:
        model = self._store.get("resource_model")
        features = self._store.get("resource_features")
        try:
            row = self._build_row(inp)
            df = pd.DataFrame([row])[features]
            if hasattr(model, "predict_proba"):
                prob = float(model.predict_proba(df)[0, 1])
            else:
                prob = float(model.predict(df)[0])
            return max(0.0, min(1.0, prob))
        except Exception as exc:
            logger.error("MODEL_4 real inference failed for %s: %s — heuristic", inp.resource_id, exc)
            return self._heuristic_prob(inp)

    def _build_row(self, inp: Model4Input) -> dict:
        store = self._store
        skills_str = inp.skills[0] if inp.skills else "GENERAL"
        
        # Map database enums to the text values expected by the new ML model
        rt_map = {
            "TAMPING_MACHINE": "Tamping Machine",
            "BCM": "BCM",
            "MAINTENANCE_CREW": "Maintenance Crew",
            "TOWER_WAGON": "Tower Wagon"
        }
        ml_rt = rt_map.get(inp.resource_type.upper(), "Maintenance Crew")
        
        # Map first skill to one of the trained ML skill categories
        skills_str = inp.skills[0].upper() if inp.skills else ""
        if "OHE" in skills_str:
            ml_skill = "OHE"
        elif "SIGNAL" in skills_str or "TELECOM" in skills_str:
            ml_skill = "Signal,Relay"
        else:
            ml_skill = "Track"
            
        # Map working hours to the nearest trained category if missing
        ml_wh = inp.working_hours
        if ml_wh not in ['00:00-06:00', '06:00-18:00', '08:00-20:00']:
            ml_wh = '06:00-18:00'
            
        return {
            "resource_type_encoded": store.encode_categorical_or_default("resource_type", inp.resource_type, "MAINTENANCE_CREW"),
            "skills_encoded": store.encode_categorical_or_default("skills", skills_str, "GENERAL"),
            "working_hours_encoded": store.encode_categorical_or_default("working_hours", inp.working_hours, "00:00-24:00"),
            "base_station_encoded": store.encode_categorical_or_default("base_station", inp.base_station, "OTHER"),
            "current_location_encoded": store.encode_categorical_or_default("current_location", inp.current_location, "OTHER"),
            "resource_type_encoded": store.encode_categorical_or_default("resource_type", ml_rt, "Maintenance Crew"),
            "skills_encoded": store.encode_categorical_or_default("skills", ml_skill, "Track"),
            "working_hours_encoded": store.encode_categorical_or_default("working_hours", ml_wh, "06:00-18:00"),
            "base_station_encoded": store.encode_categorical_or_default("base_station", inp.base_station, "BPL"),
            "current_location_encoded": store.encode_categorical_or_default("current_location", inp.current_location, "SEC_BPL_RKMP"),
            "capacity": float(inp.capacity),
        }

    # ── Heuristic fallback ─────────────────────────────────────────────────────

    @staticmethod
    def _heuristic_prob(inp: Model4Input) -> float:
        _STATUS_PROB = {
            "AVAILABLE": 0.90,
            "IN_USE": 0.30,
            "UNDER_MAINTENANCE": 0.10,
            "OUT_OF_SERVICE": 0.0,
        }
        return _STATUS_PROB.get(inp.status.upper(), 0.5)
