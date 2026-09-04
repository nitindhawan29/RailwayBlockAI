from pathlib import Path

import joblib
from fastapi.testclient import TestClient

from ml_service import main


MODEL_DIR = Path(main.__file__).resolve().parent / "models"
EXPECTED_FEATURES = [
    "department_encoded",
    "requested_duration_min",
    "previous_condition_poor",
    "crew_size",
    "number_of_tasks",
    "time_of_day",
    "historical_productivity",
    "length_km",
    "line_type_encoded",
    "electrified_encoded",
]
FULL_PAYLOAD = {
    "department": "Engineering",
    "requestedDurationMin": 60,
    "previousConditionPoor": 1,
    "crewSize": 8,
    "numberOfTasks": 1,
    "timeOfDay": 6,
    "historicalProductivity": 0.73,
    "lengthKm": 17.6,
    "lineType": "Double",
    "electrified": "Yes",
}


def setup_module():
    main.ml_assets.clear()
    for name in [
        "duration_model",
        "duration_features",
        "overrun_model",
        "overrun_features",
        "label_encoders",
    ]:
        main.ml_assets[name] = joblib.load(MODEL_DIR / f"{name}.pkl")


def teardown_module():
    main.ml_assets.clear()


def test_duration_and_overrun_feature_contracts_are_identical_and_independent():
    assert list(main.ml_assets["duration_features"]) == EXPECTED_FEATURES
    assert list(main.ml_assets["overrun_features"]) == EXPECTED_FEATURES
    assert "predicted_duration_min" not in EXPECTED_FEATURES
    assert "predictedDurationMin" not in EXPECTED_FEATURES


def test_real_duration_model_contract():
    response = TestClient(main.app).post("/predict/model-5", json=FULL_PAYLOAD)
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "success"
    assert result["model_name"] == "duration_model"
    assert result["model_version"] == "duration-v1"
    assert isinstance(result["predictedDurationMin"], int)
    assert result["predictedDurationMin"] > 0
    assert set(result) == {
        "status",
        "model_name",
        "model_version",
        "predictedDurationMin",
    }


def test_real_overrun_model_contract():
    response = TestClient(main.app).post("/predict/model-6", json=FULL_PAYLOAD)
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "success"
    assert result["model_name"] == "overrun_model"
    assert result["model_version"] == "overrun-v1"
    assert 0 <= result["overrunProbability"] <= 1
    assert result["riskClass"] in {"LOW", "MEDIUM", "HIGH"}
    assert set(result) == {
        "status",
        "model_name",
        "model_version",
        "overrunProbability",
        "riskClass",
    }


def test_contract_defaults_are_executable_for_both_models():
    payload = {"department": "TRD", "requestedDurationMin": 120}
    client = TestClient(main.app)
    duration = client.post("/predict/model-5", json=payload)
    overrun = client.post("/predict/model-6", json=payload)
    assert duration.status_code == 200
    assert overrun.status_code == 200


def test_required_contract_fields_are_enforced():
    client = TestClient(main.app)
    assert client.post(
        "/predict/model-5", json={"requestedDurationMin": 60}
    ).status_code == 422
    assert client.post(
        "/predict/model-6", json={"department": "TRD"}
    ).status_code == 422


def test_openapi_input_required_fields_and_defaults_are_frozen():
    expected_defaults = {
        "previous_condition_poor": 0,
        "crew_size": 10.0,
        "number_of_tasks": 1.0,
        "time_of_day": 9.0,
        "historical_productivity": 0.8,
        "length_km": 10.0,
        "line_type": "Double",
        "electrified": "Yes",
    }
    for model in (main.Model5Input, main.Model6Input):
        assert model.model_fields["department"].is_required()
        assert model.model_fields["requested_duration_min"].is_required()
        assert {
            name: model.model_fields[name].default
            for name in expected_defaults
        } == expected_defaults
