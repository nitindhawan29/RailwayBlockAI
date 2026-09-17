"""
app/main.py — FastAPI entry point.

Startup sequence:
  1. Load settings
  2. Instantiate ModelArtifactStore and load all 15 pkl artifacts
  3. Inject store into all 6 model wrappers; call wrapper.load()
  4. Validate CP-SAT is available
  5. Log readiness (READY/DEGRADED/NOT_READY per component)
  6. Construct pipeline, aggregator, and orchestrator
  7. Register exception handlers
  8. Mount routes

All model wrappers, the artifact store, and the orchestrator are stored on
app.state so route handlers and health checks can access them.
"""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.exceptions.handlers import register_handlers
from app.ml_artifacts import ModelArtifactStore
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

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load all artifacts and validate readiness on startup."""
    settings = get_settings()
    logger.info(
        "ML Orchestrator starting — version=%s env=%s",
        settings.orchestrator_version,
        settings.app_env,
    )

    # ── Load all 15 pkl artifacts via shared ModelArtifactStore ───────────────
    store = ModelArtifactStore(models_dir=settings.models_dir)
    store.load()

    missing = store.missing_artifacts()
    if missing:
        logger.warning(
            "Missing ML artifacts (%d): %s — wrappers will use heuristic fallback",
            len(missing), missing,
        )
    else:
        logger.info(
            "All %d ML artifacts loaded from %s",
            store.loaded_count(), settings.models_dir,
        )

    # ── Instantiate model wrappers with injected store ─────────────────────────
    model1 = Model1Wrapper(store=store)
    model2 = Model2Wrapper(store=store)
    model3 = Model3Wrapper(store=store)
    model4 = Model4Wrapper(store=store)
    model5 = Model5Wrapper(store=store)
    model6 = Model6Wrapper(store=store)

    for wrapper in [model1, model2, model3, model4, model5, model6]:
        try:
            wrapper.load()
        except Exception as exc:
            logger.error("Failed to load %s: %s", wrapper.MODEL_NAME, exc)

    # ── Instantiate CP-SAT wrapper ─────────────────────────────────────────────
    cp_sat = CPSATWrapper(max_runtime_s=settings.cp_sat_max_runtime_s)

    # ── Log component readiness summary ───────────────────────────────────────
    from app.api.schemas.common import ComponentName, ComponentStatus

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

    ready = [n.value for n, s in statuses.items() if s == ComponentStatus.READY]
    degraded = [n.value for n, s in statuses.items() if s == ComponentStatus.DEGRADED]
    not_ready = [n.value for n, s in statuses.items() if s == ComponentStatus.NOT_READY]

    logger.info("Component status — READY: %s", ready)
    if degraded:
        logger.warning("DEGRADED (heuristic fallback): %s", degraded)
    if not_ready:
        logger.error("NOT_READY (unavailable): %s", not_ready)

    if not degraded and not not_ready:
        logger.info("All 8 components are READY — using real ML artifacts")
    elif not_ready:
        logger.error(
            "Service starting with NOT_READY components — orchestration requests may fail"
        )

    # ── Wire up dependencies ───────────────────────────────────────────────────
    pipeline = OrchestratorPipeline(
        model1=model1,
        model2=model2,
        model3=model3,
        model4=model4,
        model5=model5,
        model6=model6,
        cp_sat=cp_sat,
        store=store,
    )
    aggregator = Aggregator()
    orchestrator = Orchestrator(pipeline=pipeline, aggregator=aggregator)

    # ── Store on app.state ─────────────────────────────────────────────────────
    app.state.settings = settings
    app.state.artifact_store = store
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

    # ── CORS (only used in development) ───────────────────────────────────────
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
