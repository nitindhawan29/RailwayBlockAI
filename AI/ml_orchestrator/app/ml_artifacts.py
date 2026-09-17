"""
app/ml_artifacts.py — Shared ML artifact loader for the ML Orchestrator.

Loads all 15 pkl artifacts once at startup via joblib.
All six model wrappers receive an injected ModelArtifactStore reference
rather than loading files independently.

Authoritative model directory: the `models/` directory at the workspace root
(same bytes as ml_service/models/). Configure via MODEL_DIR env var or
the `models_dir` setting.

Artifact inventory:
  Models (sklearn/xgboost):
    priority_model      — regression; output 0–100 priority score
    failure_risk_model  — classifier; output 0–1 failure probability
    corridor_model      — regression; corridor availability score
    resource_model      — classifier; output 0–1 resource availability probability
    duration_model      — regression; predicted block duration in minutes
    overrun_model       — classifier; output 0–1 overrun probability

  Feature lists (List[str]):
    priority_features, failure_risk_features, corridor_features,
    resource_features, duration_features, overrun_features

  Shared:
    label_encoders  — dict[str, LabelEncoder] keyed by column name
    sections_df     — pd.DataFrame (section_id, from_station, to_station,
                       line_type, electrified, length_km)
    section_traffic — pd.DataFrame (section_id, from_station, to_station,
                       line_type, electrified, length_km, pass_count,
                       avg_pass_occ, total_pass_occ, freight_count,
                       avg_freight_occ, total_freight_occ)
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

# All 15 required pkl file stems (without .pkl extension)
_REQUIRED_ARTIFACTS = [
    "priority_model",
    "priority_features",
    "failure_risk_model",
    "failure_risk_features",
    "corridor_model",
    "corridor_features",
    "resource_model",
    "resource_features",
    "duration_model",
    "duration_features",
    "overrun_model",
    "overrun_features",
    "label_encoders",
    "sections_df",
    "section_traffic",
]


class ModelArtifactStore:
    """
    Loads and holds all 15 ML artifacts in memory.

    Usage:
        store = ModelArtifactStore(models_dir=Path("../models"))
        store.load()  # call once at startup
        model = store.get("priority_model")
    """

    def __init__(self, models_dir: Path) -> None:
        self._models_dir = models_dir
        self._artifacts: Dict[str, Any] = {}
        self._load_errors: Dict[str, str] = {}
        self._loaded = False

    def load(self) -> None:
        """
        Load all 15 pkl artifacts from models_dir.
        Errors are captured per-artifact; never raises on individual failures.
        """
        try:
            import joblib  # type: ignore
        except ImportError as exc:
            logger.critical("joblib not installed — cannot load ML artifacts: %s", exc)
            self._load_errors["__joblib__"] = str(exc)
            return

        logger.info("Loading ML artifacts from %s", self._models_dir)
        loaded_count = 0

        for stem in _REQUIRED_ARTIFACTS:
            path = self._models_dir / f"{stem}.pkl"
            if path.exists():
                try:
                    self._artifacts[stem] = joblib.load(path)
                    loaded_count += 1
                    logger.info("  [OK] %s.pkl", stem)
                except Exception as exc:
                    self._load_errors[stem] = str(exc)
                    logger.error("  [ERR] %s.pkl: %s", stem, exc)
            else:
                self._load_errors[stem] = f"file not found: {path}"
                logger.warning("  [MISS] %s.pkl not found at %s", stem, path)

        self._loaded = True
        logger.info(
            "ML artifacts loaded: %d/%d OK, %d errors",
            loaded_count,
            len(_REQUIRED_ARTIFACTS),
            len(self._load_errors),
        )

    def get(self, key: str) -> Optional[Any]:
        """Return artifact by name, or None if not loaded."""
        return self._artifacts.get(key)

    def is_loaded(self, key: str) -> bool:
        """True if the named artifact was successfully loaded."""
        return key in self._artifacts

    def load_error(self, key: str) -> Optional[str]:
        """Return the load error message for key, or None if OK."""
        return self._load_errors.get(key)

    def missing_artifacts(self) -> List[str]:
        """Return stems of required artifacts that failed to load."""
        return [k for k in _REQUIRED_ARTIFACTS if k not in self._artifacts]

    def loaded_count(self) -> int:
        return len(self._artifacts)

    def encode_categorical(self, column: str, value: str) -> Optional[int]:
        """
        Encode a single categorical value using the loaded label_encoders dict.
        Returns encoded int, or None if encoder/value not found.
        Case-insensitive match against encoder classes.
        """
        encoders = self._artifacts.get("label_encoders")
        if not isinstance(encoders, dict) or column not in encoders:
            return None
        encoder = encoders[column]
        val = str(value).strip()
        for cls in encoder.classes_:
            if str(cls).strip().lower() == val.lower():
                return int(encoder.transform([cls])[0])
        return None

    def encode_categorical_or_default(
        self, column: str, value: str, default_value: str
    ) -> int:
        """
        Encode value; if unseen, encode default_value instead.
        If default also unseen, return 0.
        """
        result = self.encode_categorical(column, value)
        if result is not None:
            return result
        result = self.encode_categorical(column, default_value)
        if result is not None:
            logger.debug(
                "Category '%s' unseen for column '%s'; using default '%s'",
                value, column, default_value,
            )
            return result
        logger.warning(
            "Neither '%s' nor default '%s' found in encoder for '%s'; using 0",
            value, default_value, column,
        )
        return 0

    def section_traffic_for(self, section_id: int) -> Optional[dict]:
        """
        Return traffic row for a given section_id as a dict, or None.
        Looks up section_traffic DataFrame.
        """
        try:
            import pandas as pd  # type: ignore
        except ImportError:
            return None
        df = self._artifacts.get("section_traffic")
        if df is None or not hasattr(df, "loc"):
            return None
        try:
            rows = df[df["section_id"] == section_id]
            if rows.empty:
                return None
            return rows.iloc[0].to_dict()
        except Exception:
            return None

    def section_info_for(self, section_id: int) -> Optional[dict]:
        """
        Return sections_df row for a given section_id as a dict, or None.
        """
        df = self._artifacts.get("sections_df")
        if df is None or not hasattr(df, "loc"):
            return None
        try:
            rows = df[df["section_id"] == section_id]
            if rows.empty:
                return None
            return rows.iloc[0].to_dict()
        except Exception:
            return None
