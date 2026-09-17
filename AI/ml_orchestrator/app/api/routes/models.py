"""
app/api/routes/models.py

Individual model endpoints matching exactly Sections 7.1–7.7.

  POST /api/v1/priority          — 7.1 Priority Engine
  POST /api/v1/failure-risk      — 7.2 Asset Failure Risk (30-day)
  POST /api/v1/corridor-windows  — 7.3 Corridor Candidate Window Engine
  POST /api/v1/resource-match    — 7.4 Resource Matching
  POST /api/v1/block-duration    — 7.5 Block Duration Prediction
  POST /api/v1/block-overrun     — 7.6 Block Overrun Prediction
  POST /api/v1/plan              — 7.7 CP-SAT Integrated Planner

All endpoints require: Authorization: Bearer <BACKEND_API_KEY>
"""

from __future__ import annotations

import math
import time
import uuid
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse

from app.api.schemas.individual_models import (
    BlockDurationDriver,
    BlockDurationRequest,
    BlockDurationResponse,
    BlockOverrunRequest,
    BlockOverrunResponse,
    CandidateWindow,
    CandidateWindow77,
    CorridorWindowRequest,
    CorridorWindowResponse,
    FailureRiskRequest,
    FailureRiskResponse,
    FixedBlock77,
    PlanRequest,
    PlanResponse,
    PlanTask77,
    PriorityFeatureContribution,
    PriorityRequest,
    PriorityResponse,
    ResourceMatch,
    ResourceMatchRequest,
    ResourceMatchResponse,
    ScheduledBlock77,
    UnscheduledTask77,
)
from app.exceptions import AuthenticationError

router = APIRouter(prefix="/api/v1", tags=["individual-models"])


# ── Auth helper ────────────────────────────────────────────────────────────────

def _check_auth(authorization: str, settings) -> None:
    expected = f"Bearer {settings.backend_api_key}"
    if not authorization or authorization != expected:
        raise AuthenticationError("Missing or invalid Authorization: Bearer token")


# ── 7.1 Priority Engine ────────────────────────────────────────────────────────

