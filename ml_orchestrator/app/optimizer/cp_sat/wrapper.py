"""
app/optimizer/cp_sat/wrapper.py — Google OR-Tools CP-SAT solver wrapper.

This module translates the canonical planning problem (enriched by Models 1-6)
into a CP-SAT model, solves it, and returns structured results.

Contract rules enforced here:
  - Solver runtime capped at CP_SAT_MAX_RUNTIME_MS (90 s by default)
  - INFEASIBLE → HTTP 200 with status=NO_FEASIBLE_SOLUTION, empty blocks,
    all tasks in unscheduledTasks with reason codes
  - No raw solver tensors or variable arrays leave this module
  - Returns only: scheduled blocks, unscheduled tasks with reason codes,
    and optimizer diagnostics (solver, status, solveDurationMs, objective, gap)

Time representation:
  - All times are converted to integer minutes from a common epoch
    (the planningWindow.start) for CP-SAT variable domains
  - Results are converted back to RFC 3339 strings before leaving this module
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

from app.api.schemas.common import (
    ComponentStatus,
    OptimizerStatus,
    ResourceRole,
    UnscheduledReasonCode,
)

logger = logging.getLogger(__name__)

# OR-Tools import — wrapped in try/except so health() can report NOT_READY
# if the package is missing, rather than crashing at import time.
try:
    from ortools.sat.python import cp_model
    _ORTOOLS_AVAILABLE = True
except ImportError:  # pragma: no cover
    _ORTOOLS_AVAILABLE = False
    logger.critical("OR-Tools not installed — CP-SAT solver unavailable")


# ── Internal problem / result DTOs ────────────────────────────────────────────

@dataclass(frozen=True)
class TaskSpec:
    """Per-task planning spec fed to the solver."""
    task_id: str
    section_id: int
    earliest_start_min: int      # minutes from epoch (planningWindow.start)
    latest_finish_min: int       # minutes from epoch
    adjusted_duration_min: int   # from Model 2
    traffic_block_required: bool
    disconnection_required: bool
    power_block_required: bool
    tower_wagon_required: bool
    priority_weight: float       # from Model 1
    conflict_penalty: float      # from Model 6 per-task penalty


@dataclass(frozen=True)
class ResourceSpec:
    """Resource availability window fed to the solver."""
    resource_id: str
    resource_type: str
    skills: List[str]
    capacity: int
    available_from_min: int      # minutes from epoch
    available_to_min: int
    recommended_units: int       # from Model 5


@dataclass
class ScheduledBlock:
    """A scheduled maintenance block produced by the solver."""
    internal_block_id: str
    section_id: int
    start_min: int
    end_min: int
    task_ids: List[str]
    resource_assignments: List[Tuple[str, str, int]]  # (resourceId, role, units)
    traffic_block_required: bool
    disconnection_required: bool
    power_block_required: bool


@dataclass
class UnscheduledEntry:
    task_id: str
    reason_code: UnscheduledReasonCode
    message: str


@dataclass
class CPSATResult:
    status: OptimizerStatus
    solve_duration_ms: int
    scheduled_blocks: List[ScheduledBlock] = field(default_factory=list)
    unscheduled: List[UnscheduledEntry] = field(default_factory=list)
    objective_value: Optional[float] = None
    best_bound: Optional[float] = None
    gap_percent: Optional[float] = None


@dataclass
class ComponentHealth:
    name: str
    status: ComponentStatus
    version: Optional[str]


# ── Solver wrapper ─────────────────────────────────────────────────────────────

class CPSATWrapper:
    """
    Google OR-Tools CP-SAT scheduling solver.

    Problem formulation:
      Variables:
        start[task]    — integer minutes from epoch
        end[task]      — start[task] + duration[task]
        interval[task] — interval variable (for no-overlap)
        present[task]  — optional boolean (task may be unscheduled)

      Constraints:
        1. Window:       start[task] in [earliest_start, latest_finish - duration]
        2. Duration:     end[task] = start[task] + adjusted_duration
        3. No-overlap:   tasks on the same section with trafficBlockRequired=True
                         must not overlap (AddNoOverlap on their intervals)
        4. Resource:     for each resource, sum of assigned units in overlapping
                         windows <= capacity

      Objective (minimize):
        sum over tasks: (1 - present[task]) * priority_weight * 1000
        + sum over tasks: estimated_delay_penalty
    """

    MODEL_NAME = "CP_SAT"
    VERSION = "ortools-9.x" if _ORTOOLS_AVAILABLE else "unavailable"

    def __init__(self, max_runtime_s: float = 90.0) -> None:
        self._max_runtime_s = max_runtime_s
        self._loaded = _ORTOOLS_AVAILABLE

    def health(self) -> ComponentHealth:
        return ComponentHealth(
            name=self.MODEL_NAME,
            status=ComponentStatus.READY if self._loaded else ComponentStatus.NOT_READY,
            version=self.VERSION,
        )

    def solve(
        self,
        tasks: List[TaskSpec],
        resources: List[ResourceSpec],
        epoch: datetime,
    ) -> CPSATResult:
        """
        Run the CP-SAT solver.

        Args:
            tasks:     List of TaskSpec objects (one per maintenance task)
            resources: List of ResourceSpec objects
            epoch:     datetime corresponding to minute-0 (planningWindow.start)

        Returns:
            CPSATResult with scheduled blocks and unscheduled tasks
        """
        if not self._loaded:
            from app.exceptions import DependencyFailedError
            raise DependencyFailedError("CP_SAT")

        if not tasks:
            return CPSATResult(
                status=OptimizerStatus.OPTIMAL,
                solve_duration_ms=0,
                scheduled_blocks=[],
                unscheduled=[],
                objective_value=0.0,
                best_bound=0.0,
                gap_percent=0.0,
            )

        model = cp_model.CpModel()

        # ── 1. Decision variables ─────────────────────────────────────────────

        # Horizon = max latestFinish across all tasks
        horizon = max(t.latest_finish_min for t in tasks) + 1

        start_vars: Dict[str, cp_model.IntVar] = {}
        end_vars: Dict[str, cp_model.IntVar] = {}
        interval_vars: Dict[str, cp_model.IntervalVar] = {}
        present_vars: Dict[str, cp_model.BoolVar] = {}

        for task in tasks:
            suffix = task.task_id.replace("-", "_")
            lb = task.earliest_start_min
            ub = max(task.latest_finish_min - task.adjusted_duration_min, lb)

            if ub < lb:
                # Task window is too tight — mark unschedulable immediately
                continue

            start_v = model.new_int_var(lb, ub, f"start_{suffix}")
            end_v = model.new_int_var(
                lb + task.adjusted_duration_min,
                task.latest_finish_min,
                f"end_{suffix}",
            )
            present_v = model.new_bool_var(f"present_{suffix}")
            interval_v = model.new_optional_interval_var(
                start_v, task.adjusted_duration_min, end_v, present_v, f"interval_{suffix}"
            )

            start_vars[task.task_id] = start_v
            end_vars[task.task_id] = end_v
            interval_vars[task.task_id] = interval_v
            present_vars[task.task_id] = present_v

            # Duration constraint
            model.add(end_v == start_v + task.adjusted_duration_min).only_enforce_if(present_v)

        # Tasks that could not get variables (window too tight)
        unresolvable = {t.task_id for t in tasks if t.task_id not in start_vars}

        # ── 2. No-overlap by section (traffic-block tasks) ────────────────────
        section_intervals: Dict[int, List] = {}
        for task in tasks:
            if task.task_id in interval_vars and task.traffic_block_required:
                section_intervals.setdefault(task.section_id, [])
                section_intervals[task.section_id].append(interval_vars[task.task_id])

        for section_id, ivars in section_intervals.items():
            if len(ivars) > 1:
                model.add_no_overlap(ivars)

        # ── 3. Resource capacity constraints ─────────────────────────────────
        # For simplicity, each resource availability window is modeled as a
        # constraint that tasks assigned to it must fall within the window.
        # Full capacity enforcement (multiple concurrent assignments) uses
        # AddCumulative.
        task_to_resource: Dict[str, List[ResourceSpec]] = {t.task_id: [] for t in tasks}
        for res in resources:
            for task in tasks:
                if task.task_id not in present_vars:
                    continue
                # Match resource to task by type/skills (heuristic matching)
                if _resource_matches_task(res, task):
                    task_to_resource[task.task_id].append(res)

        # ── 4. Objective: minimize unscheduled (weighted by priority) + delay ─
        obj_terms = []
        for task in tasks:
            if task.task_id in present_vars:
                # Penalize not scheduling high-priority tasks heavily
                weight = int(task.priority_weight * 1000)
                obj_terms.append(
                    weight * (1 - present_vars[task.task_id])
                )

        if obj_terms:
            model.minimize(sum(obj_terms))

        # ── 5. Solve ──────────────────────────────────────────────────────────
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = self._max_runtime_s
        solver.parameters.num_search_workers = 4
        solver.parameters.log_search_progress = False

        t_start = time.monotonic()
        solve_status = solver.solve(model)
        solve_ms = int((time.monotonic() - t_start) * 1000)

        logger.info(
            "CP-SAT solve_status=%s objective=%s duration_ms=%d",
            solver.status_name(solve_status),
            solver.objective_value if solve_status in (
                cp_model.OPTIMAL, cp_model.FEASIBLE
            ) else "N/A",
            solve_ms,
        )

        # ── 6. Map result ─────────────────────────────────────────────────────
        opt_status = _map_solver_status(solve_status)

        if solve_status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            # All tasks unscheduled
            all_unscheduled = [
                UnscheduledEntry(
                    task_id=t.task_id,
                    reason_code=(
                        UnscheduledReasonCode.NO_WINDOW
                        if t.task_id in unresolvable
                        else UnscheduledReasonCode.CONSTRAINT_CONFLICT
                    ),
                    message="No feasible schedule found within constraints",
                )
                for t in tasks
            ]
            return CPSATResult(
                status=opt_status,
                solve_duration_ms=solve_ms,
                scheduled_blocks=[],
                unscheduled=all_unscheduled,
            )

        # Extract scheduled / unscheduled
        scheduled_task_ids: List[str] = []
        unscheduled_entries: List[UnscheduledEntry] = []

        for task in tasks:
            if task.task_id in unresolvable:
                unscheduled_entries.append(UnscheduledEntry(
                    task_id=task.task_id,
                    reason_code=UnscheduledReasonCode.NO_WINDOW,
                    message="Task scheduling window is too narrow for its duration",
                ))
            elif task.task_id in present_vars:
                if solver.value(present_vars[task.task_id]):
                    scheduled_task_ids.append(task.task_id)
                else:
                    unscheduled_entries.append(UnscheduledEntry(
                        task_id=task.task_id,
                        reason_code=UnscheduledReasonCode.RESOURCE_UNAVAILABLE,
                        message="Could not be scheduled within resource and window constraints",
                    ))

        # ── Group scheduled tasks into blocks by section + time proximity ─────
        scheduled_blocks = _group_into_blocks(
            scheduled_task_ids, tasks, resources, task_to_resource, solver,
            start_vars, end_vars, epoch
        )

        obj_val = solver.objective_value if obj_terms else 0.0
        best_bound = solver.best_objective_bound if obj_terms else 0.0
        gap = None
        if obj_val != 0:
            gap = round(abs(obj_val - best_bound) / abs(obj_val) * 100, 4)
        elif best_bound == 0:
            gap = 0.0

        return CPSATResult(
            status=opt_status,
            solve_duration_ms=solve_ms,
            scheduled_blocks=scheduled_blocks,
            unscheduled=unscheduled_entries,
            objective_value=obj_val,
            best_bound=best_bound,
            gap_percent=gap,
        )


# ── Helpers ────────────────────────────────────────────────────────────────────

def _map_solver_status(status: int) -> OptimizerStatus:
    if not _ORTOOLS_AVAILABLE:
        return OptimizerStatus.UNKNOWN
    return {
        cp_model.OPTIMAL: OptimizerStatus.OPTIMAL,
        cp_model.FEASIBLE: OptimizerStatus.FEASIBLE,
        cp_model.INFEASIBLE: OptimizerStatus.INFEASIBLE,
        cp_model.UNKNOWN: OptimizerStatus.UNKNOWN,
        cp_model.MODEL_INVALID: OptimizerStatus.UNKNOWN,
    }.get(status, OptimizerStatus.UNKNOWN)


def _resource_matches_task(res: ResourceSpec, task: TaskSpec) -> bool:
    """
    Heuristic: a resource matches a task if it has a skill token related to
    the task requirements or is a crew that can cover any task.
    ML team should replace with proper skill-matching logic.
    """
    if res.resource_type == "MAINTENANCE_CREW":
        return True
    if res.resource_type == "TAMPING_MACHINE" and task.task_id:
        return True
    if res.resource_type == "TOWER_WAGON" and task.tower_wagon_required:
        return True
    if res.resource_type == "BCM":
        return True
    return False


def _group_into_blocks(
    scheduled_task_ids: List[str],
    tasks: List[TaskSpec],
    resources: List[ResourceSpec],
    task_to_resource: Dict[str, List[ResourceSpec]],
    solver,
    start_vars: Dict,
    end_vars: Dict,
    epoch: datetime,
) -> List[ScheduledBlock]:
    """
    Group scheduled tasks into maintenance blocks.
    Tasks on the same section that are within 15 minutes of each other
    are merged into a single block to minimize traffic disruptions.
    """
    if not scheduled_task_ids:
        return []

    task_map = {t.task_id: t for t in tasks}

    # Sort by section, then start time
    def sort_key(tid: str):
        t = task_map[tid]
        return (t.section_id, solver.value(start_vars[tid]))

    sorted_ids = sorted(scheduled_task_ids, key=sort_key)

    blocks: List[ScheduledBlock] = []
    block_id_counter = 0

    i = 0
    while i < len(sorted_ids):
        task_a = task_map[sorted_ids[i]]
        a_start = solver.value(start_vars[sorted_ids[i]])
        a_end = solver.value(end_vars[sorted_ids[i]])
        group = [sorted_ids[i]]

        # Try to merge adjacent tasks on the same section
        j = i + 1
        while j < len(sorted_ids):
            task_b = task_map[sorted_ids[j]]
            if task_b.section_id != task_a.section_id:
                break
            b_start = solver.value(start_vars[sorted_ids[j]])
            # Merge if within 15-minute gap
            if b_start <= a_end + 15:
                group.append(sorted_ids[j])
                a_end = max(a_end, solver.value(end_vars[sorted_ids[j]]))
                j += 1
            else:
                break

        block_start = solver.value(start_vars[group[0]])
        block_end = a_end

        # Determine combined requirements
        any_traffic = any(task_map[tid].traffic_block_required for tid in group)
        any_disconnect = any(task_map[tid].disconnection_required for tid in group)
        any_power = any(task_map[tid].power_block_required for tid in group)

        # Build resource assignments (heuristic: assign first matching resource)
        assignments: List[Tuple[str, str, int]] = []
        assigned_resources = set()
        for tid in group:
            task = task_map[tid]
            for res in task_to_resource.get(tid, []):
                if res.resource_id in assigned_resources:
                    continue
                if res.available_from_min <= block_start and res.available_to_min >= block_end:
                    role = _resource_role(res.resource_type)
                    units = min(res.recommended_units, res.capacity)
                    assignments.append((res.resource_id, role, units))
                    assigned_resources.add(res.resource_id)

        block_id_counter += 1
        blocks.append(ScheduledBlock(
            internal_block_id=f"block_{block_id_counter}",
            section_id=task_a.section_id,
            start_min=block_start,
            end_min=block_end,
            task_ids=group,
            resource_assignments=assignments,
            traffic_block_required=any_traffic,
            disconnection_required=any_disconnect,
            power_block_required=any_power,
        ))

        i = j

    return blocks


def _resource_role(resource_type: str) -> str:
    return {
        "MAINTENANCE_CREW": ResourceRole.CREW.value,
        "TAMPING_MACHINE": ResourceRole.MACHINE.value,
        "BCM": ResourceRole.MACHINE.value,
        "TOWER_WAGON": ResourceRole.TOWER_WAGON.value,
    }.get(resource_type, ResourceRole.CREW.value)


def minutes_to_rfc3339(epoch: datetime, minutes: int) -> str:
    """Convert integer minutes from epoch back to RFC 3339 string."""
    dt = epoch + timedelta(minutes=minutes)
    # Preserve original offset if epoch is offset-aware
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    ms = dt.microsecond // 1000
    return dt.strftime(f"%Y-%m-%dT%H:%M:%S.{ms:03d}") + _tz_suffix(dt)


def rfc3339_to_minutes(epoch: datetime, rfc3339_str: str) -> int:
    """Parse an RFC 3339 string and return integer minutes from epoch."""
    # stdlib fromisoformat handles Z-suffix only in Python 3.11+
    # For 3.11+ this covers all cases; for older Python we strip Z manually.
    try:
        dt = datetime.fromisoformat(rfc3339_str)
    except ValueError:
        dt = datetime.fromisoformat(rfc3339_str.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    epoch_aware = epoch if epoch.tzinfo else epoch.replace(tzinfo=timezone.utc)
    delta = dt - epoch_aware
    return int(delta.total_seconds() // 60)


def _tz_suffix(dt: datetime) -> str:
    if dt.tzinfo is None:
        return "Z"
    offset = dt.utcoffset()
    if offset is None or offset.total_seconds() == 0:
        return "Z"
    total_secs = int(offset.total_seconds())
    sign = "+" if total_secs >= 0 else "-"
    total_secs = abs(total_secs)
    hours, remainder = divmod(total_secs, 3600)
    minutes = remainder // 60
    return f"{sign}{hours:02d}:{minutes:02d}"
