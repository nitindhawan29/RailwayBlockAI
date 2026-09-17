"""
tests/test_real_artifacts.py — Tests that all 15 pkl artifacts load correctly
and that real model inference produces expected output types.

These tests require the models_dir to point to the authoritative artifact set
(d:\SIH 2026\models\ by default). They are skipped when artifacts are not
available (e.g., in CI without the large model files).
"""

from __future__ import annotations

import os
import pytest
from pathlib import Path

# Determine models directory
MODELS_DIR = Path(os.environ.get("MODEL_DIR", Path(__file__).parent.parent.parent / "models"))


def _require_artifacts():
    """Skip test if models directory doesn't exist or is empty."""
    if not MODELS_DIR.exists():
        pytest.skip(f"Models directory not found: {MODELS_DIR}")
    if not any(MODELS_DIR.glob("*.pkl")):
        pytest.skip(f"No .pkl files found in {MODELS_DIR}")


# ══════════════════════════════════════════════════════════════════════════════
# 15 artifact load tests — one per pkl file
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.parametrize("filename", [
    "priority_model.pkl",
    "priority_features.pkl",
    "failure_risk_model.pkl",
    "failure_risk_features.pkl",
    "corridor_model.pkl",
    "corridor_features.pkl",
    "resource_model.pkl",
    "resource_features.pkl",
    "duration_model.pkl",
    "duration_features.pkl",
    "overrun_model.pkl",
    "overrun_features.pkl",
    "label_encoders.pkl",
    "sections_df.pkl",
    "section_traffic.pkl",
])
def test_artifact_loads(filename):
    """Each pkl file should load without error."""
    _require_artifacts()
    import joblib
    path = MODELS_DIR / filename
    if not path.exists():
        pytest.skip(f"Artifact not found: {path}")
    obj = joblib.load(path)
    assert obj is not None, f"Loaded {filename} but got None"


def test_label_encoders_is_dict():
    _require_artifacts()
    import joblib
    le = joblib.load(MODELS_DIR / "label_encoders.pkl")
    assert isinstance(le, dict), "label_encoders.pkl must be a dict"
    expected_keys = {"department", "work_type", "defect_severity", "section_criticality",
                     "line_type", "electrified", "resource_type", "skills",
                     "working_hours", "base_station", "current_location"}
    missing = expected_keys - set(le.keys())
    assert not missing, f"label_encoders missing keys: {missing}"


def test_sections_df_has_expected_columns():
    _require_artifacts()
    import joblib
    df = joblib.load(MODELS_DIR / "sections_df.pkl")
    required_cols = {"section_id", "from_station", "to_station", "line_type", "electrified", "length_km"}
    assert required_cols.issubset(set(df.columns)), \
        f"sections_df missing columns: {required_cols - set(df.columns)}"


def test_section_traffic_has_expected_columns():
    _require_artifacts()
    import joblib
    df = joblib.load(MODELS_DIR / "section_traffic.pkl")
    required_cols = {"section_id", "pass_count", "avg_pass_occ", "freight_count", "avg_freight_occ"}
    assert required_cols.issubset(set(df.columns)), \
        f"section_traffic missing columns: {required_cols - set(df.columns)}"


def test_feature_lists_are_lists():
    _require_artifacts()
    import joblib
    for name in ["priority_features", "failure_risk_features", "corridor_features",
                 "resource_features", "duration_features", "overrun_features"]:
        obj = joblib.load(MODELS_DIR / f"{name}.pkl")
        assert isinstance(obj, list), f"{name}.pkl should be a list, got {type(obj)}"
        assert len(obj) > 0, f"{name}.pkl should not be empty"


# ══════════════════════════════════════════════════════════════════════════════
# Real model inference tests — one per model (Models 1–6)
# ══════════════════════════════════════════════════════════════════════════════

def _load_all():
    import joblib
    return {stem: joblib.load(MODELS_DIR / f"{stem}.pkl") for stem in [
        "priority_model", "priority_features",
        "failure_risk_model", "failure_risk_features",
        "corridor_model", "corridor_features",
        "resource_model", "resource_features",
        "duration_model", "duration_features",
        "overrun_model", "overrun_features",
        "label_encoders",
    ]}


def test_model_1_priority_inference():
    """Model 1 should produce a numeric priority score."""
    _require_artifacts()
    import pandas as pd
    assets = _load_all()
    le = assets["label_encoders"]
    features = assets["priority_features"]
    model = assets["priority_model"]

    row = {
        "department_encoded": int(le["department"].transform(["TRD"])[0]),
        "work_type_encoded": int(le["work_type"].transform([le["work_type"].classes_[0]])[0]),
        "defect_severity_encoded": int(le["defect_severity"].transform([le["defect_severity"].classes_[-1]])[0]),
        "overdue_days": 5.0,
        "days_since_last_maintenance": 45.0,
        "traffic_load": 120.5,
        "length_km": 12.4,
        "line_type_encoded": int(le["line_type"].transform(["Double"])[0]),
        "electrified_encoded": int(le["electrified"].transform(["Yes"])[0]),
        "tower_wagon_required": 1,
    }
    df = pd.DataFrame([row])[features]
    score = float(model.predict(df)[0])
    assert isinstance(score, float), "Model 1 should return a float score"
    # Score may be outside 0–100 range — just check it's numeric
    assert not (score != score), "Score should not be NaN"


