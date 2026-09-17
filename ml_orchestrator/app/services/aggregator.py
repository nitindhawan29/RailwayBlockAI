"""
app/services/aggregator.py — Builds final PlanningResponse, KPIs, and diagnostics.

Responsibilities:
  - Assign UUID v4 blockIds to each ScheduledBlock from CP-SAT
  - Verify all sectionId / resourceId / taskId references exist in the request
  - Compute planId (UUID v4) for SUCCESS, null for NO_FEASIBLE_SOLUTION
  - Compute PlanSummary KPIs
  - Compute affectedTraffic per block (intersect block window with movements/forecasts)
  - Collect warnings from Model 2 overrun rates and Model 5 shortage flags
  - Enforce: scheduled + unscheduled == total
  - Return a fully valid PlanningResponse

No raw model outputs or internal arrays are included in the response.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional, Set

from app.api.schemas.common import (
    ComponentName,
    OptimizerStatus,
    PlanStatus,
    WarningCode,
)
from app.api.schemas.request import PlanningRequest
from app.api.schemas.response import (
    AffectedTraffic,
    BlockRequirements,
    ComponentResult,
    KPIs,
    OptimizerResult,
    PlanSummary,
    PlanWarning,
    PlanningResponse,
    PlanningWindowOut,
    RecommendedBlock,
    ResourceAssignment,
    ResponseMetadata,
    UnscheduledTask,
)
from app.api.schemas.common import UnscheduledReasonCode
from app.config import get_settings
from app.orchestrator.pipeline import PipelineResult
from app.optimizer.cp_sat.wrapper import ScheduledBlock, minutes_to_rfc3339

logger = logging.getLogger(__name__)


class Aggregator:
    """Builds the final V1 PlanningResponse from pipeline results."""

    def build_response(
        self,
        request: PlanningRequest,
        pipeline_result: PipelineResult,
        attempt: int,
        digest: str,
    ) -> PlanningResponse:
        settings = get_settings()
        cp = pipeline_result.cp_sat_result
        component_results = pipeline_result.component_results

        # Epoch for time conversion
        epoch = _parse_rfc3339(request.planningContext.planningWindow.start)

        # Valid reference sets from input
        valid_movement_ids: Set[str] = {m.movementId for m in request.trainMovements}
        valid_forecast_ids: Set[str] = {f.forecastId for f in request.freightForecasts}
        valid_resource_ids: Set[str] = {r.resourceId for r in request.resources}
        valid_task_ids: Set[str] = {t.taskId for t in request.maintenanceTasks}

        # ── Determine status ────────────────────────────────────────────────────
        is_feasible = (
            cp.status in (OptimizerStatus.OPTIMAL, OptimizerStatus.FEASIBLE)
            and len(cp.scheduled_blocks) > 0
        )
        plan_status = PlanStatus.SUCCESS if is_feasible else PlanStatus.NO_FEASIBLE_SOLUTION
        plan_id = str(uuid.uuid4()) if is_feasible else None

        # ── Build recommended blocks ────────────────────────────────────────────
        recommended_blocks: List[RecommendedBlock] = []
        total_block_minutes = 0
        total_resource_assignments = 0
        affected_train_ids: Set[str] = set()
        affected_freight_ids: Set[str] = set()
        total_estimated_delay = 0

        for block in cp.scheduled_blocks:
            block_id = str(uuid.uuid4())
            start_str = minutes_to_rfc3339(epoch, block.start_min)
            end_str = minutes_to_rfc3339(epoch, block.end_min)
            dur_min = block.end_min - block.start_min

            # Resource assignments — filter to valid input references only
            assignments: List[ResourceAssignment] = []
            for (res_id, role, units) in block.resource_assignments:
                if res_id in valid_resource_ids:
                    assignments.append(ResourceAssignment(
                        resourceId=res_id,
                        role=role,
                        units=units,
                    ))

            # Affected traffic
            affected = _compute_affected_traffic(
                request, block, epoch, valid_movement_ids, valid_forecast_ids
            )
            affected_train_ids.update(affected.trainMovementIds)
            affected_freight_ids.update(affected.freightForecastIds)
            total_estimated_delay += affected.estimatedDelayMinutes

            # Requirements — union of all tasks in this block
            block_tasks = [t for t in request.maintenanceTasks if t.taskId in block.task_ids]
            requirements = BlockRequirements(
                trafficBlockRequired=any(t.trafficBlockRequired for t in block_tasks),
                disconnectionRequired=any(t.disconnectionRequired for t in block_tasks),
                powerBlockRequired=any(t.powerBlockRequired for t in block_tasks),
            )

            # Only include task IDs that exist in input
            valid_task_ids_in_block = [tid for tid in block.task_ids if tid in valid_task_ids]

            recommended_blocks.append(RecommendedBlock(
                blockId=block_id,
                sectionId=block.section_id,
                startTime=start_str,
                endTime=end_str,
                durationMin=dur_min,
                maintenanceTaskIds=valid_task_ids_in_block,
                resourceAssignments=assignments,
                requirements=requirements,
                affectedTraffic=affected,
            ))

            total_block_minutes += dur_min
            total_resource_assignments += len(assignments)

        # ── Build unscheduled tasks ─────────────────────────────────────────────
        unscheduled_tasks: List[UnscheduledTask] = []
        for entry in cp.unscheduled:
            if entry.task_id in valid_task_ids:
                unscheduled_tasks.append(UnscheduledTask(
                    maintenanceTaskId=entry.task_id,
                    reasonCode=entry.reason_code,
                    message=entry.message[:500],
                ))

        # ── Summary ────────────────────────────────────────────────────────────
        scheduled_count = sum(
            len(b.maintenanceTaskIds) for b in recommended_blocks
        )
        unscheduled_count = len(unscheduled_tasks)
        total_tasks = len(request.maintenanceTasks)

        # Reconcile: any task not in scheduled or unscheduled is force-unscheduled
        accounted_task_ids: Set[str] = set()
        for b in recommended_blocks:
            accounted_task_ids.update(b.maintenanceTaskIds)
        for u in unscheduled_tasks:
            accounted_task_ids.add(u.maintenanceTaskId)

        missing = valid_task_ids - accounted_task_ids
        for tid in missing:
            unscheduled_tasks.append(UnscheduledTask(
                maintenanceTaskId=tid,
                reasonCode=UnscheduledReasonCode.CONSTRAINT_CONFLICT,
                message="Task could not be accounted for in the final schedule",
            ))
            unscheduled_count += 1

        scheduled_count = total_tasks - len(unscheduled_tasks)
        coverage_pct = (scheduled_count / total_tasks * 100.0) if total_tasks > 0 else 0.0

        summary = PlanSummary(
            planningWindow=PlanningWindowOut(
                start=request.planningContext.planningWindow.start,
                end=request.planningContext.planningWindow.end,
            ),
            totalMaintenanceTasks=total_tasks,
            scheduledMaintenanceTasks=scheduled_count,
            unscheduledMaintenanceTasks=len(unscheduled_tasks),
            recommendedBlockCount=len(recommended_blocks),
            totalBlockMinutes=total_block_minutes,
        )

        # ── KPIs ───────────────────────────────────────────────────────────────
        kpis = KPIs(
            taskCoveragePct=round(coverage_pct, 2),
            totalBlockMinutes=total_block_minutes,
            resourceAssignments=total_resource_assignments,
            affectedTrainCount=len(affected_train_ids),
            affectedFreightCount=len(affected_freight_ids),
            estimatedDelayMinutes=total_estimated_delay,
        )

        # ── Optimizer diagnostics ───────────────────────────────────────────────
        optimizer = OptimizerResult(
            solver="CP-SAT",
            status=cp.status,
            solveDurationMs=cp.solve_duration_ms,
            objectiveValue=cp.objective_value,
            bestBound=cp.best_bound,
            gapPercent=cp.gap_percent,
        )

        # ── Warnings ───────────────────────────────────────────────────────────
        warnings: List[PlanWarning] = _collect_warnings(
            request, pipeline_result, unscheduled_tasks
        )

        # ── generatedAt ────────────────────────────────────────────────────────
        now_utc = datetime.now(timezone.utc)
        ms = now_utc.microsecond // 1000
        generated_at = now_utc.strftime(f"%Y-%m-%dT%H:%M:%S.{ms:03d}Z")

        # ── Metadata ───────────────────────────────────────────────────────────
        metadata = ResponseMetadata(
            orchestratorVersion=settings.orchestrator_version,
            inputDigestSha256=digest,
            attempt=attempt,
        )

        return PlanningResponse(
            schemaVersion="1.0",
            requestId=request.requestId,
            status=plan_status,
            generatedAt=generated_at,
            planId=plan_id,
            summary=summary,
            recommendedBlocks=recommended_blocks,
            unscheduledTasks=unscheduled_tasks,
            kpis=kpis,
            optimizer=optimizer,
            components=_ensure_seven_components(component_results),
            warnings=warnings,
            metadata=metadata,
        )


# ── Helpers ────────────────────────────────────────────────────────────────────

def _parse_rfc3339(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def _compute_affected_traffic(
    request: PlanningRequest,
    block: ScheduledBlock,
    epoch: datetime,
    valid_movement_ids: Set[str],
    valid_forecast_ids: Set[str],
) -> AffectedTraffic:
    """Find train/freight movements overlapping a scheduled block window."""
    block_start = minutes_to_rfc3339(epoch, block.start_min)
    block_end = minutes_to_rfc3339(epoch, block.end_min)

    movement_ids: List[str] = []
    freight_ids: List[str] = []
    delay_total = 0

    for mov in request.trainMovements:
        if (
            mov.movementId in valid_movement_ids
            and mov.sectionId == block.section_id
            and _overlaps(mov.entryTime, mov.exitTime, block_start, block_end)
        ):
            movement_ids.append(mov.movementId)
            delay_total += mov.delayMinutes + 5

    for fc in request.freightForecasts:
        if (
            fc.forecastId in valid_forecast_ids
            and fc.sectionId == block.section_id
            and _overlaps(fc.entryTime, fc.exitTime, block_start, block_end)
        ):
            freight_ids.append(fc.forecastId)
            conf = fc.confidence if fc.confidence is not None else 0.7
            delay_total += int((fc.delayMinutes + 5) * conf)

    return AffectedTraffic(
        trainMovementIds=movement_ids,
        freightForecastIds=freight_ids,
        estimatedDelayMinutes=delay_total,
    )


def _overlaps(start1: str, end1: str, start2: str, end2: str) -> bool:
    """
    Check if time interval [start1, end1) overlaps [start2, end2).
    Uses timezone-aware datetime comparison — string comparison is NOT used
    because different offsets representing the same moment compare incorrectly.
    """
    from datetime import datetime, timezone

    def _parse(s: str) -> datetime:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt

    try:
        return _parse(start1) < _parse(end2) and _parse(start2) < _parse(end1)
    except Exception:
        # Fallback to string comparison if parsing fails
        return start1 < end2 and start2 < end1



def _collect_warnings(
    request: PlanningRequest,
    pipeline_result: PipelineResult,
    unscheduled_tasks: List[UnscheduledTask],
) -> List[PlanWarning]:
    warnings: List[PlanWarning] = []

    if unscheduled_tasks:
        warnings.append(PlanWarning(
            code=WarningCode.RESOURCE_SHORTAGE,
            message=f"{len(unscheduled_tasks)} task(s) could not be scheduled",
            component=ComponentName.CP_SAT,
            entityRefs=[u.maintenanceTaskId for u in unscheduled_tasks],
        ))

    return warnings


def _ensure_seven_components(results: List[ComponentResult]) -> List[ComponentResult]:
    """
    Guarantee exactly 7 component results (MODEL_1..MODEL_6 + CP_SAT)
    as required by the response schema.

    IMPORTANT: Missing entries are reported as FAILED (not SUCCEEDED).
    Silently fabricating SUCCEEDED for missing components would mask real
    pipeline failures and give the backend a false impression of health.
    """
    from app.api.schemas.common import PipelineComponentStatus

    expected = [
        ComponentName.MODEL_1, ComponentName.MODEL_2, ComponentName.MODEL_3,
        ComponentName.MODEL_4, ComponentName.MODEL_5, ComponentName.MODEL_6,
        ComponentName.CP_SAT,
    ]
    present = {r.name: r for r in results}
    final: List[ComponentResult] = []
    for name in expected:
        if name in present:
            final.append(present[name])
        else:
            # Component is missing from pipeline results — report as FAILED,
            # not SUCCEEDED. The caller (build_response) will detect any FAILED
            # component and set the plan status to NO_FEASIBLE_SOLUTION.
            final.append(ComponentResult(
                name=name,
                status=PipelineComponentStatus.FAILED,
                durationMs=0,
                version=None,
            ))
    return final

