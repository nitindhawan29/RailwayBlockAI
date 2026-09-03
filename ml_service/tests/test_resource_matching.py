from pathlib import Path

import joblib
import numpy as np
from fastapi.testclient import TestClient

from ml_service import main


MODEL_DIR = Path(main.__file__).resolve().parent / "models"
DATA_PATH = Path(main.__file__).resolve().parent / "data" / "resources.csv"


def load_resource_assets():
    main.ml_assets.clear()
    main.ml_assets.update({
        "resource_model": joblib.load(MODEL_DIR / "resource_model.pkl"),
        "resource_features": joblib.load(MODEL_DIR / "resource_features.pkl"),
        "label_encoders": joblib.load(MODEL_DIR / "label_encoders.pkl"),
    })
    main.resource_source_rows.clear()
    main.resource_source_rows.update(main.load_resource_source_data(DATA_PATH))


def source_candidate(resource_id, resource_type, department):
    row = main.resource_source_rows[resource_id]
    return {
        "resourceId": resource_id,
        "resourceType": resource_type,
        "department": department,
        "baseStation": row["base_station"],
        "currentStation": "CANONICAL_STATION_NOT_USED_BY_MODEL",
        "skills": ["CANONICAL_SKILLS_NOT_USED_BY_MODEL"],
        "capacity": int(row["capacity"]),
    }


def request_body(requirements, candidates):
    return {
        "section": {
            "sectionId": 4,
            "code": "CANONICAL_SECTION_NOT_USED_AS_CURRENT_LOCATION",
            "fromStation": "BPL",
            "toStation": "RKMP",
        },
        "requiredStart": "2098-01-01T01:00:00.000Z",
        "requiredEnd": "2098-01-01T02:00:00.000Z",
        "requirements": requirements,
        "candidateResources": candidates,
    }


def setup_module():
    load_resource_assets()


def teardown_module():
    main.ml_assets.clear()
    main.resource_source_rows.clear()


def test_resource_type_mapping_is_exact():
    assert main.RESOURCE_TYPE_TO_LEGACY == {
        "MAINTENANCE_CREW": "Maintenance Crew",
        "TAMPING_MACHINE": "Tamping Machine",
        "BCM": "BCM",
        "TOWER_WAGON": "Tower Wagon",
    }


def test_imported_tower_wagon_is_scored_by_real_model():
    candidate = source_candidate("RES_00003", "TOWER_WAGON", "TRD")
    response = TestClient(main.app).post(
        "/resources/match",
        json=request_body(
            [{"resourceType": "TOWER_WAGON", "department": "TRD", "quantity": 1}],
            [candidate],
        ),
    )
    assert response.status_code == 200
    result = response.json()
    assert result["success"] is True
    assert result["modelVersion"] == "resource-v1"
    assert result["unscoredResources"] == []
    assert result["matches"][0]["resourceId"] == "RES_00003"
    assert result["matches"][0]["predictionClass"] in {"AVAILABLE", "NOT_AVAILABLE"}
    assert 0 <= result["matches"][0]["availabilityProbability"] <= 1


def test_imported_maintenance_crew_and_actual_prediction_are_scored():
    candidate_data = source_candidate("RES_00004", "MAINTENANCE_CREW", "ENGINEERING")
    response = TestClient(main.app).post(
        "/resources/match",
        json=request_body(
            [{"resourceType": "MAINTENANCE_CREW", "department": "ENGINEERING", "quantity": 1}],
            [candidate_data],
        ),
    )
    assert response.status_code == 200
    match = response.json()["matches"][0]

    candidate = main.ResourceMatchCandidate(**candidate_data)
    legacy = main.legacy_resource_payload(
        candidate, main.resource_source_rows["RES_00004"]
    )
    X = main.preprocess_payload(legacy, main.ml_assets["resource_features"])
    expected = main.ml_assets["resource_model"].predict(X)[0]
    assert match["predictionClass"] == (
        "AVAILABLE" if expected == 1 else "NOT_AVAILABLE"
    )


def test_multiskill_working_hours_and_location_come_only_from_source_row():
    candidate_data = source_candidate("RES_00004", "MAINTENANCE_CREW", "ENGINEERING")
    candidate_data["skills"] = ["INVENTED", "VALUE"]
    candidate = main.ResourceMatchCandidate(**candidate_data)
    source = main.resource_source_rows["RES_00004"]
    legacy = main.legacy_resource_payload(candidate, source)
    assert legacy["skills"] == "Track,Welding"
    assert legacy["working_hours"] == source["working_hours"]
    assert legacy["current_location"] == source["current_location"]
    assert legacy["current_location"] != "CANONICAL_SECTION_NOT_USED_AS_CURRENT_LOCATION"