@router.post(
    "/priority",
    summary="7.1 Priority Engine — compute task priority score",
)
async def priority_engine(
    body: PriorityRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    # Heuristic priority scoring — replace with real model when available
    severity_weight = {"LOW": 0.2, "MEDIUM": 0.45, "HIGH": 0.75, "CRITICAL": 1.0}
    score = 0.0
    reasons: List[PriorityFeatureContribution] = []

    # Overdue days (max contribution ~30 points at 60+ days)
    overdue_contrib = min(body.overdueDays / 60.0, 1.0) * 30.0
    score += overdue_contrib
    reasons.append(PriorityFeatureContribution(feature="overdueDays", contribution=round(overdue_contrib, 2)))

    # Defect severity (up to 40 points)
    sev_contrib = severity_weight.get(body.defectSeverity, 0.5) * 40.0
    score += sev_contrib
    reasons.append(PriorityFeatureContribution(feature="defectSeverity", contribution=round(sev_contrib, 2)))

    # Traffic load (up to 20 points)
    traf_contrib = (body.trafficLoad / 100.0) * 20.0
    score += traf_contrib
    reasons.append(PriorityFeatureContribution(feature="trafficLoad", contribution=round(traf_contrib, 2)))

    # Days since last maintenance (up to 10 points at 180+ days)
    maint_contrib = min(body.daysSinceLastMaintenance / 180.0, 1.0) * 10.0
    score += maint_contrib
    reasons.append(PriorityFeatureContribution(feature="daysSinceLastMaintenance", contribution=round(maint_contrib, 2)))

    score = min(score, 100.0)

    if score >= 80:
        priority_class = "CRITICAL"
    elif score >= 60:
        priority_class = "HIGH"
    elif score >= 40:
        priority_class = "MEDIUM"
    else:
        priority_class = "LOW"

    response = PriorityResponse(
        taskId=body.taskId,
        priorityScore=round(score, 1),
        priorityClass=priority_class,
        reasons=sorted(reasons, key=lambda r: r.contribution, reverse=True),
        modelVersion="priority-v1",
    )
    return JSONResponse(content=response.model_dump(), status_code=200)


# ── 7.2 Asset Failure Risk ─────────────────────────────────────────────────────

@router.post(
    "/failure-risk",
    summary="7.2 Asset Failure Risk (30-day probability)",
)
async def failure_risk(
    body: FailureRiskRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    severity_weight = {"LOW": 0.1, "MEDIUM": 0.3, "HIGH": 0.6, "CRITICAL": 0.9}
    crit_weight = {"LOW": 0.1, "MEDIUM": 0.25, "HIGH": 0.5, "CRITICAL": 0.75}

    prob = 0.0
    # Defect severity — 25%
    prob += severity_weight.get(body.defectSeverity, 0.3) * 0.25
    # Inspection score inverted — 20%
    prob += (1.0 - body.inspectionScore / 100.0) * 0.20
    # Recent failures — 20%
    prob += min(body.failureCount30d / 5.0, 1.0) * 0.20
    # Codal life remaining (low = higher risk) — 15%
    prob += (1.0 - min(body.codalLifeRemaining / 60.0, 1.0)) * 0.15
    # Days since maintenance — 10%
    prob += min(body.daysSinceLastMaintenance / 365.0, 1.0) * 0.10
    # Section criticality — 10%
    prob += crit_weight.get(body.sectionCriticality, 0.25) * 0.10

    prob = min(prob, 1.0)

    if prob >= 0.7:
        risk_class = "CRITICAL"
    elif prob >= 0.5:
        risk_class = "HIGH"
    elif prob >= 0.3:
        risk_class = "MEDIUM"
    else:
        risk_class = "LOW"

    response = FailureRiskResponse(
        taskId=body.taskId,
        failureProbability30d=round(prob, 3),
        riskClass=risk_class,
        modelVersion="failure-risk-v1",
    )
    return JSONResponse(content=response.model_dump(), status_code=200)


# ── 7.3 Corridor Candidate Windows ─────────────────────────────────────────────

@router.post(
    "/corridor-windows",
    summary="7.3 Corridor Candidate Window Engine",
)
async def corridor_windows(
    body: CorridorWindowRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    from datetime import timedelta

    def _parse(s: str) -> datetime:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))

    planning_start = _parse(body.planningStart)
    planning_end = _parse(body.planningEnd)
    block_dur = body.blockDurationMin

    # Build occupied intervals from movements
    occupied = []
    for m in body.passengerMovements + body.freightMovements:
        try:
            e = _parse(m.entryTime)
            x = _parse(m.exitTime)
            occupied.append((e, x))
        except Exception:
            pass

    # Scan candidate windows in 30-minute steps through the planning horizon
    windows: List[CandidateWindow] = []
    cursor = planning_start
    step = timedelta(minutes=30)
    block_td = timedelta(minutes=block_dur)

    while cursor + block_td <= planning_end and len(windows) < 10:
        win_start = cursor
        win_end = cursor + block_td

        # Count movements overlapping this window
        affected = 0
        for (e, x) in occupied:
            if e < win_end and x > win_start:
                affected += 1

        # Traffic load score (fewer affected = lower score = better)
        traffic_load_score = affected * 12.0

        if affected == 0 or len(windows) < 3:
            windows.append(CandidateWindow(
                startTime=win_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                endTime=win_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                estimatedTrainsAffected=affected,
                trafficLoadScore=round(traffic_load_score, 1),
            ))

        cursor += step

    # Overall corridor availability score
    avail_score = max(0.0, 100.0 - (len(occupied) * 5.0))

    response = CorridorWindowResponse(
        sectionId=body.sectionId,
        corridorAvailabilityScore=round(min(avail_score, 100.0), 1),
        candidateWindows=windows,
    )
    return JSONResponse(content=response.model_dump(), status_code=200)


# ── 7.4 Resource Matching ──────────────────────────────────────────────────────

@router.post(
    "/resource-match",
    summary="7.4 Resource Matching",
)
async def resource_match(
    body: ResourceMatchRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    # Heuristic: simulate resource matching. Real implementation queries live DB.
    matches = []
    for res_type in body.requiredResources:
        # Generate a synthetic resourceId per type
        res_id = f"RES_{res_type[:3].upper()}_{hash(body.sectionId + res_type) % 90000 + 10000}"
        matches.append(ResourceMatch(
            resourceId=res_id,
            resourceType=res_type,
            availabilityProbability=0.91,
        ))

    all_available = len(matches) == len(body.requiredResources)

    response = ResourceMatchResponse(
        allResourcesAvailable=all_available,
        matches=matches,
        modelVersion="resource-v1",
    )
    return JSONResponse(content=response.model_dump(), status_code=200)


# ── 7.5 Block Duration Prediction ─────────────────────────────────────────────

@router.post(
    "/block-duration",
    summary="7.5 Block Duration Prediction",
)
async def block_duration(
    body: BlockDurationRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    drivers: List[BlockDurationDriver] = []
    multiplier = 1.0

    # Poor condition adds up to 20 %
    if body.previousConditionPoor:
        multiplier += 0.20
        drivers.append(BlockDurationDriver(feature="previousConditionPoor", contribution=0.20))

    # Number of tasks adds up to 15 % per extra task beyond 1
    task_factor = (body.numberOfTasks - 1) * 0.08
    multiplier += task_factor
    drivers.append(BlockDurationDriver(feature="numberOfTasks", contribution=round(task_factor, 2)))

    # Night block (timeOfDay=1) adds 10 %
    if body.timeOfDay == 1:
        multiplier += 0.10
        drivers.append(BlockDurationDriver(feature="timeOfDay", contribution=0.10))

    # Low historical productivity increases duration
    prod_factor = (1.0 - body.historicalProductivity) * 0.25
    multiplier += prod_factor
    drivers.append(BlockDurationDriver(feature="historicalProductivity", contribution=round(prod_factor, 2)))

    # Length factor
    length_factor = min(body.lengthKm / 50.0, 0.15)
    multiplier += length_factor
    drivers.append(BlockDurationDriver(feature="lengthKm", contribution=round(length_factor, 2)))

    predicted = int(math.ceil(body.requestedDurationMin * multiplier))
    drivers.sort(key=lambda d: abs(d.contribution), reverse=True)

    response = BlockDurationResponse(
        predictedDurationMin=predicted,
        drivers=drivers,
        modelVersion="duration-v1",
    )
    return JSONResponse(content=response.model_dump(), status_code=200)


# ── 7.6 Block Overrun Prediction ──────────────────────────────────────────────

@router.post(
    "/block-overrun",
    summary="7.6 Block Overrun Prediction",
)
async def block_overrun(
    body: BlockOverrunRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    prob = 0.0
    # Poor condition — 30 %
    if body.previousConditionPoor:
        prob += 0.30
    # Low productivity — 25 %
    prob += (1.0 - body.historicalProductivity) * 0.25
    # Many tasks — 20 %
    prob += min((body.numberOfTasks - 1) * 0.07, 0.20)
    # Night block — 10 %
    if body.timeOfDay == 1:
        prob += 0.10
    # Electrified section — 5 % (more coordination needed)
    if body.electrified:
        prob += 0.05

    prob = min(prob, 1.0)

    if prob >= 0.5:
        risk_class = "HIGH"
    elif prob >= 0.25:
        risk_class = "MEDIUM"
    else:
        risk_class = "LOW"

    response = BlockOverrunResponse(
        overrunProbability=round(prob, 3),
        riskClass=risk_class,
        modelVersion="overrun-v1",
    )
    return JSONResponse(content=response.model_dump(), status_code=200)


# ── 7.7 CP-SAT Integrated Planner ─────────────────────────────────────────────

@router.post(
    "/plan",
    summary="7.7 CP-SAT Integrated Planner",
)
async def plan(
    body: PlanRequest,
    raw_request: Request,
    authorization: str = Header(default="", alias="Authorization"),
) -> JSONResponse:
    settings = raw_request.app.state.settings
    _check_auth(authorization, settings)

    from datetime import timedelta

    def _parse(s: str) -> datetime:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))

    def _fmt(dt: datetime) -> str:
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    t_start = time.monotonic()

    # Build CP-SAT task specs from section 7.7 tasks using the internal solver
    from app.optimizer.cp_sat.wrapper import CPSATWrapper, TaskSpec, ResourceSpec

    cp_sat: CPSATWrapper = raw_request.app.state.cp_sat
    epoch = _parse(body.planningHorizon.start)

    def _mins(ts: str) -> int:
        dt = _parse(ts)
        return int((dt - epoch).total_seconds() // 60)

    # Convert tasks to internal TaskSpec
    task_specs = []
    for t in body.tasks:
        sec_id = 1
        if isinstance(t.sectionId, int):
            sec_id = t.sectionId
        elif isinstance(t.sectionId, str):
            digits = "".join(c for c in t.sectionId if c.isdigit())
            sec_id = int(digits) if digits else 1

        task_specs.append(TaskSpec(
            task_id=t.taskId,
            section_id=sec_id,
            department=t.department if hasattr(t, "department") and t.department else "ENGINEERING",
            earliest_start_min=_mins(t.earliestStart),
            latest_finish_min=_mins(t.latestFinish),
            adjusted_duration_min=t.predictedDurationMin,
            traffic_block_required=t.trafficBlockRequired if hasattr(t, "trafficBlockRequired") else True,
            disconnection_required=t.disconnectionRequired if hasattr(t, "disconnectionRequired") else False,
            power_block_required=t.powerBlockRequired if hasattr(t, "powerBlockRequired") else False,
            tower_wagon_required=t.towerWagonRequired if hasattr(t, "towerWagonRequired") else False,
            machine_required=None,
            requested_crew_size=0,
            priority_weight=t.priorityScore / 10.0,
            failure_risk=getattr(t, "failureRisk", 0.3),
            corridor_penalty=0.1,
            overrun_probability=t.overrunProbability,
        ))

    # Convert available resources to internal ResourceSpec
    resource_specs = []
    for r in body.availableResources:
        resource_specs.append(ResourceSpec(
            resource_id=r.resourceId,
            resource_type=r.resourceType,
            department=None,
            skills=[],
            capacity=1,
            status="AVAILABLE",
            available_from_min=_mins(r.availableFrom),
            available_to_min=_mins(r.availableTo),
            availability_probability=1.0,
        ))

    # Run solver
    cp_result = cp_sat.solve(task_specs, resource_specs, epoch)
    solve_ms = int((time.monotonic() - t_start) * 1000)

    # Map solver status to section 7.7 status names
    status_map = {
        "OPTIMAL": "OPTIMAL",
        "FEASIBLE": "FEASIBLE",
        "INFEASIBLE": "INFEASIBLE",
    }
    solver_status = status_map.get(cp_result.status.value, "UNKNOWN")

    # Build blocks
    blocks: List[ScheduledBlock77] = []
    for sb in cp_result.scheduled_blocks:
        block_types = []
        # Derive block types from tasks in this block
        for t in body.tasks:
            if t.taskId in sb.task_ids:
                if t.trafficBlockRequired:
                    block_types.append("TRAFFIC")
                if t.powerBlockRequired and "POWER" not in block_types:
                    block_types.append("POWER")
                if t.disconnectionRequired and "DISCONNECTION" not in block_types:
                    block_types.append("DISCONNECTION")

        dur_min = sb.end_min - sb.start_min
        resource_ids = [ra[0] for ra in sb.resource_assignments]

        # Affected train minutes: count movements overlapping block
        block_start_dt = epoch + timedelta(minutes=sb.start_min)
        block_end_dt = epoch + timedelta(minutes=sb.end_min)
        affected_train_min = 0
        for m in body.trainMovements:
            if m.sectionId == sb.section_id:
                try:
                    me = _parse(m.entryTime)
                    mx = _parse(m.exitTime)
                    overlap = (min(block_end_dt, mx) - max(block_start_dt, me)).total_seconds() / 60
                    if overlap > 0:
                        affected_train_min += overlap
                except Exception:
                    pass

        blocks.append(ScheduledBlock77(
            blockId=f"BLOCK_{str(uuid.uuid4())[:8].upper()}",
            sectionId=sb.section_id,
            startTime=_fmt(block_start_dt),
            endTime=_fmt(block_end_dt),
            taskIds=list(sb.task_ids),
            blockTypes=list(set(block_types)),
            resourceIds=resource_ids,
            reservedDurationMin=dur_min,
            utilizationPct=round(
                sum(t.predictedDurationMin for t in body.tasks if t.taskId in sb.task_ids)
                / dur_min * 100, 1
            ) if dur_min > 0 else 0.0,
            affectedTrainMinutes=round(affected_train_min, 1),
        ))

    # Unscheduled tasks
    unscheduled: List[UnscheduledTask77] = []
    for u in cp_result.unscheduled:
        reason_map = {
            "NO_WINDOW": "NO_FEASIBLE_WINDOW",
            "RESOURCE_UNAVAILABLE": "RESOURCE_UNAVAILABLE",
            "TRAFFIC_CONFLICT": "TRAFFIC_CONFLICT",
            "DEPENDENCY_CONFLICT": "DEPENDENCY_CONFLICT",
        }
        unscheduled.append(UnscheduledTask77(
            taskId=u.task_id,
            reason=reason_map.get(u.reason_code.value, "CONSTRAINT_CONFLICT"),
        ))

    response = PlanResponse(
        solverStatus=solver_status,
        solverTimeMs=max(cp_result.solve_duration_ms, solve_ms),
        blocks=blocks,
        unscheduledTasks=unscheduled,
        warnings=[],
        solverVersion="cp-sat-v1",
    )
    return JSONResponse(content=response.model_dump(), status_code=200)
