from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, status
from pydantic import BaseModel, Field
import pandas as pd
import numpy as np
import joblib
import os
from typing import Dict, Any, List, Union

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
# Replace placeholder fields with your model-specific features as needed.
# =====================================================================

class Model1Input(BaseModel):
    """Input payload schema for Model 1 (Priority Model)"""
    feature_1: float = Field(..., example=10.5, description="Numeric input feature 1")
    feature_2: float = Field(..., example=3.2, description="Numeric input feature 2")
    feature_3: str = Field(..., example="high", description="Categorical feature 3")

    class Config:
        json_schema_extra = {
            "example": {
                "feature_1": 10.5,
                "feature_2": 3.2,
                "feature_3": "high"
            }
        }


class Model2Input(BaseModel):
    """Input payload schema for Model 2 (Failure Risk Model)"""
    feature_1: float = Field(..., example=0.85, description="Risk index feature 1")
    feature_2: float = Field(..., example=120.0, description="Operating hours feature 2")

    class Config:
        json_schema_extra = {
            "example": {
                "feature_1": 0.85,
                "feature_2": 120.0
            }
        }


class Model3Input(BaseModel):
    """Input payload schema for Model 3 (Corridor Model)"""
    feature_1: float = Field(..., example=45.0, description="Distance/Corridor metric 1")
    feature_2: float = Field(..., example=12.0, description="Corridor capacity metric 2")

    class Config:
        json_schema_extra = {
            "example": {
                "feature_1": 45.0,
                "feature_2": 12.0
            }
        }


class Model4Input(BaseModel):
    """Input payload schema for Model 4 (Resource Allocation Model)"""
    feature_1: float = Field(..., example=5.0, description="Resource count feature 1")
    feature_2: float = Field(..., example=1.5, description="Resource rate feature 2")

    class Config:
        json_schema_extra = {
            "example": {
                "feature_1": 5.0,
                "feature_2": 1.5
            }
        }


class Model5Input(BaseModel):
    """Input payload schema for Model 5 (Duration Prediction Model)"""
    feature_1: float = Field(..., example=180.0, description="Expected work volume feature 1")
    feature_2: float = Field(..., example=2.0, description="Team size feature 2")

    class Config:
        json_schema_extra = {
            "example": {
                "feature_1": 180.0,
                "feature_2": 2.0
            }
        }


class Model6Input(BaseModel):
    """Input payload schema for Model 6 (Overrun Risk Model)"""
    feature_1: float = Field(..., example=0.25, description="Historical overrun ratio 1")
    feature_2: float = Field(..., example=15.0, description="Delay variance feature 2")

    class Config:
        json_schema_extra = {
            "example": {
                "feature_1": 0.25,
                "feature_2": 15.0
            }
        }


# =====================================================================
# INFERENCE HELPER FUNCTION
# =====================================================================

def execute_inference(model_key: str, feature_key: str, payload: dict) -> Dict[str, Any]:
    """
    Executes model inference:
    1. Validates that model assets are loaded in memory.
    2. Converts payload dict to Pandas DataFrame.
    3. Applies LabelEncoders if applicable.
    4. Aligns input features with expected model input columns.
    5. Runs prediction and formats output as JSON-serializable types.
    """
    if model_key not in ml_assets:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Model asset '{model_key}' is not available/loaded."
        )

    model = ml_assets[model_key]
    expected_features = ml_assets.get(feature_key)
    encoders = ml_assets.get("label_encoders", {})

    try:
        # Convert input JSON payload dict to Pandas DataFrame
        df = pd.DataFrame([payload])

        # Apply label encoders for categorical columns if encoders exist
        if isinstance(encoders, dict):
            for col, encoder in encoders.items():
                if col in df.columns:
                    try:
                        df[col] = encoder.transform(df[col].astype(str))
                    except Exception:
                        pass  # Skip if transform fails or non-matching string

        # Align features if specific feature columns were saved
        if expected_features is not None and isinstance(expected_features, (list, pd.Index, np.ndarray)):
            for col in expected_features:
                if col not in df.columns:
                    df[col] = 0.0  # Fill missing expected features with 0.0
            df = df[expected_features]

        # Execute prediction
        raw_prediction = model.predict(df)

        # Convert numpy types/arrays to standard Python JSON types
        if hasattr(raw_prediction, "tolist"):
            prediction_output = raw_prediction.tolist()
        else:
            prediction_output = raw_prediction

        return {
            "status": "success",
            "model_name": model_key,
            "prediction": prediction_output
        }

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
    """Health check endpoint to verify loaded models and microservice status."""
    return {
        "status": "healthy",
        "loaded_assets_count": len(ml_assets),
        "available_assets": list(ml_assets.keys())
    }


@app.post("/predict/model-1", tags=["Predictions"], summary="Predict Model 1 (Priority)")
async def predict_model_1(payload: Model1Input):
    """
    POST endpoint for Model 1 (Priority Model).
    Accepts JSON input, converts to DataFrame, applies pre-loaded encoders, and runs prediction.
    """
    return execute_inference("priority_model", "priority_features", payload.model_dump())


@app.post("/predict/model-2", tags=["Predictions"], summary="Predict Model 2 (Failure Risk)")
async def predict_model_2(payload: Model2Input):
    """
    POST endpoint for Model 2 (Failure Risk Model).
    Accepts JSON input, converts to DataFrame, applies pre-loaded encoders, and runs prediction.
    """
    return execute_inference("failure_risk_model", "failure_risk_features", payload.model_dump())


@app.post("/predict/model-3", tags=["Predictions"], summary="Predict Model 3 (Corridor)")
async def predict_model_3(payload: Model3Input):
    """
    POST endpoint for Model 3 (Corridor Model).
    Accepts JSON input, converts to DataFrame, applies pre-loaded encoders, and runs prediction.
    """
    return execute_inference("corridor_model", "corridor_features", payload.model_dump())


@app.post("/predict/model-4", tags=["Predictions"], summary="Predict Model 4 (Resource)")
async def predict_model_4(payload: Model4Input):
    """
    POST endpoint for Model 4 (Resource Allocation Model).
    Accepts JSON input, converts to DataFrame, applies pre-loaded encoders, and runs prediction.
    """
    return execute_inference("resource_model", "resource_features", payload.model_dump())


@app.post("/predict/model-5", tags=["Predictions"], summary="Predict Model 5 (Duration)")
async def predict_model_5(payload: Model5Input):
    """
    POST endpoint for Model 5 (Duration Model).
    Accepts JSON input, converts to DataFrame, applies pre-loaded encoders, and runs prediction.
    """
    return execute_inference("duration_model", "duration_features", payload.model_dump())


@app.post("/predict/model-6", tags=["Predictions"], summary="Predict Model 6 (Overrun)")
async def predict_model_6(payload: Model6Input):
    """
    POST endpoint for Model 6 (Overrun Risk Model).
    Accepts JSON input, converts to DataFrame, applies pre-loaded encoders, and runs prediction.
    """
    return execute_inference("overrun_model", "overrun_features", payload.model_dump())
