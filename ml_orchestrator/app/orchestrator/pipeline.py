"""
app/orchestrator/pipeline.py — Model inference runner & feature feed to solver.

Orchestrates the sequential execution of Models 1–6 and then the CP-SAT
solver. Each model receives only its declared upstream inputs; no raw model
outputs cross the service boundary.

Internal flow:
  1. Extract features from the canonical PlanningRequest
  2. Run Model 1 → risk scores per task
  3. Run Model 2 → adjusted durations per task
  4. Run Model 3 → delay impact per section/window
  5. Run Model 4 → freight confidence scores
  6. Run Model 5 → resource utilization/sizing
  7. Run Model 6 → conflict penalties between tasks
  8. Build CP-SAT problem spec from all model outputs
  9. Run CP-SAT solver
  10. Return (CPSATResult, List[ComponentResult])
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

from app.api.schemas.common import ComponentName, PipelineComponentStatus
from app.api.schemas.request import PlanningRequest
from app.api.schemas.response import ComponentResult
from app.models.model_1.wrapper import Model1Input, Model1Output, Model1Wrapper
from app.models.model_2.wrapper import Model2Input, Model2Output, Model2Wrapper
from app.models.model_3.wrapper import FreightWindow, Model3Input, Model3Output, Model3Wrapper, MovementWindow
from app.models.model_4.wrapper import Model4Input, Model4Output, Model4Wrapper
from app.models.model_5.wrapper import Model5Input, Model5Output, Model5Wrapper
from app.models.model_6.wrapper import Model6Output, Model6TaskSpec, Model6Wrapper
from app.optimizer.cp_sat.wrapper import (
    CPSATResult,
    CPSATWrapper,
    ResourceSpec,
    TaskSpec,
    rfc3339_to_minutes,
)

logger = logging.getLogger(__name__)


@dataclass
class PipelineResult:
    cp_sat_result: CPSATResult
    component_results: List[ComponentResult]


class OrchestratorPipeline:
    """
    Runs the 6-model + CP-SAT pipeline.

    All wrapper instances are injected at construction time (from app state).
    """

    def __init__(
        self,
        model1: Model1Wrapper,
        model2: Model2Wrapper,
        model3: Model3Wrapper,
        model4: Model4Wrapper,
        model5: Model5Wrapper,
        model6: Model6Wrapper,
        cp_sat: CPSATWrapper,
    ) -> None:
        self._m1 = model1
        self._m2 = model2
        self._m3 = model3
        self._m4 = model4
        self._m5 = model5
        self._m6 = model6
        self._cpsat = cp_sat

    def run(self, request: PlanningRequest) -> PipelineResult:
        """Execute the full pipeline and return results."""
        component_results: List[ComponentResult] = []

        # Epoch = planningWindow.start for time arithmetic
        epoch = _parse_rfc3339(request.planningContext.planningWindow.start)

        # ── Derive historical stats per (department, section) ─────────────────
        hist_stats = _compute_historical_stats(request)

        # ── Model 1: Risk scores ───────────────────────────────────────────────
        m1_inputs = _build_m1_inputs(request, hist_stats)
        m1_outputs, m1_result = self._run_model(self._m1, m1_inputs, ComponentName.MODEL_1)
        component_results.append(m1_result)
        risk_by_task: Dict[str, Model1Output] = {o.task_id: o for o in m1_outputs}

        # ── Model 2: Duration estimates ────────────────────────────────────────
        m2_inputs = _build_m2_inputs(request, hist_stats)
        m2_outputs, m2_result = self._run_model(self._m2, m2_inputs, ComponentName.MODEL_2)
        component_results.append(m2_result)
        duration_by_task: Dict[str, Model2Output] = {o.task_id: o for o in m2_outputs}

        # ── Model 3: Delay impact (one input per task as a block candidate) ───
        m3_inputs = _build_m3_inputs(request, duration_by_task, epoch)
        m3_outputs, m3_result = self._run_model(self._m3, m3_inputs, ComponentName.MODEL_3)
        component_results.append(m3_result)

        # ── Model 4: Freight confidence ────────────────────────────────────────
        m4_inputs = _build_m4_inputs(request)
        m4_outputs, m4_result = self._run_model(self._m4, m4_inputs, ComponentName.MODEL_4)
        component_results.append(m4_result)

        # ── Model 5: Resource sizing ───────────────────────────────────────────
        m5_inputs = _build_m5_inputs(request)
        m5_outputs, m5_result = self._run_model(self._m5, m5_inputs, ComponentName.MODEL_5)
        component_results.append(m5_result)
        sizing_by_resource: Dict[str, Model5Output] = {o.resource_id: o for o in m5_outputs}

        # ── Model 6: Conflict penalties ────────────────────────────────────────
        m6_task_specs = _build_m6_inputs(request, risk_by_task)
        t6_start = time.monotonic()
        m6_output = self._m6.predict(m6_task_specs)
        t6_end = time.monotonic()
        component_results.append(ComponentResult(
            name=ComponentName.MODEL_6,
            status=PipelineComponentStatus.SUCCEEDED,
            durationMs=int((t6_end - t6_start) * 1000),
            version=self._m6.VERSION,
        ))

        # ── Build CP-SAT problem ───────────────────────────────────────────────
        task_specs = _build_task_specs(
            request, epoch, duration_by_task, risk_by_task, m6_output
        )
        resource_specs = _build_resource_specs(request, epoch, sizing_by_resource)

        # ── Run CP-SAT ────────────────────────────────────────────────────────
        t_cpsat_start = time.monotonic()
        cp_result = self._cpsat.solve(task_specs, resource_specs, epoch)
        t_cpsat_end = time.monotonic()
        component_results.append(ComponentResult(
            name=ComponentName.CP_SAT,
            status=PipelineComponentStatus.SUCCEEDED,
            durationMs=cp_result.solve_duration_ms,
            version=self._cpsat.VERSION,
        ))

        logger.info(
            "Pipeline complete: cp_sat_status=%s blocks=%d unscheduled=%d",
            cp_result.status,
            len(cp_result.scheduled_blocks),
            len(cp_result.unscheduled),
        )

        return PipelineResult(
            cp_sat_result=cp_result,
            component_results=component_results,
        )

    def _run_model(self, wrapper, inputs, component_name: ComponentName):
        """Run a model wrapper and capture timing."""
        t_start = time.monotonic()
        try:
            outputs = wrapper.predict(inputs)
        except Exception as exc:
            from app.exceptions import ModelExecutionError
            raise ModelExecutionError(component_name.value, str(exc)) from exc
        t_end = time.monotonic()
        result = ComponentResult(
            name=component_name,
            status=PipelineComponentStatus.SUCCEEDED,
            durationMs=int((t_end - t_start) * 1000),
            version=wrapper.VERSION,
        )
        return outputs, result


# ── Feature extraction helpers ─────────────────────────────────────────────────

def _parse_rfc3339(s: str) -> datetime:
    """Parse RFC 3339 string to timezone-aware datetime."""
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def _compute_historical_stats(request: PlanningRequest) -> dict:
    """
    Pre-compute per-(department, sectionId) historical block statistics
    from historicalBlocks array. Returns a nested dict.
    """
    stats: Dict[Tuple, dict] = {}
    for h in request.historicalBlocks:
        key = (h.department, h.sectionId)
        if key not in stats:
            stats[key] = {"overruns": 0, "total": 0, "extra_min": 0, "trains": 0}
        stats[key]["total"] += 1
        if h.blockOverrun:
            stats[key]["overruns"] += 1
        if h.actualDurationMin and h.requestedDurationMin:
            extra = max(h.actualDurationMin - h.requestedDurationMin, 0)
            stats[key]["extra_min"] += extra
        stats[key]["trains"] += h.trainsAffected

    # Normalize
    result = {}
    for key, s in stats.items():
        total = s["total"]
        result[key] = {
            "overrun_rate": s["overruns"] / total if total > 0 else 0.0,
            "avg_extra_min": s["extra_min"] / total if total > 0 else 0.0,
            "avg_trains_affected": s["trains"] / total if total > 0 else 0.0,
        }
    return result


def _asset_map(request: PlanningRequest) -> dict:
    return {a.assetId: a for a in request.assets}


def _build_m1_inputs(request: PlanningRequest, hist_stats: dict) -> List[Model1Input]:
    assets = _asset_map(request)
    now = _parse_rfc3339(request.requestedAt)
    inputs = []
    for task in request.maintenanceTasks:
        asset = assets.get(task.assetId)
        key = (task.department, task.sectionId)
        hs = hist_stats.get(key, {})

        days_since_inspection = None
        days_since_maintenance = None
        if asset:
            if asset.lastInspectionAt:
                try:
                    last_insp = _parse_rfc3339(asset.lastInspectionAt)
                    days_since_inspection = (now - last_insp).days
                except Exception:
                    pass
            if asset.lastMaintenanceAt:
                try:
                    last_maint = _parse_rfc3339(asset.lastMaintenanceAt)
                    days_since_maintenance = (now - last_maint).days
                except Exception:
                    pass

        inputs.append(Model1Input(
            task_id=task.taskId,
            defect_severity=task.defectSeverity.value,
            inspection_score=asset.inspectionScore if asset else None,
            condition=asset.condition if asset else None,
            days_since_inspection=days_since_inspection,
            days_since_maintenance=days_since_maintenance,
            historical_overrun_rate=hs.get("overrun_rate", 0.0),
            trains_affected_avg=hs.get("avg_trains_affected", 0.0),
        ))
    return inputs


def _build_m2_inputs(request: PlanningRequest, hist_stats: dict) -> List[Model2Input]:
    assets = _asset_map(request)
    inputs = []
    for task in request.maintenanceTasks:
        asset = assets.get(task.assetId)
        key = (task.department, task.sectionId)
        hs = hist_stats.get(key, {})
        inputs.append(Model2Input(
            task_id=task.taskId,
            requested_duration_min=task.requestedDurationMin,
            requested_crew_size=task.requestedCrewSize,
            defect_severity=task.defectSeverity.value,
            condition=asset.condition if asset else None,
            historical_overrun_rate=hs.get("overrun_rate", 0.0),
            historical_avg_overrun_min=hs.get("avg_extra_min", 0.0),
            machine_required=task.machineRequired,
        ))
    return inputs


def _build_m3_inputs(
    request: PlanningRequest,
    duration_by_task: Dict[str, Model2Output],
    epoch: datetime,
) -> List[Model3Input]:
    movements = [
        MovementWindow(
            movement_id=m.movementId,
            section_id=m.sectionId,
            entry_time=m.entryTime,
            exit_time=m.exitTime,
            delay_minutes=m.delayMinutes,
        )
        for m in request.trainMovements
    ]
    forecasts = [
        FreightWindow(
            forecast_id=f.forecastId,
            section_id=f.sectionId,
            entry_time=f.entryTime,
            exit_time=f.exitTime,
            confidence=f.confidence if f.confidence is not None else 0.7,
            delay_minutes=f.delayMinutes,
        )
        for f in request.freightForecasts
    ]

    inputs = []
    for task in request.maintenanceTasks:
        dur = duration_by_task.get(task.taskId)
        est_dur = dur.adjusted_duration_min if dur else task.requestedDurationMin
        inputs.append(Model3Input(
            block_id=task.taskId,
            section_id=task.sectionId,
            start_time=task.earliestStart,
            end_time=task.latestFinish,
            movements=movements,
            forecasts=forecasts,
        ))
    return inputs


def _build_m4_inputs(request: PlanningRequest) -> List[Model4Input]:
    now = _parse_rfc3339(request.requestedAt)
    inputs = []
    for fc in request.freightForecasts:
        age_hours = 0.0
        try:
            gen_at = _parse_rfc3339(fc.forecastGeneratedAt)
            age_hours = (now - gen_at).total_seconds() / 3600.0
        except Exception:
            pass
        inputs.append(Model4Input(
            forecast_id=fc.forecastId,
            train_id=fc.trainId,
            section_id=fc.sectionId,
            original_confidence=fc.confidence,
            delay_minutes=fc.delayMinutes,
            forecast_age_hours=max(age_hours, 0.0),
        ))
    return inputs


def _build_m5_inputs(request: PlanningRequest) -> List[Model5Input]:
    # Use the first task per resource type as a proxy for workload characteristics
    if not request.maintenanceTasks:
        return []
    first_task = request.maintenanceTasks[0]
    inputs = []
    for res in request.resources:
        inputs.append(Model5Input(
            resource_id=res.resourceId,
            resource_type=res.resourceType.value,
            capacity=res.capacity,
            status=res.status.value,
            skills=list(res.skills),
            requested_crew_size=first_task.requestedCrewSize,
            task_duration_min=first_task.requestedDurationMin,
            task_defect_severity=first_task.defectSeverity.value,
        ))
    return inputs


def _build_m6_inputs(
    request: PlanningRequest, risk_by_task: Dict[str, Model1Output]
) -> List[Model6TaskSpec]:
    return [
        Model6TaskSpec(
            task_id=task.taskId,
            section_id=task.sectionId,
            department=task.department.value,
            traffic_block_required=task.trafficBlockRequired,
            disconnection_required=task.disconnectionRequired,
            power_block_required=task.powerBlockRequired,
            tower_wagon_required=task.towerWagonRequired,
            defect_severity=task.defectSeverity.value,
            risk_score=risk_by_task[task.taskId].risk_score if task.taskId in risk_by_task else 0.5,
        )
        for task in request.maintenanceTasks
    ]


def _build_task_specs(
    request: PlanningRequest,
    epoch: datetime,
    duration_by_task: Dict[str, Model2Output],
    risk_by_task: Dict[str, Model1Output],
    m6_output: Model6Output,
) -> List[TaskSpec]:
    specs = []
    for task in request.maintenanceTasks:
        dur = duration_by_task.get(task.taskId)
        adjusted_dur = dur.adjusted_duration_min if dur else task.requestedDurationMin
        risk = risk_by_task.get(task.taskId)
        priority_weight = risk.priority_weight if risk else 5.0
        conflict_penalty = m6_output.per_task_penalty.get(task.taskId, 0.0)

        earliest_min = rfc3339_to_minutes(epoch, task.earliestStart)
        latest_min = rfc3339_to_minutes(epoch, task.latestFinish)

        specs.append(TaskSpec(
            task_id=task.taskId,
            section_id=task.sectionId,
            earliest_start_min=max(earliest_min, 0),
            latest_finish_min=max(latest_min, adjusted_dur),
            adjusted_duration_min=adjusted_dur,
            traffic_block_required=task.trafficBlockRequired,
            disconnection_required=task.disconnectionRequired,
            power_block_required=task.powerBlockRequired,
            tower_wagon_required=task.towerWagonRequired,
            priority_weight=priority_weight,
            conflict_penalty=conflict_penalty,
        ))
    return specs


def _build_resource_specs(
    request: PlanningRequest,
    epoch: datetime,
    sizing_by_resource: Dict[str, Model5Output],
) -> List[ResourceSpec]:
    specs = []
    for res in request.resources:
        sizing = sizing_by_resource.get(res.resourceId)
        recommended = sizing.recommended_units if sizing else res.capacity

        for avail in res.availability:
            avail_from_min = rfc3339_to_minutes(epoch, avail.availableFrom)
            avail_to_min = rfc3339_to_minutes(epoch, avail.availableTo)
            specs.append(ResourceSpec(
                resource_id=res.resourceId,
                resource_type=res.resourceType.value,
                skills=list(res.skills),
                capacity=res.capacity,
                available_from_min=avail_from_min,
                available_to_min=avail_to_min,
                recommended_units=recommended,
            ))

        # If no explicit availability windows, assume always available in planning horizon
        if not res.availability:
            epoch_start = rfc3339_to_minutes(epoch, request.planningContext.planningWindow.start)
            epoch_end = rfc3339_to_minutes(epoch, request.planningContext.planningWindow.end)
            specs.append(ResourceSpec(
                resource_id=res.resourceId,
                resource_type=res.resourceType.value,
                skills=list(res.skills),
                capacity=res.capacity,
                available_from_min=epoch_start,
                available_to_min=epoch_end,
                recommended_units=recommended,
            ))

    return specs
