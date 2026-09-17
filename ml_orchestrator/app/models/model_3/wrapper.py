"""
app/models/model_3/wrapper.py — Model 3: Corridor Candidate Window / Availability.

Real model: corridor_model.pkl + corridor_features.pkl
Output: corridor_availability_score (regression), traffic_density.

Runs once per unique section_id in the request (not per task).
Output feeds the CP-SAT objective as a section-level traffic penalty:
  - high score → section has available windows → lower scheduling cost
  - low score → section congested → higher scheduling cost

Feature derivation (V1 sources):
  pass_count        ← section_traffic artifact keyed by section_id
  freight_count     ← section_traffic artifact
  avg_pass_occ      ← section_traffic artifact
  avg_freight_occ   ← section_traffic artifact
  length_km         ← SectionRecord.distanceKm or sections_df
  line_type_num     ← sections_df: {single:0, double:1, multiple:2}
  electrified_num   ← sections_df: 1 if "yes" else 0
  block_duration_min← task.requestedDurationMin (representative for the section)
  total_trains      ← computed: pass_count + freight_count
  total_occ         ← computed: pass_count×avg_pass_occ + freight_count×avg_freight_occ
  daily_occ         ← computed: total_occ/total_trains×10, clamped to 1440
  density           ← computed: daily_occ / 1440.0

All features come from the section_traffic + sections_df artifacts,
which are always available (shared artifacts).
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
class Model3Input:
    section_id: int
    pass_count: float
    freight_count: float
    avg_pass_occ: float
    avg_freight_occ: float
    length_km: float
    line_type: str          # raw string → converted to num internally
    electrified: str        # "Yes"/"No"
    block_duration_min: float   # representative duration for section tasks


@dataclass(frozen=True)
class Model3Output:
    section_id: int
    corridor_availability_score: float   # model output; higher = more available
    traffic_density: float               # daily_occ / 1440.0
    corridor_penalty: float              # 1.0 - normalized_score for CP-SAT objective


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


_LINE_TYPE_NUM = {"single": 0, "double": 1, "multiple": 2}


class Model3Wrapper:
    """
    Adapter for Model 3 — Corridor Candidate Window / Availability.

    Produces one output per unique section_id. The corridor_penalty field
    is used directly in the CP-SAT objective.
    """

    MODEL_NAME = "MODEL_3"
    _ARTIFACT_KEYS = ("corridor_model", "corridor_features")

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
                self.VERSION = "corridor-v1"
                logger.info("MODEL_3 using real artifact: corridor_model.pkl")
            else:
                missing = [k for k in self._ARTIFACT_KEYS if not self._store.is_loaded(k)]
                logger.warning("MODEL_3 artifacts missing %s; using heuristic fallback", missing)
                self.VERSION = "corridor-v1-fallback"
        else:
            logger.warning("MODEL_3 no artifact store; using heuristic fallback")
            self.VERSION = "corridor-v1-fallback"
        self._loaded = True

    def predict(self, inputs: List[Model3Input]) -> List[Model3Output]:
        if not self._loaded:
            raise RuntimeError("Model3Wrapper.load() must be called before predict()")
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

    def _predict_real(self, inputs: List[Model3Input]) -> List[Model3Output]:
        model = self._store.get("corridor_model")
        features = self._store.get("corridor_features")
        results = []
        for inp in inputs:
            try:
                row = self._build_row(inp)
                df = pd.DataFrame([row])[features]
                score = float(model.predict(df)[0])
                score = max(0.0, score)  # availability score can theoretically be > 100
            except Exception as exc:
                logger.error("MODEL_3 real inference failed for section %d: %s — heuristic", inp.section_id, exc)
                score = self._heuristic_score(inp)
            density = row.get("density", 0.0)
            results.append(self._make_output(inp.section_id, score, density))
        return results

    def _build_row(self, inp: Model3Input) -> dict:
        total_trains = inp.pass_count + inp.freight_count
        total_occ = (inp.pass_count * inp.avg_pass_occ) + (inp.freight_count * inp.avg_freight_occ)
        daily_occ = min(total_occ / max(total_trains, 1.0) * 10, 1440.0)
        density = daily_occ / 1440.0
        line_type_num = _LINE_TYPE_NUM.get(inp.line_type.lower(), 1)
        electrified_num = 1 if inp.electrified.lower() in ("yes", "true", "1") else 0
        return {
            "pass_count": inp.pass_count,
            "freight_count": inp.freight_count,
            "avg_pass_occ": inp.avg_pass_occ,
            "avg_freight_occ": inp.avg_freight_occ,
            "length_km": inp.length_km,
            "line_type_num": line_type_num,
            "electrified_num": electrified_num,
            "block_duration_min": inp.block_duration_min,
            "total_trains": total_trains,
            "total_occ": total_occ,
            "daily_occ": daily_occ,
            "density": density,
        }

    # ── Heuristic fallback ─────────────────────────────────────────────────────

    def _predict_heuristic(self, inputs: List[Model3Input]) -> List[Model3Output]:
        return [
            self._make_output(
                inp.section_id,
                self._heuristic_score(inp),
                (inp.pass_count + inp.freight_count) * 20 / 1440.0,
            )
            for inp in inputs
        ]

    @staticmethod
    def _heuristic_score(inp: Model3Input) -> float:
        # Higher traffic → lower availability
        total_trains = inp.pass_count + inp.freight_count
        congestion_factor = min(total_trains / 50.0, 1.0)
        return max(0.0, 100.0 - congestion_factor * 60.0)

    @staticmethod
    def _make_output(section_id: int, score: float, density: float) -> Model3Output:
        # Normalize score to [0,1] for corridor_penalty: low availability → high penalty
        normalized = min(score / 100.0, 1.0)
        penalty = 1.0 - normalized
        return Model3Output(
            section_id=section_id,
            corridor_availability_score=round(score, 2),
            traffic_density=round(density, 4),
            corridor_penalty=round(penalty, 4),
        )
