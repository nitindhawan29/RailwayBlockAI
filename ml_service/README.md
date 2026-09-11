# 🚀 ML Model Serving Microservice — Backend Handoff Guide

This repository contains a production-ready **FastAPI** microservice packaged with **Docker** for serving **6 Machine Learning models** (backed by 15 `.pkl` asset files including models, feature lists, label encoders, and lookup datasets).

The microservice automatically pre-loads all 15 `.pkl` files **once** into memory at application startup using FastAPI's async `lifespan` context manager, ensuring zero per-request file loading overhead and maximum inference throughput.

---

## 📁 Directory Structure

Organize your project folder as follows before running or deploying:

```
ml_service/
├── models/                         # Contains all 15 pre-trained .pkl files
│   ├── priority_model.pkl          # Model 1
│   ├── priority_features.pkl
│   ├── failure_risk_model.pkl      # Model 2
│   ├── failure_risk_features.pkl
│   ├── corridor_model.pkl          # Model 3
│   ├── corridor_features.pkl
│   ├── resource_model.pkl          # Model 4
│   ├── resource_features.pkl
│   ├── duration_model.pkl          # Model 5
│   ├── duration_features.pkl
│   ├── overrun_model.pkl           # Model 6
│   ├── overrun_features.pkl
│   ├── label_encoders.pkl          # Categorical encoders
│   ├── sections_df.pkl             # Reference dataset
│   └── section_traffic.pkl         # Reference traffic dataset
├── main.py                         # FastAPI microservice application
├── requirements.txt                # Python dependencies
├── Dockerfile                      # Production Docker container configuration
└── README.md                       # Documentation for Backend Team
```

---

## 💻 Option A: Run Locally (Without Docker)

If you do not have Docker installed, you can run the microservice directly with Python on your machine:

### 1. Install Dependencies
Open a terminal in the project directory and run:

```bash
pip install -r requirements.txt
```

### 2. Start the FastAPI Server
Run the Uvicorn server:

```bash
uvicorn main:app --reload --port 8000
```

The server will start at **`http://127.0.0.1:8000`** and pre-load all 15 ML `.pkl` files into memory.

---

## 🐳 Option B: Run with Docker (For Production / Backend Server)

### Prerequisites
- Ensure **Docker** and **Docker Desktop** are installed and running on the target deployment machine.

### 1. Build the Docker Image
```bash
docker build -t ml-model-service:v1 .
```

### 2. Run the Container
```bash
docker run -d -p 8000:8000 --name ml-microservice ml-model-service:v1
```

---

## 📖 API Documentation & Interactive Testing (Swagger UI)

FastAPI automatically generates interactive API documentation.

Once the server is running (either locally via `uvicorn` or in Docker), open your browser and navigate to:

👉 **[http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)**

You can test all endpoints directly from the browser, view JSON request body schemas, and inspect sample responses.

Alternative OpenAPI spec link:
- ReDoc UI: **`http://127.0.0.1:8000/redoc`**

### Run tests

```bash
pip install -r requirements-dev.txt
pytest tests
```

---

## 🔌 API Endpoints Summary

| Endpoint | HTTP Method | Model Target | Description |
|---|---|---|---|
| `/health` | `GET` | System Health | Checks microservice status and list of loaded `.pkl` assets |
| `/predict/model-1` | `POST` | Priority Model | Accepts JSON payload -> Returns priority score |
| `/predict/model-2` | `POST` | Failure Risk Model | Accepts JSON payload -> Returns failure risk prediction |
| `/predict/model-3` | `POST` | Corridor Model | Accepts JSON payload -> Returns corridor impact |
| `/predict/model-4` | `POST` | Resource Model | Accepts JSON payload -> Returns resource allocation |
| `/predict/model-5` | `POST` | Duration Model | Accepts JSON payload -> Returns expected duration |
| `/predict/model-6` | `POST` | Overrun Model | Accepts JSON payload -> Returns overrun risk |
| `/resources/match` | `POST` | Resource Model | Canonical advisory Resource matching |
| `/models/status` | `GET` | System Status | Reports model readiness and versions |

