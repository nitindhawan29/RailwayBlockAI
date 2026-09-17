"""
app/orchestrator/pipeline.py — Model inference runner & feature feed to solver.

Orchestrates the sequential execution of Models 1–6 and then the CP-SAT
solver. Each model receives only its declared upstream inputs per the Feature
Derivation Matrix in the implementation plan.

Explicit dependency flow:
  M1 → priority_weight       (CP-SAT objective term 1)
  M2 → failure_risk          (CP-SAT objective term 2)
  M3 → corridor_penalty      (CP-SAT objective term 3, per section)
  M4 → availability_prob     (CP-SAT resource matching & term 4)
  M5 → adjusted_duration_min (CP-SAT task interval width)
  M6 → overrun_probability   (CP-SAT objective term 5)

All six model outputs actively participate in either the task/resource specs
or the CP-SAT objective. No model output is discarded.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from app.api.schemas.common import ComponentName, PipelineComponentStatus
from app.api.schemas.request import PlanningRequest
from app.api.schemas.response import ComponentResult
from app.models.model_1.wrapper import Model1Input, Model1Output, Model1Wrapper
from app.models.model_2.wrapper import Model2Input, Model2Output, Model2Wrapper
from app.models.model_3.wrapper import Model3Input, Model3Output, Model3Wrapper
from app.models.model_4.wrapper import Model4Input, Model4Output, Model4Wrapper
from app.models.model_5.wrapper import Model5Input, Model5Output, Model5Wrapper
from app.models.model_6.wrapper import Model6Input, Model6Output, Model6Wrapper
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
        store=None,
    ) -> None:
        self._m1 = model1
        self._m2 = model2
        self._m3 = model3
        self._m4 = model4
        self._m5 = model5
        self._m6 = model6
        self._cpsat = cp_sat
        self._store = store  # ModelArtifactStore for section/traffic lookups

    def run(self, request: PlanningRequest) -> PipelineResult:
        """Execute the full pipeline and return results."""
        component_results: List[ComponentResult] = []

        # Epoch = planningWindow.start for time arithmetic
        epoch = _parse_rfc3339(request.planningContext.planningWindow.start)

        # ── Pre-compute shared contextual data ────────────────────────────────
        hist_stats = _compute_historical_stats(request)
        section_map = {s.sectionId: s for s in request.sections}
        asset_map = {a.assetId: a for a in request.assets}
        tasks_per_section = _count_tasks_per_section(request)

        # ── Model 1: Priority scores per task ─────────────────────────────────
        m1_inputs = _build_m1_inputs(request, hist_stats, asset_map, section_map, self._store)
        m1_outputs, m1_result = self._run_model(self._m1, m1_inputs, ComponentName.MODEL_1)
        component_results.append(m1_result)
        priority_by_task: Dict[str, Model1Output] = {o.task_id: o for o in m1_outputs}

        # ── Model 2: Asset failure risk per task ──────────────────────────────
        m2_inputs = _build_m2_inputs(request, hist_stats, asset_map, section_map, self._store)
        m2_outputs, m2_result = self._run_model(self._m2, m2_inputs, ComponentName.MODEL_2)
        component_results.append(m2_result)
        failure_by_task: Dict[str, Model2Output] = {o.task_id: o for o in m2_outputs}

        # ── Model 3: Corridor availability per section ────────────────────────
        m3_inputs = _build_m3_inputs(request, section_map, self._store)
        m3_outputs, m3_result = self._run_model(self._m3, m3_inputs, ComponentName.MODEL_3)
        component_results.append(m3_result)
        corridor_by_section: Dict[int, Model3Output] = {o.section_id: o for o in m3_outputs}

        # ── Model 4: Resource availability probability per resource ───────────
        m4_inputs = _build_m4_inputs(request, section_map)
        m4_outputs, m4_result = self._run_model(self._m4, m4_inputs, ComponentName.MODEL_4)
        component_results.append(m4_result)
        avail_by_resource: Dict[str, Model4Output] = {o.resource_id: o for o in m4_outputs}

        # ── Model 5: Block duration prediction per task ───────────────────────
        m5_inputs = _build_m5_inputs(request, hist_stats, asset_map, section_map,
                                     tasks_per_section, self._store)
        m5_outputs, m5_result = self._run_model(self._m5, m5_inputs, ComponentName.MODEL_5)
        component_results.append(m5_result)
        duration_by_task: Dict[str, Model5Output] = {o.task_id: o for o in m5_outputs}

        # ── Model 6: Overrun probability per task ─────────────────────────────
        m6_inputs = _build_m6_inputs(request, hist_stats, asset_map, section_map,
                                     tasks_per_section, self._store)
        m6_outputs, m6_result = self._run_model(self._m6, m6_inputs, ComponentName.MODEL_6)
        component_results.append(m6_result)
        overrun_by_task: Dict[str, Model6Output] = {o.task_id: o for o in m6_outputs}

        # ── Build CP-SAT problem ──────────────────────────────────────────────
        task_specs = _build_task_specs(
            request, epoch,
            priority_by_task, failure_by_task, corridor_by_section,
            duration_by_task, overrun_by_task,
        )
        resource_specs = _build_resource_specs(request, epoch, avail_by_resource)

        # ── Run CP-SAT ────────────────────────────────────────────────────────
        cp_result = self._cpsat.solve(task_specs, resource_specs, epoch)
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

        return PipelineResult(cp_sat_result=cp_result, component_results=component_results)

    def _run_model(self, wrapper, inputs, component_name: ComponentName):
        """Run a model wrapper and capture timing. Raises ModelExecutionError on failure."""
        t_start = time.monotonic()
        try:
            outputs = wrapper.predict(inputs)
        except Exception as exc:
            from app.exceptions import ModelExecutionError
            t_end = time.monotonic()
            # Record FAILED result then re-raise so pipeline can handle it
            result = ComponentResult(
                name=component_name,
                status=PipelineComponentStatus.FAILED,
                durationMs=int((t_end - t_start) * 1000),
                version=getattr(wrapper, "VERSION", None),
            )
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
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _compute_historical_stats(request: PlanningRequest) -> dict:
    """
    Pre-compute per-(department, sectionId) historical block statistics.
    Returns nested dict keyed by (dept.value, sectionId).
    """
    stats: Dict[Tuple, dict] = {}
    for h in request.historicalBlocks:
        key = (h.department.value, h.sectionId)
        if key not in stats:
            stats[key] = {
                "overruns": 0, "total": 0, "extra_min": 0,
                "trains": 0, "failures_30d": 0,
                "actual_sum": 0, "requested_sum": 0,
            }
        s = stats[key]
        s["total"] += 1
        if h.blockOverrun:
            s["overruns"] += 1
        if h.actualDurationMin and h.requestedDurationMin:
            s["extra_min"] += max(h.actualDurationMin - h.requestedDurationMin, 0)
            s["actual_sum"] += h.actualDurationMin
            s["requested_sum"] += h.requestedDurationMin
        s["trains"] += h.trainsAffected
        if h.assetFailedWithin30Days:
            s["failures_30d"] += 1

    result = {}
    for key, s in stats.items():
        total = s["total"]
        req_sum = s["requested_sum"]
        result[key] = {
            "overrun_rate": s["overruns"] / total if total > 0 else 0.0,
            "avg_extra_min": s["extra_min"] / total if total > 0 else 0.0,
            "avg_trains_affected": s["trains"] / total if total > 0 else 0.0,
            "failure_count_30d": float(s["failures_30d"]),
            "failure_count_180d": float(s["failures_30d"] * 3),  # proxy
            "historical_productivity": (
                min(s["actual_sum"] / req_sum, 2.0) if req_sum > 0 else 0.8
            ),
        }
    return result


def _count_tasks_per_section(request: PlanningRequest) -> Dict[int, int]:
    counts: Dict[int, int] = {}
    for task in request.maintenanceTasks:
        counts[task.sectionId] = counts.get(task.sectionId, 0) + 1
    return counts


def _traffic_load_for_section(section_id: int, store) -> float:
    """Compute traffic load from section_traffic artifact."""
    if store is None:
        return 0.0
    row = store.section_traffic_for(section_id)
    if row is None:
        return 0.0
    pass_load = float(row.get("pass_count", 0)) * float(row.get("avg_pass_occ", 0))
    freight_load = float(row.get("freight_count", 0)) * float(row.get("avg_freight_occ", 0))
    return pass_load + freight_load


def _section_attrs(section_id: int, section_map: dict, store) -> Tuple[float, str, str]:
    """Return (length_km, line_type, electrified) for a section."""
    # V1 SectionRecord has distanceKm
    section_rec = section_map.get(section_id)
    if section_rec:
        length_km = section_rec.distanceKm
    else:
        length_km = 10.0
    # line_type and electrified from sections_df artifact
    line_type = "Double"
    electrified = "Yes"
    if store is not None:
        info = store.section_info_for(section_id)
        if info:
            line_type = str(info.get("line_type", "Double"))
            electrified = str(info.get("electrified", "Yes"))
    return length_km, line_type, electrified


def _derive_working_hours(resource) -> str:
    """Derive working-hours string from availability intervals."""
    if not resource.availability:
        return "00:00-24:00"
    try:
        earliest_hour = min(
            _parse_rfc3339(av.availableFrom).hour for av in resource.availability
        )
        latest_hour = max(
            _parse_rfc3339(av.availableTo).hour for av in resource.availability
        )
        return f"{earliest_hour:02d}:00-{latest_hour:02d}:00"
    except Exception:
        return "00:00-24:00"


def _derive_current_location(resource, sections) -> str:
    """Derive current_location section string from currentStationCode."""
    current = resource.currentStationCode or resource.baseStationCode
    if not current:
        return "OTHER"
    for s in sections:
        if s.fromStationCode == current or s.toStationCode == current:
            return f"SEC_{s.fromStationCode}_{s.toStationCode}"
    return f"SEC_{current}_{current}"


# ── Per-model input builders ───────────────────────────────────────────────────

def _build_m1_inputs(request, hist_stats, asset_map, section_map, store) -> List[Model1Input]:
    now = _parse_rfc3339(request.requestedAt)
    inputs = []
    for task in request.maintenanceTasks:
        asset = asset_map.get(task.assetId)
        key = (task.department.value, task.sectionId)
        length_km, line_type, electrified = _section_attrs(task.sectionId, section_map, store)

        days_since_maint = 180.0
        if asset and asset.lastMaintenanceAt:
            try:
                last = _parse_rfc3339(asset.lastMaintenanceAt)
                days_since_maint = max(0.0, (now - last).total_seconds() / 86400.0)
            except Exception:
                pass

        try:
            due = _parse_rfc3339(task.dueDate)
            overdue_days = max(0.0, (now - due).total_seconds() / 86400.0)
        except Exception:
            overdue_days = 0.0

        inputs.append(Model1Input(
            task_id=task.taskId,
            department=task.department.value,
            work_type=task.workType,
            defect_severity=task.defectSeverity.value,
            overdue_days=overdue_days,
            days_since_last_maintenance=days_since_maint,
            traffic_load=_traffic_load_for_section(task.sectionId, store),
            length_km=length_km,
            line_type=line_type,
            electrified=electrified,
            tower_wagon_required=int(task.towerWagonRequired),
        ))
    return inputs


def _build_m2_inputs(request, hist_stats, asset_map, section_map, store) -> List[Model2Input]:
    now = _parse_rfc3339(request.requestedAt)
    inputs = []
    for task in request.maintenanceTasks:
        asset = asset_map.get(task.assetId)
        key = (task.department.value, task.sectionId)
        hs = hist_stats.get(key, {})

        days_since_maint = 180.0
        if asset and asset.lastMaintenanceAt:
            try:
                last = _parse_rfc3339(asset.lastMaintenanceAt)
                days_since_maint = max(0.0, (now - last).total_seconds() / 86400.0)
            except Exception:
                pass

        # Asset condition → previous_condition_poor
        condition = (asset.condition or "GOOD") if asset else "GOOD"
        inspection_score = (asset.inspectionScore or 100.0) if asset else 100.0

        inputs.append(Model2Input(
            task_id=task.taskId,
            department=task.department.value,
            defect_severity=task.defectSeverity.value,
            asset_age=10.0,                          # V1.1 needed — fabricated default
            days_since_last_maintenance=days_since_maint,
            failure_count_30d=hs.get("failure_count_30d", 0.0),
            failure_count_180d=hs.get("failure_count_180d", 0.0),
            repeated_defect_count=0.0,               # V1.1 needed — fabricated default
            inspection_score=inspection_score,
            codal_life_remaining=50.0,               # V1.1 needed — fabricated default
            traffic_load=_traffic_load_for_section(task.sectionId, store),
            section_criticality="Medium",            # V1.1 needed — fabricated default
        ))
    return inputs


def _build_m3_inputs(request, section_map, store) -> List[Model3Input]:
    """Build one M3 input per unique section used by maintenanceTasks."""
    seen_sections = {}
    inputs = []
    for task in request.maintenanceTasks:
        sid = task.sectionId
        if sid in seen_sections:
            # Use the longer task duration as representative for the section
            if task.requestedDurationMin > seen_sections[sid]:
                seen_sections[sid] = task.requestedDurationMin
            continue
        seen_sections[sid] = task.requestedDurationMin

    for sid, duration_min in seen_sections.items():
        length_km, line_type, electrified = _section_attrs(sid, section_map, store)
        traffic_row = store.section_traffic_for(sid) if store else None

        if traffic_row:
            pass_count = float(traffic_row.get("pass_count", 0.0))
            freight_count = float(traffic_row.get("freight_count", 0.0))
            avg_pass_occ = float(traffic_row.get("avg_pass_occ", 15.0))
            avg_freight_occ = float(traffic_row.get("avg_freight_occ", 25.0))
        else:
            # Derive from trainMovements and freightForecasts in request
            pass_movs = [m for m in request.trainMovements if m.sectionId == sid]
            freight_fcs = [f for f in request.freightForecasts if f.sectionId == sid]
            pass_count = float(len(pass_movs))
            freight_count = float(len(freight_fcs))
            avg_pass_occ = (
                sum((_parse_rfc3339(m.exitTime) - _parse_rfc3339(m.entryTime)).total_seconds() / 60
                    for m in pass_movs) / max(len(pass_movs), 1)
            ) if pass_movs else 15.0
            avg_freight_occ = (
                sum((_parse_rfc3339(f.exitTime) - _parse_rfc3339(f.entryTime)).total_seconds() / 60
                    for f in freight_fcs) / max(len(freight_fcs), 1)
            ) if freight_fcs else 25.0

        inputs.append(Model3Input(
            section_id=sid,
            pass_count=pass_count,
            freight_count=freight_count,
            avg_pass_occ=avg_pass_occ,
            avg_freight_occ=avg_freight_occ,
            length_km=length_km,
            line_type=line_type,
            electrified=electrified,
            block_duration_min=float(duration_min),
        ))
    return inputs


def _build_m4_inputs(request, section_map) -> List[Model4Input]:
    inputs = []
    for res in request.resources:
        working_hours = _derive_working_hours(res)
        current_location = _derive_current_location(res, request.sections)
        inputs.append(Model4Input(
            resource_id=res.resourceId,
            resource_type=res.resourceType.value,
            skills=list(res.skills),
            working_hours=working_hours,
            base_station=res.baseStationCode or "OTHER",
            current_location=current_location,
            capacity=float(res.capacity),
            status=res.status.value,
        ))
    return inputs


def _build_m5_inputs(request, hist_stats, asset_map, section_map,
                     tasks_per_section, store) -> List[Model5Input]:
    now = _parse_rfc3339(request.requestedAt)
    inputs = []
    for task in request.maintenanceTasks:
        asset = asset_map.get(task.assetId)
        key = (task.department.value, task.sectionId)
        hs = hist_stats.get(key, {})
        length_km, line_type, electrified = _section_attrs(task.sectionId, section_map, store)

        condition = (asset.condition or "GOOD") if asset else "GOOD"
        prev_condition_poor = 1 if condition.upper() in ("POOR", "CRITICAL") else 0

        try:
            start_dt = _parse_rfc3339(task.earliestStart)
            time_of_day = float(start_dt.hour)
        except Exception:
            time_of_day = 9.0

        inputs.append(Model5Input(
            task_id=task.taskId,
            department=task.department.value,
            requested_duration_min=task.requestedDurationMin,
            previous_condition_poor=prev_condition_poor,
            crew_size=float(task.requestedCrewSize or 10),
            number_of_tasks=float(tasks_per_section.get(task.sectionId, 1)),
            time_of_day=time_of_day,
            historical_productivity=hs.get("historical_productivity", 0.8),
            length_km=length_km,
            line_type=line_type,
            electrified=electrified,
        ))
    return inputs


def _build_m6_inputs(request, hist_stats, asset_map, section_map,
                     tasks_per_section, store) -> List[Model6Input]:
    """Same feature derivation as Model 5 — both share the overrun_features list."""
    now = _parse_rfc3339(request.requestedAt)
    inputs = []
    for task in request.maintenanceTasks:
        asset = asset_map.get(task.assetId)
        key = (task.department.value, task.sectionId)
        hs = hist_stats.get(key, {})
        length_km, line_type, electrified = _section_attrs(task.sectionId, section_map, store)

        condition = (asset.condition or "GOOD") if asset else "GOOD"
        prev_condition_poor = 1 if condition.upper() in ("POOR", "CRITICAL") else 0

        try:
            start_dt = _parse_rfc3339(task.earliestStart)
            time_of_day = float(start_dt.hour)
        except Exception:
            time_of_day = 9.0

        inputs.append(Model6Input(
            task_id=task.taskId,
            department=task.department.value,
            requested_duration_min=task.requestedDurationMin,
            previous_condition_poor=prev_condition_poor,
            crew_size=float(task.requestedCrewSize or 10),
            number_of_tasks=float(tasks_per_section.get(task.sectionId, 1)),
            time_of_day=time_of_day,
            historical_productivity=hs.get("historical_productivity", 0.8),
            length_km=length_km,
            line_type=line_type,
            electrified=electrified,
        ))
    return inputs


# ── CP-SAT spec builders ───────────────────────────────────────────────────────

def _build_task_specs(
    request: PlanningRequest,
    epoch: datetime,
    priority_by_task: Dict[str, Model1Output],
    failure_by_task: Dict[str, Model2Output],
    corridor_by_section: Dict[int, Model3Output],
    duration_by_task: Dict[str, Model5Output],
    overrun_by_task: Dict[str, Model6Output],
) -> List[TaskSpec]:
    specs = []
    for task in request.maintenanceTasks:
        dur_out = duration_by_task.get(task.taskId)
        adjusted_dur = dur_out.adjusted_duration_min if dur_out else task.requestedDurationMin

        priority_out = priority_by_task.get(task.taskId)
        priority_weight = priority_out.priority_weight if priority_out else 5.0

        failure_out = failure_by_task.get(task.taskId)
        failure_risk = failure_out.failure_probability if failure_out else 0.3

        corridor_out = corridor_by_section.get(task.sectionId)
        corridor_penalty = corridor_out.corridor_penalty if corridor_out else 0.5

        overrun_out = overrun_by_task.get(task.taskId)
        overrun_prob = overrun_out.overrun_probability if overrun_out else 0.2

        earliest_min = rfc3339_to_minutes(epoch, task.earliestStart)
        latest_min = rfc3339_to_minutes(epoch, task.latestFinish)

        specs.append(TaskSpec(
            task_id=task.taskId,
            section_id=task.sectionId,
            department=task.department.value,
            earliest_start_min=max(earliest_min, 0),
            latest_finish_min=max(latest_min, adjusted_dur),
            adjusted_duration_min=adjusted_dur,
            traffic_block_required=task.trafficBlockRequired,
            disconnection_required=task.disconnectionRequired,
            power_block_required=task.powerBlockRequired,
            tower_wagon_required=task.towerWagonRequired,
            machine_required=task.machineRequired,
            requested_crew_size=task.requestedCrewSize or 0,
            priority_weight=priority_weight,
            failure_risk=failure_risk,
            corridor_penalty=corridor_penalty,
            overrun_probability=overrun_prob,
        ))
    return specs


def _build_resource_specs(
    request: PlanningRequest,
    epoch: datetime,
    avail_by_resource: Dict[str, Model4Output],
) -> List[ResourceSpec]:
    specs = []
    for res in request.resources:
        avail_out = avail_by_resource.get(res.resourceId)
        availability_prob = avail_out.availability_probability if avail_out else 0.5

        for av in res.availability:
            avail_from_min = rfc3339_to_minutes(epoch, av.availableFrom)
            avail_to_min = rfc3339_to_minutes(epoch, av.availableTo)
            specs.append(ResourceSpec(
                resource_id=res.resourceId,
                resource_type=res.resourceType.value,
                department=res.department.value if res.department else None,
                skills=list(res.skills),
                capacity=res.capacity,
                status=res.status.value,
                available_from_min=avail_from_min,
                available_to_min=avail_to_min,
                availability_probability=availability_prob,
            ))

        # If no explicit availability windows, assume full planning horizon
        if not res.availability:
            horizon_start = rfc3339_to_minutes(epoch, request.planningContext.planningWindow.start)
            horizon_end = rfc3339_to_minutes(epoch, request.planningContext.planningWindow.end)
            specs.append(ResourceSpec(
                resource_id=res.resourceId,
                resource_type=res.resourceType.value,
                department=res.department.value if res.department else None,
                skills=list(res.skills),
                capacity=res.capacity,
                status=res.status.value,
                available_from_min=horizon_start,
                available_to_min=horizon_end,
                availability_probability=availability_prob,
            ))

    return specs
