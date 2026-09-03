from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, status
from pydantic import BaseModel, Field, AliasChoices
import pandas as pd
import numpy as np
import joblib
import os
from typing import Dict, Any, List, Union, Optional

# Global state dictionary for storing loaded ML assets in memory
ml_assets: Dict[str, Any] = {}

# Directory containing the 15 .pkl files
MODEL_DIR = os.getenv("MODEL_DIR", "models")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Lifespan async context manager for FastAPI.
    Loads all 15 .pkl files (models, feature sets, encoders, lookup tables) 
    ONCE into global memory during application startup.
    """
    print("=" * 60)
    print("Initializing ML Microservice - Loading assets into memory...")
    print("=" * 60)
    
    # List of all 15 required .pkl files
    pkl_files = [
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
    ]
    
    loaded_count = 0
    for file_name in pkl_files:
        file_path = os.path.join(MODEL_DIR, file_name)
        asset_key = file_name.replace(".pkl", "")
        if os.path.exists(file_path):
            try:
                ml_assets[asset_key] = joblib.load(file_path)
                loaded_count += 1
                print(f" [SUCCESS] Loaded: {file_name}")
            except Exception as e:
                print(f" [ERROR] Failed to load {file_name}: {str(e)}")
        else:
            print(f" [WARNING] File not found: {file_path}")
            
    print("-" * 60)
    print(f"ML Startup complete. Successfully loaded {loaded_count}/{len(pkl_files)} assets.")
    print("=" * 60)
    
    yield  # Application executes here
    
    # Clean up on shutdown
    ml_assets.clear()
    print("Shutdown complete. ML assets unloaded from memory.")


app = FastAPI(
    title="ML Model Serving Microservice",
    description="Production-ready FastAPI microservice for 6 Machine Learning models with pre-loaded encoders/scalers.",
    version="1.0.0",
    lifespan=lifespan,
)


# =====================================================================
# PYDANTIC INPUT PAYLOAD SCHEMAS
# Supporting both snake_case and camelCase field aliases
# =====================================================================

class Model1Input(BaseModel):
    """Input payload schema for Model 1 (Priority Engine)"""
    department: str = Field(..., example="TRD", description="Department (TRD, Engineering, S&T, MULTI)")
    work_type: str = Field(..., validation_alias=AliasChoices('work_type', 'workType'), example="OHE adjustment", description="Work type name")
    defect_severity: str = Field(..., validation_alias=AliasChoices('defect_severity', 'defectSeverity'), example="High", description="Defect severity (Low, Medium, High, Critical)")
    overdue_days: float = Field(0.0, validation_alias=AliasChoices('overdue_days', 'overdueDays'), example=5.0, description="Overdue days")
    days_since_last_maintenance: float = Field(0.0, validation_alias=AliasChoices('days_since_last_maintenance', 'daysSinceLastMaintenance'), example=45.0, description="Days since last maintenance")
    traffic_load: float = Field(0.0, validation_alias=AliasChoices('traffic_load', 'trafficLoad'), example=120.5, description="Traffic load metric")
    length_km: float = Field(0.0, validation_alias=AliasChoices('length_km', 'lengthKm'), example=12.4, description="Section length in km")
    line_type: str = Field("Double", validation_alias=AliasChoices('line_type', 'lineType'), example="Double", description="Line type (Single, Double, Multiple)")
    electrified: str = Field("Yes", example="Yes", description="Electrified (Yes/No)")
    tower_wagon_required: int = Field(0, validation_alias=AliasChoices('tower_wagon_required', 'towerWagonRequired'), example=1, description="Tower wagon required (1/0)")

    class Config:
        json_schema_extra = {
            "example": {
                "department": "TRD",
                "workType": "OHE adjustment",
                "defectSeverity": "High",
                "overdueDays": 5,
                "daysSinceLastMaintenance": 45,
                "trafficLoad": 120.5,
                "lengthKm": 12.4,
                "lineType": "Double",
                "electrified": "Yes",
                "towerWagonRequired": 1
            }
        }


class Model2Input(BaseModel):
    """Input payload schema for Model 2 (Failure Risk Model)"""
    department: str = Field(..., example="TRD", description="Department (TRD, Engineering, S&T, MULTI)")
    defect_severity: str = Field(..., validation_alias=AliasChoices('defect_severity', 'defectSeverity'), example="High", description="Defect severity (Low, Medium, High, Critical)")
    asset_age: float = Field(..., validation_alias=AliasChoices('asset_age', 'assetAge'), example=12.0, description="Asset age in years")
    days_since_last_maintenance: float = Field(..., validation_alias=AliasChoices('days_since_last_maintenance', 'daysSinceLastMaintenance'), example=30.0, description="Days since last maintenance")
    failure_count_30d: float = Field(0.0, validation_alias=AliasChoices('failure_count_30d', 'failureCount30d'), example=1.0, description="Failure count in last 30 days")
    failure_count_180d: float = Field(0.0, validation_alias=AliasChoices('failure_count_180d', 'failureCount180d'), example=3.0, description="Failure count in last 180 days")
    repeated_defect_count: float = Field(0.0, validation_alias=AliasChoices('repeated_defect_count', 'repeatedDefectCount'), example=0.0, description="Repeated defect count")
    inspection_score: float = Field(100.0, validation_alias=AliasChoices('inspection_score', 'inspectionScore'), example=85.0, description="Inspection score (0-100)")
    codal_life_remaining: float = Field(50.0, validation_alias=AliasChoices('codal_life_remaining', 'codalLifeRemaining'), example=40.0, description="Codal life remaining percentage/years")
    traffic_load: float = Field(0.0, validation_alias=AliasChoices('traffic_load', 'trafficLoad'), example=100.0, description="Traffic load metric")
    section_criticality: str = Field("Medium", validation_alias=AliasChoices('section_criticality', 'sectionCriticality'), example="High", description="Section criticality (Low, Medium, High)")

    class Config:
        json_schema_extra = {
            "example": {
                "department": "TRD",
                "defectSeverity": "HIGH",
                "assetAge": 12.0,
                "daysSinceLastMaintenance": 30.0,
                "failureCount30d": 1.0,
                "failureCount180d": 3.0,
                "repeatedDefectCount": 0.0,
                "inspectionScore": 85.0,
                "codalLifeRemaining": 40.0,
                "trafficLoad": 100.0,
                "sectionCriticality": "HIGH"
            }
        }


class Model3Input(BaseModel):
    """Input payload schema for Model 3 (Corridor Model)"""
    pass_count: float = Field(..., validation_alias=AliasChoices('pass_count', 'passCount'), example=24.0, description="Passenger train count")
    freight_count: float = Field(..., validation_alias=AliasChoices('freight_count', 'freightCount'), example=12.0, description="Freight train count")
    avg_pass_occ: float = Field(..., validation_alias=AliasChoices('avg_pass_occ', 'avgPassOcc'), example=15.0, description="Average passenger occupancy min")
    avg_freight_occ: float = Field(..., validation_alias=AliasChoices('avg_freight_occ', 'avgFreightOcc'), example=25.0, description="Average freight occupancy min")
    length_km: float = Field(..., validation_alias=AliasChoices('length_km', 'lengthKm'), example=45.0, description="Corridor length in km")
    line_type: str = Field("Double", validation_alias=AliasChoices('line_type', 'lineType'), example="Double", description="Line type (Single, Double, Multiple)")
    electrified: str = Field("Yes", example="Yes", description="Electrified (Yes/No)")
    block_duration_min: float = Field(..., validation_alias=AliasChoices('block_duration_min', 'blockDurationMin'), example=120.0, description="Requested block duration min")
    total_trains: float = Field(0.0, validation_alias=AliasChoices('total_trains', 'totalTrains'), example=36.0, description="Total trains")
    total_occ: float = Field(0.0, validation_alias=AliasChoices('total_occ', 'totalOcc'), example=660.0, description="Total occupancy min")
    daily_occ: float = Field(0.0, validation_alias=AliasChoices('daily_occ', 'dailyOcc'), example=180.0, description="Daily occupancy min")
    density: float = Field(0.0, example=0.125, description="Traffic density ratio")

    class Config:
        json_schema_extra = {
            "example": {
                "passCount": 24.0,
                "freightCount": 12.0,
                "avgPassOcc": 15.0,
                "avgFreightOcc": 25.0,
                "lengthKm": 45.0,
                "lineType": "Double",
                "electrified": "Yes",
                "blockDurationMin": 120.0,
                "totalTrains": 36.0,
                "totalOcc": 660.0,
                "dailyOcc": 180.0,
                "density": 0.125
            }
        }


class Model4Input(BaseModel):
    """Input payload schema for Model 4 (Resource Allocation Model)"""
    resource_type: str = Field(..., validation_alias=AliasChoices('resource_type', 'resourceType'), example="Tower Wagon", description="Resource type")
    skills: str = Field(..., example="OHE", description="Resource skills")
    working_hours: str = Field(..., validation_alias=AliasChoices('working_hours', 'workingHours'), example="08:00-20:00", description="Working hours window")
    base_station: str = Field(..., validation_alias=AliasChoices('base_station', 'baseStation'), example="NDLS", description="Base station code")
    current_location: str = Field(..., validation_alias=AliasChoices('current_location', 'currentLocation'), example="SEC_NDLS_NZM", description="Current location section")
    capacity: float = Field(..., example=5.0, description="Resource capacity")

    class Config:
        json_schema_extra = {
            "example": {
                "resourceType": "Tower Wagon",
                "skills": "OHE",
                "workingHours": "08:00-20:00",
                "baseStation": "NDLS",
                "currentLocation": "SEC_NDLS_NZM",
                "capacity": 5.0
            }
        }


class Model5Input(BaseModel):
    """Input payload schema for Model 5 (Duration Prediction Model)"""
    department: str = Field(..., example="TRD", description="Department")
    requested_duration_min: float = Field(..., validation_alias=AliasChoices('requested_duration_min', 'requestedDurationMin'), example=180.0, description="Requested duration min")
    previous_condition_poor: int = Field(0, validation_alias=AliasChoices('previous_condition_poor', 'previousConditionPoor'), example=0, description="Previous condition poor (1/0)")
    crew_size: float = Field(10.0, validation_alias=AliasChoices('crew_size', 'crewSize'), example=12.0, description="Crew size")
    number_of_tasks: float = Field(1.0, validation_alias=AliasChoices('number_of_tasks', 'numberOfTasks'), example=1.0, description="Number of tasks")
    time_of_day: float = Field(9.0, validation_alias=AliasChoices('time_of_day', 'timeOfDay'), example=9.0, description="Start hour of day (0-23)")
    historical_productivity: float = Field(0.8, validation_alias=AliasChoices('historical_productivity', 'historicalProductivity'), example=0.85, description="Historical productivity ratio")
    length_km: float = Field(10.0, validation_alias=AliasChoices('length_km', 'lengthKm'), example=15.0, description="Section length km")
    line_type: str = Field("Double", validation_alias=AliasChoices('line_type', 'lineType'), example="Double", description="Line type")
    electrified: str = Field("Yes", example="Yes", description="Electrified (Yes/No)")

    class Config:
        json_schema_extra = {
            "example": {
                "department": "TRD",
                "requestedDurationMin": 180.0,
                "previousConditionPoor": 0,
                "crewSize": 12.0,
                "numberOfTasks": 1.0,
                "timeOfDay": 9.0,
                "historicalProductivity": 0.85,
                "lengthKm": 15.0,
                "lineType": "Double",
                "electrified": "Yes"
            }
        }


class Model6Input(BaseModel):
    """Input payload schema for Model 6 (Overrun Risk Model)"""
    department: str = Field(..., example="TRD", description="Department")
    requested_duration_min: float = Field(..., validation_alias=AliasChoices('requested_duration_min', 'requestedDurationMin'), example=180.0, description="Requested duration min")
    previous_condition_poor: int = Field(0, validation_alias=AliasChoices('previous_condition_poor', 'previousConditionPoor'), example=0, description="Previous condition poor (1/0)")
    crew_size: float = Field(10.0, validation_alias=AliasChoices('crew_size', 'crewSize'), example=12.0, description="Crew size")
    number_of_tasks: float = Field(1.0, validation_alias=AliasChoices('number_of_tasks', 'numberOfTasks'), example=1.0, description="Number of tasks")
    time_of_day: float = Field(9.0, validation_alias=AliasChoices('time_of_day', 'timeOfDay'), example=9.0, description="Start hour of day (0-23)")
    historical_productivity: float = Field(0.8, validation_alias=AliasChoices('historical_productivity', 'historicalProductivity'), example=0.85, description="Historical productivity ratio")
    length_km: float = Field(10.0, validation_alias=AliasChoices('length_km', 'lengthKm'), example=15.0, description="Section length km")
    line_type: str = Field("Double", validation_alias=AliasChoices('line_type', 'lineType'), example="Double", description="Line type")
    electrified: str = Field("Yes", example="Yes", description="Electrified (Yes/No)")

    class Config:
        json_schema_extra = {
            "example": {
                "department": "TRD",
                "requestedDurationMin": 180.0,
                "previousConditionPoor": 0,
                "crewSize": 12.0,
                "numberOfTasks": 1.0,
                "timeOfDay": 9.0,
                "historicalProductivity": 0.85,
                "lengthKm": 15.0,
                "lineType": "Double",
                "electrified": "Yes"
            }
        }


# =====================================================================
# INFERENCE HELPER PREPROCESSING & ENGINE
# =====================================================================

def preprocess_payload(payload: dict, expected_features: List[str]) -> pd.DataFrame:
    """
    Transforms payload dict into DataFrame with categorical encoding
    matching training encoders. Validates input values.
    """
    encoders = ml_assets.get("label_encoders", {})
    df = pd.DataFrame([payload])

    # Handle special corridor non-label-encoder numeric fields
    if "line_type_num" in expected_features and "line_type_num" not in df.columns:
        lt_val = str(df.get("line_type", pd.Series(["Double"])).iloc[0])
        lt_map = {"single": 0, "double": 1, "multiple": 2}
        df["line_type_num"] = lt_map.get(lt_val.lower(), 1)

    if "electrified_num" in expected_features and "electrified_num" not in df.columns:
        el_val = str(df.get("electrified", pd.Series(["Yes"])).iloc[0])
        df["electrified_num"] = 1 if el_val.lower() in ["yes", "true", "1"] else 0

    # Categorical label encoding
    cat_columns = [
        "department", "work_type", "defect_severity", "section_criticality",
        "line_type", "electrified", "resource_type", "skills",
        "working_hours", "base_station", "current_location"
    ]

    for col in cat_columns:
        enc_col = f"{col}_encoded"
        if col in df.columns and isinstance(encoders, dict) and col in encoders:
            encoder = encoders[col]
            val = str(df[col].iloc[0]).strip()
            
            # Case-insensitive match against encoder classes
            matched_class = None
            for cls in encoder.classes_:
                if str(cls).strip().lower() == val.lower():
                    matched_class = cls
                    break
            
            if matched_class is not None:
                df[enc_col] = int(encoder.transform([matched_class])[0])
            else:
                allowed = [str(c) for c in encoder.classes_]
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid value '{val}' for category '{col}'. Allowed options: {allowed}"
                )

    # Check for missing required features
    missing = [f for f in expected_features if f not in df.columns]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Missing feature columns required by model: {missing}"
        )

    return df[expected_features]


def execute_inference(model_key: str, feature_key: str, payload: dict) -> Dict[str, Any]:
    """
    Executes general model inference validation and output extraction.
    """
    if model_key not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Model asset '{model_key}' is not available/loaded."
        )

    model = ml_assets[model_key]
    expected_features = ml_assets.get(feature_key)

    if expected_features is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Feature asset '{feature_key}' is missing."
        )

    try:
        X = preprocess_payload(payload, expected_features)
        raw_prediction = model.predict(X)

        if hasattr(raw_prediction, "tolist"):
            prediction_output = raw_prediction.tolist()
        else:
            prediction_output = raw_prediction

        return {
            "status": "success",
            "model_name": model_key,
            "prediction": prediction_output
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Inference execution failed for '{model_key}': {str(e)}"
        )


# =====================================================================
# API ENDPOINTS
# =====================================================================

@app.get("/health", tags=["System"])
async def health_check():
    """Health check endpoint verifying all ML model files are loaded."""
    required_keys = [
        "priority_model", "priority_features",
        "failure_risk_model", "failure_risk_features",
        "corridor_model", "corridor_features",
        "resource_model", "resource_features",
        "duration_model", "duration_features",
        "overrun_model", "overrun_features",
        "label_encoders", "sections_df", "section_traffic"
    ]
    missing_assets = [k for k in required_keys if k not in ml_assets]
    is_healthy = len(missing_assets) == 0

    if not is_healthy:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "status": "unhealthy",
                "loaded_assets_count": len(ml_assets),
                "missing_assets": missing_assets
            }
        )

    return {
        "status": "healthy",
        "loaded_assets_count": len(ml_assets),
        "available_assets": list(ml_assets.keys())
    }


@app.post("/predict/model-1", tags=["Predictions"], summary="Predict Model 1 (Priority Engine)")
async def predict_model_1(payload: Model1Input):
    """
    POST endpoint for Model 1 (Priority Model).
    Calculates priorityScore and priorityClass (CRITICAL, HIGH, MEDIUM, LOW).
    """
    if "priority_model" not in ml_assets or "priority_features" not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Priority model or features asset is missing."
        )

    model = ml_assets["priority_model"]
    expected_features = ml_assets["priority_features"]
    
    payload_dict = payload.model_dump()
    X = preprocess_payload(payload_dict, expected_features)
    
    score = float(model.predict(X)[0])
    priority_score = round(score, 2)

    if priority_score >= 75.0:
        priority_class = "CRITICAL"
    elif priority_score >= 50.0:
        priority_class = "HIGH"
    elif priority_score >= 25.0:
        priority_class = "MEDIUM"
    else:
        priority_class = "LOW"

    return {
        "status": "success",
        "model_name": "priority_model",
        "model_version": "priority-v1",
        "priorityScore": priority_score,
        "priorityClass": priority_class
    }


@app.post("/predict/model-2", tags=["Predictions"], summary="Predict Model 2 (Failure Risk)")
async def predict_model_2(payload: Model2Input):
    """
    POST endpoint for Model 2 (Failure Risk Model).
    Calculates failureProbability30d and riskClass (HIGH, MEDIUM, LOW).
    """
    if "failure_risk_model" not in ml_assets or "failure_risk_features" not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failure risk model or features asset is missing."
        )

    model = ml_assets["failure_risk_model"]
    expected_features = ml_assets["failure_risk_features"]

    payload_dict = payload.model_dump()
    X = preprocess_payload(payload_dict, expected_features)

    if hasattr(model, "predict_proba"):
        prob = float(model.predict_proba(X)[0, 1])
    else:
        prob = float(model.predict(X)[0])

    prob_rounded = round(prob, 4)

    if prob_rounded >= 0.70:
        risk_class = "HIGH"
    elif prob_rounded >= 0.35:
        risk_class = "MEDIUM"
    else:
        risk_class = "LOW"

    return {
        "status": "success",
        "model_name": "failure_risk_model",
        "model_version": "failure-risk-v1",
        "failureProbability30d": prob_rounded,
        "riskClass": risk_class
    }


@app.post("/predict/model-3", tags=["Predictions"], summary="Predict Model 3 (Corridor Engine)")
async def predict_model_3(payload: Model3Input):
    """
    POST endpoint for Model 3 (Corridor Model).
    Predicts corridorAvailabilityScore.
    """
    if "corridor_model" not in ml_assets or "corridor_features" not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Corridor model asset missing."
        )

    model = ml_assets["corridor_model"]
    expected_features = ml_assets["corridor_features"]

    payload_dict = payload.model_dump()

    # Calculate computed corridor fields if 0
    if payload_dict.get("total_trains", 0) == 0:
        payload_dict["total_trains"] = payload_dict["pass_count"] + payload_dict["freight_count"]
    if payload_dict.get("total_occ", 0) == 0:
        payload_dict["total_occ"] = (payload_dict["pass_count"] * payload_dict["avg_pass_occ"]) + (payload_dict["freight_count"] * payload_dict["avg_freight_occ"])
    if payload_dict.get("daily_occ", 0) == 0:
        total_t = max(1.0, payload_dict["total_trains"])
        payload_dict["daily_occ"] = min(payload_dict["total_occ"] / total_t * 10, 1440.0)
    if payload_dict.get("density", 0) == 0:
        payload_dict["density"] = payload_dict["daily_occ"] / 1440.0

    X = preprocess_payload(payload_dict, expected_features)
    score = float(model.predict(X)[0])
    availability_score = round(score, 2)

    return {
        "status": "success",
        "model_name": "corridor_model",
        "model_version": "corridor-v1",
        "corridorAvailabilityScore": availability_score
    }


@app.post("/predict/model-4", tags=["Predictions"], summary="Predict Model 4 (Resource Matching)")
async def predict_model_4(payload: Model4Input):
    """
    POST endpoint for Model 4 (Resource Allocation Model).
    Predicts availabilityProbability.
    """
    if "resource_model" not in ml_assets or "resource_features" not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Resource model asset missing."
        )

    model = ml_assets["resource_model"]
    expected_features = ml_assets["resource_features"]

    payload_dict = payload.model_dump()
    X = preprocess_payload(payload_dict, expected_features)

    if hasattr(model, "predict_proba"):
        prob = float(model.predict_proba(X)[0, 1])
    else:
        prob = float(model.predict(X)[0])

    return {
        "status": "success",
        "model_name": "resource_model",
        "model_version": "resource-v1",
        "availabilityProbability": round(prob, 4)
    }


@app.post("/predict/model-5", tags=["Predictions"], summary="Predict Model 5 (Duration Prediction)")
async def predict_model_5(payload: Model5Input):
    """
    POST endpoint for Model 5 (Duration Model).
    Predicts predictedDurationMin.
    """
    if "duration_model" not in ml_assets or "duration_features" not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Duration model asset missing."
        )

    model = ml_assets["duration_model"]
    expected_features = ml_assets["duration_features"]

    payload_dict = payload.model_dump()
    X = preprocess_payload(payload_dict, expected_features)

    dur = float(model.predict(X)[0])
    predicted_dur = max(30, int(round(dur)))

    return {
        "status": "success",
        "model_name": "duration_model",
        "model_version": "duration-v1",
        "predictedDurationMin": predicted_dur
    }


@app.post("/predict/model-6", tags=["Predictions"], summary="Predict Model 6 (Overrun Risk)")
async def predict_model_6(payload: Model6Input):
    """
    POST endpoint for Model 6 (Overrun Risk Model).
    Predicts overrunProbability and riskClass.
    """
    if "overrun_model" not in ml_assets or "overrun_features" not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Overrun model asset missing."
        )

    model = ml_assets["overrun_model"]
    expected_features = ml_assets["overrun_features"]

    payload_dict = payload.model_dump()
    X = preprocess_payload(payload_dict, expected_features)

    if hasattr(model, "predict_proba"):
        prob = float(model.predict_proba(X)[0, 1])
    else:
        prob = float(model.predict(X)[0])

    prob_rounded = round(prob, 4)

    if prob_rounded >= 0.70:
        risk_class = "HIGH"
    elif prob_rounded >= 0.35:
        risk_class = "MEDIUM"
    else:
        risk_class = "LOW"

    return {
        "status": "success",
        "model_name": "overrun_model",
        "model_version": "overrun-v1",
        "overrunProbability": prob_rounded,
        "riskClass": risk_class
    }