def test_model_2_failure_risk_inference():
    """Model 2 should produce a probability in [0, 1]."""
    _require_artifacts()
    import pandas as pd
    assets = _load_all()
    le = assets["label_encoders"]
    features = assets["failure_risk_features"]
    model = assets["failure_risk_model"]

    row = {
        "department_encoded": int(le["department"].transform(["TRD"])[0]),
        "defect_severity_encoded": int(le["defect_severity"].transform([le["defect_severity"].classes_[-1]])[0]),
        "asset_age": 12.0,
        "days_since_last_maintenance": 30.0,
        "failure_count_30d": 1.0,
        "failure_count_180d": 3.0,
        "repeated_defect_count": 0.0,
        "inspection_score": 34.0,
        "codal_life_remaining": 40.0,
        "traffic_load": 100.0,
        "section_criticality_encoded": int(le["section_criticality"].transform(["High"])[0]),
    }
    df = pd.DataFrame([row])[features]
    if hasattr(model, "predict_proba"):
        prob = float(model.predict_proba(df)[0, 1])
    else:
        prob = float(model.predict(df)[0])
    assert 0.0 <= prob <= 1.0, f"Model 2 probability {prob} out of [0,1] range"


def test_model_3_corridor_inference():
    """Model 3 should produce a numeric score."""
    _require_artifacts()
    import pandas as pd
    assets = _load_all()
    features = assets["corridor_features"]
    model = assets["corridor_model"]

    row = {
        "pass_count": 24.0, "freight_count": 12.0,
        "avg_pass_occ": 15.0, "avg_freight_occ": 25.0,
        "length_km": 45.0, "line_type_num": 1, "electrified_num": 1,
        "block_duration_min": 120.0, "total_trains": 36.0,
        "total_occ": 660.0, "daily_occ": 180.0, "density": 0.125,
    }
    df = pd.DataFrame([row])[features]
    score = float(model.predict(df)[0])
    assert not (score != score), "Model 3 score should not be NaN"


def test_model_4_resource_inference():
    """Model 4 should produce a probability in [0, 1]."""
    _require_artifacts()
    import pandas as pd
    assets = _load_all()
    le = assets["label_encoders"]
    features = assets["resource_features"]
    model = assets["resource_model"]

    row = {
        "resource_type_encoded": int(le["resource_type"].transform([le["resource_type"].classes_[0]])[0]),
        "skills_encoded": int(le["skills"].transform([le["skills"].classes_[0]])[0]),
        "working_hours_encoded": int(le["working_hours"].transform([le["working_hours"].classes_[0]])[0]),
        "base_station_encoded": int(le["base_station"].transform([le["base_station"].classes_[0]])[0]),
        "current_location_encoded": int(le["current_location"].transform([le["current_location"].classes_[0]])[0]),
        "capacity": 5.0,
    }
    df = pd.DataFrame([row])[features]
    if hasattr(model, "predict_proba"):
        prob = float(model.predict_proba(df)[0, 1])
    else:
        prob = float(model.predict(df)[0])
    assert 0.0 <= prob <= 1.0, f"Model 4 probability {prob} out of [0,1] range"


def test_model_5_duration_inference():
    """Model 5 should produce a positive duration in minutes."""
    _require_artifacts()
    import pandas as pd
    assets = _load_all()
    le = assets["label_encoders"]
    features = assets["duration_features"]
    model = assets["duration_model"]

    row = {
        "department_encoded": int(le["department"].transform(["TRD"])[0]),
        "requested_duration_min": 120.0,
        "previous_condition_poor": 0,
        "crew_size": 10.0, "number_of_tasks": 1.0,
        "time_of_day": 2.0, "historical_productivity": 0.85,
        "length_km": 15.0,
        "line_type_encoded": int(le["line_type"].transform(["Double"])[0]),
        "electrified_encoded": int(le["electrified"].transform(["Yes"])[0]),
    }
    df = pd.DataFrame([row])[features]
    dur = float(model.predict(df)[0])
    assert dur > 0, "Model 5 should predict positive duration"


def test_model_6_overrun_inference():
    """Model 6 should produce a probability in [0, 1]."""
    _require_artifacts()
    import pandas as pd
    assets = _load_all()
    le = assets["label_encoders"]
    features = assets["overrun_features"]
    model = assets["overrun_model"]

    row = {
        "department_encoded": int(le["department"].transform(["TRD"])[0]),
        "requested_duration_min": 120.0,
        "previous_condition_poor": 1,
        "crew_size": 10.0, "number_of_tasks": 1.0,
        "time_of_day": 2.0, "historical_productivity": 0.7,
        "length_km": 15.0,
        "line_type_encoded": int(le["line_type"].transform(["Double"])[0]),
        "electrified_encoded": int(le["electrified"].transform(["Yes"])[0]),
    }
    df = pd.DataFrame([row])[features]
    if hasattr(model, "predict_proba"):
        prob = float(model.predict_proba(df)[0, 1])
    else:
        prob = float(model.predict(df)[0])
    assert 0.0 <= prob <= 1.0, f"Model 6 probability {prob} out of [0,1] range"
