"""
app/main.py — FastAPI entry point.

Startup sequence:
  1. Load settings
  2. Load all 6 ML model wrappers
  3. Validate CP-SAT is available
  4. Validate component readiness
  5. Construct pipeline, aggregator, and orchestrator
  6. Register exception handlers
  7. Mount routes

All model wrappers and the orchestrator are stored on app.state so that
route handlers and health checks can access them without global variables.
"""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.exceptions.handlers import register_handlers
from app.models.model_1.wrapper import Model1Wrapper
from app.models.model_2.wrapper import Model2Wrapper
from app.models.model_3.wrapper import Model3Wrapper
from app.models.model_4.wrapper import Model4Wrapper
from app.models.model_5.wrapper import Model5Wrapper
from app.models.model_6.wrapper import Model6Wrapper
from app.optimizer.cp_sat.wrapper import CPSATWrapper
from app.orchestrator.orchestrator import Orchestrator
from app.orchestrator.pipeline import OrchestratorPipeline
from app.services.aggregator import Aggregator

# Configure structured logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load all models and validate readiness on startup."""
    settings = get_settings()
    logger.info(
        "ML Orchestrator starting — version=%s env=%s",
        settings.orchestrator_version,
        settings.app_env,
    )

    # ── Instantiate and load model wrappers ────────────────────────────────────
    model1 = Model1Wrapper(settings.model_1_path)
    model2 = Model2Wrapper(settings.model_2_path)
    model3 = Model3Wrapper(settings.model_3_path)
    model4 = Model4Wrapper(settings.model_4_path)
    model5 = Model5Wrapper(settings.model_5_path)
    model6 = Model6Wrapper(settings.model_6_path)

    for wrapper in [model1, model2, model3, model4, model5, model6]:
        try:
            wrapper.load()
        except Exception as exc:
            logger.error("Failed to load %s: %s", wrapper.MODEL_NAME, exc)

    # ── Instantiate CP-SAT wrapper ─────────────────────────────────────────────
    cp_sat = CPSATWrapper(max_runtime_s=settings.cp_sat_max_runtime_s)

    # ── Validate component readiness ───────────────────────────────────────────
    from app.api.schemas.common import ComponentName, ComponentStatus
    from app.orchestrator.dependencies import validate_component_readiness

    statuses = {
        ComponentName.ORCHESTRATOR: ComponentStatus.READY,
        ComponentName.MODEL_1: model1.health().status,
        ComponentName.MODEL_2: model2.health().status,
        ComponentName.MODEL_3: model3.health().status,
        ComponentName.MODEL_4: model4.health().status,
        ComponentName.MODEL_5: model5.health().status,
        ComponentName.MODEL_6: model6.health().status,
        ComponentName.CP_SAT: cp_sat.health().status,
    }

    unready = [name for name, status in statuses.items() if status != ComponentStatus.READY]
    if unready:
        logger.warning(
            "Components not ready: %s — service will start but orchestration may fail",
            [n.value for n in unready],
        )
    else:
        logger.info("All 8 components are READY")

    # ── Wire up dependencies ───────────────────────────────────────────────────
    pipeline = OrchestratorPipeline(
        model1=model1,
        model2=model2,
        model3=model3,
        model4=model4,
        model5=model5,
        model6=model6,
        cp_sat=cp_sat,
    )
    aggregator = Aggregator()
    orchestrator = Orchestrator(pipeline=pipeline, aggregator=aggregator)

    # ── Store on app.state ─────────────────────────────────────────────────────
    app.state.settings = settings
    app.state.model1 = model1
    app.state.model2 = model2
    app.state.model3 = model3
    app.state.model4 = model4
    app.state.model5 = model5
    app.state.model6 = model6
    app.state.cp_sat = cp_sat
    app.state.orchestrator = orchestrator

    logger.info(
        "ML Orchestrator ready — listening on %s:%d",
        settings.host,
        settings.port,
    )

    yield  # Application is running

    logger.info("ML Orchestrator shutting down")


# ── Application factory ────────────────────────────────────────────────────────

def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="Railway ML Orchestrator",
        description=(
            "RailwayBlockAI V1 ML Orchestrator — "
            "POST /api/v1/orchestrate and GET /health"
        ),
        version="1.0.0",
        docs_url="/docs" if settings.app_env != "production" else None,
        redoc_url="/redoc" if settings.app_env != "production" else None,
        lifespan=lifespan,
    )

    # ── CORS (only used if direct browser access is needed in development) ─────
    if settings.app_env == "development":
        app.add_middleware(
            CORSMiddleware,
            allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
            allow_credentials=False,
            allow_methods=["GET", "POST"],
            allow_headers=["Authorization", "Content-Type", "X-Request-Id", "X-Contract-Version"],
        )

    # ── Exception handlers ─────────────────────────────────────────────────────
    register_handlers(app)

    # ── Routes ────────────────────────────────────────────────────────────────
    from app.api.routes.health import router as health_router
    from app.api.routes.planning import router as planning_router
    from app.api.routes.models import router as models_router

    app.include_router(health_router)
    app.include_router(planning_router)
    app.include_router(models_router)  # Sections 7.1–7.7 individual model endpoints

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.app_env == "development",
        log_level="info",
    )