---

## 🧪 Testing with cURL / Postman

### Health Check
```bash
curl -X GET http://127.0.0.1:8000/health
```

### Example POST Prediction Request (Model 1)
```bash
curl -X POST "http://127.0.0.1:8000/predict/model-1" \
     -H "Content-Type: application/json" \
     -d '{
           "feature_1": 10.5,
           "feature_2": 3.2,
           "feature_3": "high"
         }'
```

### Expected Response JSON
```json
{
  "status": "success",
  "model_name": "priority_model",
  "prediction": [1.0]
}
```

---

## 🛠️ How to Customize Input Fields

The input field schemas are defined in `main.py` using `Pydantic` `BaseModel` classes:
- `Model1Input`
- `Model2Input`
- `Model3Input`
- `Model4Input`
- `Model5Input`
- `Model6Input`

To modify expected feature names and types for any model, update the fields inside `main.py`. The prediction pipeline automatically maps incoming JSON fields to DataFrame columns and handles missing values or column ordering automatically.

## Frozen Duration and Overrun v1 contracts

Both models are independent. The Overrun model does not receive or require the
Duration model's `predictedDurationMin` output.

`POST /predict/model-5` and `POST /predict/model-6` require `department` and
`requestedDurationMin`. They accept these optional fields with the FastAPI
defaults shown here:

| JSON field | Default | Model feature |
|---|---:|---|
| `previousConditionPoor` | `0` | `previous_condition_poor` |
| `crewSize` | `10.0` | `crew_size` |
| `numberOfTasks` | `1.0` | `number_of_tasks` |
| `timeOfDay` | `9.0` | `time_of_day` |
| `historicalProductivity` | `0.8` | `historical_productivity` |
| `lengthKm` | `10.0` | `length_km` |
| `lineType` | `"Double"` | `line_type_encoded` |
| `electrified` | `"Yes"` | `electrified_encoded` |

Duration returns exactly `status`, `model_name`, `model_version`, and
`predictedDurationMin`; its current version is `duration-v1`. Overrun returns
exactly `status`, `model_name`, `model_version`, `overrunProbability`, and
`riskClass`; its current version is `overrun-v1`, and its classes are `LOW`,
`MEDIUM`, and `HIGH`. Neither v1 response currently includes drivers or
reasons.

The Node adapter validates a positive numeric Duration result and uses
nearest-minute rounding if a future model returns a fractional value. The
current `duration-v1` FastAPI implementation already returns whole minutes.

## CP-SAT optimized planning

`GET /optimizer/status` reports optimizer readiness and the five-minute slot
resolution. `POST /optimize/plan` accepts the strict camelCase
`PlanningRequest` contract defined in `optimizer/schemas.py`.

Node sends domain timestamps, task and resource IDs, durations, scores,
probabilities, corridor windows, resource availability windows, and traffic
records. Python owns time-grid conversion, upward duration rounding, the risk
buffer, candidate grouping, resource and section constraints, strategy
objective configuration, and the solver timeout. Successful responses use
`OPTIMAL` or `FEASIBLE`; `INFEASIBLE` and `UNKNOWN` never fabricate blocks.
The current solver contract version is `cp-sat-v1`.
The Node HTTP timeout is never shorter than the per-run solver budget plus
`OPTIMIZER_HTTP_SAFETY_MARGIN_MS`.

Stage 20 extends the same endpoint with `mode: "REPLAN"`, a required
timezone-aware `effectiveAt`, authoritative `fixedBlocks`, and a strict
`disruptions` object containing `unavailableResources` and
`unavailableSectionIntervals`. Fixed blocks remain hard section and resource
occupancies. Resource outages are subtracted from each matching resource's
availability windows; delayed-train and disrupted-block Section intervals are
hard exclusions for movable candidates. The default `mode: "NORMAL"`
preserves Stage 16 behavior and the response remains the unchanged `cp-sat-v1`
contract.