def test_positive_probability_uses_model_classes_not_fixed_column():
    class ReversedClassModel:
        classes_ = np.array([1, 0])

        def predict(self, X):
            return np.array([0])

        def predict_proba(self, X):
            return np.array([[0.82, 0.18]])

    candidate = main.ResourceMatchCandidate(
        **source_candidate("RES_00003", "TOWER_WAGON", "TRD")
    )
    result = main.score_resource_candidate(
        candidate,
        main.resource_source_rows["RES_00003"],
        ReversedClassModel(),
        list(main.ml_assets["resource_features"]),
        main.ml_assets["label_encoders"],
    )
    assert result == {
        "availabilityProbability": 0.82,
        "predictionClass": "NOT_AVAILABLE",
    }


def test_unknown_source_resource_is_unscored_and_never_in_matches():
    candidate = source_candidate("RES_00003", "TOWER_WAGON", "TRD")
    candidate["resourceId"] = "TW_01"
    response = TestClient(main.app).post(
        "/resources/match",
        json=request_body(
            [{"resourceType": "TOWER_WAGON", "department": "TRD", "quantity": 1}],
            [candidate],
        ),
    )
    assert response.status_code == 200
    assert response.json()["matches"] == []
    assert response.json()["unscoredResources"] == [{
        "requirementIndex": 0,
        "resourceId": "TW_01",
        "reasonCode": "MODEL_INPUT_UNSUPPORTED",
    }]


def test_unsupported_canonical_base_station_is_unscored():
    candidate = source_candidate("RES_00003", "TOWER_WAGON", "TRD")
    candidate["baseStation"] = "UNSUPPORTED_STATION"
    response = TestClient(main.app).post(
        "/resources/match",
        json=request_body(
            [{"resourceType": "TOWER_WAGON", "department": "TRD", "quantity": 1}],
            [candidate],
        ),
    )
    assert response.status_code == 200
    assert response.json()["matches"] == []
    assert response.json()["unscoredResources"][0]["reasonCode"] == "MODEL_INPUT_UNSUPPORTED"


def test_multiple_requirements_and_candidates_keep_submitted_ids_and_indexes():
    tower = source_candidate("RES_00003", "TOWER_WAGON", "TRD")
    crew = source_candidate("RES_00004", "MAINTENANCE_CREW", "ENGINEERING")
    response = TestClient(main.app).post(
        "/resources/match",
        json=request_body(
            [
                {"resourceType": "TOWER_WAGON", "department": "TRD", "quantity": 1},
                {"resourceType": "MAINTENANCE_CREW", "department": "ENGINEERING", "quantity": 1},
            ],
            [tower, crew],
        ),
    )
    assert response.status_code == 200
    matches = response.json()["matches"]
    assert {(item["requirementIndex"], item["resourceId"]) for item in matches} == {
        (0, "RES_00003"),
        (1, "RES_00004"),
    }


def test_missing_model_assets_return_controlled_model_unavailable():
    saved = main.ml_assets.pop("resource_model")
    try:
        candidate = source_candidate("RES_00003", "TOWER_WAGON", "TRD")
        response = TestClient(main.app).post(
            "/resources/match",
            json=request_body(
                [{"resourceType": "TOWER_WAGON", "department": "TRD", "quantity": 1}],
                [candidate],
            ),
        )
        assert response.status_code == 503
        assert response.json()["code"] == "AI_MODEL_UNAVAILABLE"
    finally:
        main.ml_assets["resource_model"] = saved


def test_model_internal_failure_is_not_reported_as_unsupported_input():
    class BrokenModel:
        classes_ = np.array([0, 1])

        def predict(self, X):
            raise RuntimeError("private model failure")

        def predict_proba(self, X):
            return np.array([[0.5, 0.5]])

    saved = main.ml_assets["resource_model"]
    main.ml_assets["resource_model"] = BrokenModel()
    try:
        candidate = source_candidate("RES_00003", "TOWER_WAGON", "TRD")
        response = TestClient(main.app).post(
            "/resources/match",
            json=request_body(
                [{"resourceType": "TOWER_WAGON", "department": "TRD", "quantity": 1}],
                [candidate],
            ),
        )
        assert response.status_code == 500
        assert response.json() == {"detail": "Resource model inference failed"}
    finally:
        main.ml_assets["resource_model"] = saved


def test_model_status_reports_resource_v1_loaded():
    response = TestClient(main.app).get("/models/status")
    assert response.status_code == 200
    assert response.json()["models"]["resource"] == {
        "loaded": True,
        "version": "resource-v1",
    }
