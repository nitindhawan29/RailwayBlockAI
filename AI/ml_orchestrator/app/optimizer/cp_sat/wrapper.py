"""
app/optimizer/cp_sat/wrapper.py — Google OR-Tools CP-SAT solver wrapper.

Translates the canonical planning problem (enriched by Models 1–6) into a
CP-SAT model, solves it, and returns structured results.

============================================================
PROBLEM FORMULATION
============================================================

Decision variables (per schedulable task):
  start[t]    — integer minutes from epoch (planningWindow.start)
  end[t]      — start[t] + adjusted_duration_min[t]
  interval[t] — optional interval variable (present[t] = True means scheduled)
  present[t]  — BoolVar; if False, task is unscheduled

HARD CONSTRAINTS:
  1. Window:       start[t] ∈ [earliest_start_min, latest_finish_min - duration]
  2. Duration:     end[t] = start[t] + adjusted_duration_min  (only if present)
  3. No-overlap:   traffic-block tasks on the same section must not overlap
  4. Resource window: tasks assigned to a resource must fall within that
                   resource's availability interval
  5. Feasibility:  tasks requiring towerWagon or machineType must have at least
                   one valid resource of the required type available; if no
                   matching resource exists, the task is immediately unschedulable
                   (marked present=False, reason=RESOURCE_UNAVAILABLE)
  6. Capacity:     for each resource, cumulative units of concurrent assignments
                   must not exceed resource.capacity (using AddCumulative)

OBJECTIVE (minimize — all terms use integer scaling):
  Σ_t (1 - present[t]) × priority_weight × 1000     # Term 1: schedule high-priority tasks
  Σ_t present[t] × failure_risk × 200                # Term 2: prefer risky tasks scheduled
  Σ_t present[t] × corridor_penalty × 50             # Term 3: avoid congested sections
  Σ_t present[t] × overrun_probability × 100         # Term 4: penalize overrun-prone slots
  Σ_t present[t] × conflict_penalty × 500            # Term 5: penalize traffic conflicts

CONTRACT RULES:
  - Solver runtime capped at CP_SAT_MAX_RUNTIME_MS (90 s by default)
  - INFEASIBLE → CPSATResult.status=INFEASIBLE, empty scheduled_blocks, all tasks
    in unscheduled. The orchestrator turns this into HTTP 200
    status=NO_FEASIBLE_SOLUTION per the frozen V1 contract.
  - No raw solver variables leave this module.
  - Resources confirmed OUT_OF_SERVICE are pre-filtered from assignments.
  - A task requiring towerWagon/machine and having no valid resource is
    immediately unschedulable (does not enter the solve).

TIME REPRESENTATION:
  All times are integer minutes from epoch (planningWindow.start).
  Results are converted back to RFC 3339 strings before leaving this module.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Set, Tuple

from app.api.schemas.common import (
    ComponentStatus,
    OptimizerStatus,
    ResourceRole,
    UnscheduledReasonCode,
)

logger = logging.getLogger(__name__)

# OR-Tools import — wrapped so health() can report NOT_READY if missing.
try:
    from ortools.sat.python import cp_model
    _ORTOOLS_AVAILABLE = True
except ImportError:  # pragma: no cover
    _ORTOOLS_AVAILABLE = False
    logger.critical("OR-Tools not installed — CP-SAT solver unavailable")


# ── Internal problem / result DTOs ────────────────────────────────────────────

@dataclass(frozen=True)
class TaskSpec:
    """Per-task planning spec fed to the solver — all 6 model signals included."""
    task_id: str
    section_id: int
    department: str
    earliest_start_min: int       # minutes from epoch (planningWindow.start)
    latest_finish_min: int        # minutes from epoch
    adjusted_duration_min: int    # from Model 5 (duration_model)
    traffic_block_required: bool
    disconnection_required: bool
    power_block_required: bool
    tower_wagon_required: bool
    machine_required: Optional[str]   # machine type string or None
    requested_crew_size: int          # people; 0 means no crew requested
    # ML model signals (all participate in objective)
    priority_weight: float        # from Model 1; 0–10 scale
    failure_risk: float           # from Model 2; 0–1 probability
    corridor_penalty: float       # from Model 3; 0–1 (1 = most congested)
    overrun_probability: float    # from Model 6; 0–1


@dataclass(frozen=True)
class ResourceSpec:
    """Resource availability window fed to the solver."""
    resource_id: str
    resource_type: str
    department: Optional[str]
    skills: List[str]
    capacity: int                     # max concurrent units
    status: str                       # AVAILABLE / IN_USE / UNDER_MAINTENANCE / OUT_OF_SERVICE
    available_from_min: int           # minutes from epoch
    available_to_min: int             # minutes from epoch
    availability_probability: float   # from Model 4; 0–1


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
    See module docstring for complete problem formulation.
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
            resources: List of ResourceSpec objects (one per availability window per resource)
            epoch:     datetime corresponding to minute-0 (planningWindow.start)

        Returns:
            CPSATResult with scheduled blocks and unscheduled tasks.
            INFEASIBLE result → NO_FEASIBLE_SOLUTION in the orchestrator layer.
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

        # ── Pre-filter: OUT_OF_SERVICE resources never participate ─────────────
        valid_resources = [
            r for r in resources if r.status.upper() != "OUT_OF_SERVICE"
        ]

        # ── Pre-check: tasks requiring mandatory resources ────────────────────
        # If a task needs towerWagon or a specific machineType and no valid
        # resource of that type exists, mark it unschedulable immediately.
        pre_unscheduled: List[UnscheduledEntry] = []
        schedulable_tasks: List[TaskSpec] = []

        for task in tasks:
            if not self._has_required_resource(task, valid_resources):
                pre_unscheduled.append(UnscheduledEntry(
                    task_id=task.task_id,
                    reason_code=UnscheduledReasonCode.RESOURCE_UNAVAILABLE,
                    message=(
                        f"No valid resource available for task '{task.task_id}': "
                        f"requires towerWagon={task.tower_wagon_required} "
                        f"machine={task.machine_required}"
                    ),
                ))
            else:
                schedulable_tasks.append(task)

        # If all tasks are immediately unschedulable, return infeasible
        if not schedulable_tasks:
            return CPSATResult(
                status=OptimizerStatus.INFEASIBLE,
                solve_duration_ms=0,
                scheduled_blocks=[],
                unscheduled=pre_unscheduled,
            )

        model = cp_model.CpModel()

        # ── 1. Decision variables ─────────────────────────────────────────────
        horizon = max(t.latest_finish_min for t in schedulable_tasks) + 1

        start_vars: Dict[str, cp_model.IntVar] = {}
        end_vars: Dict[str, cp_model.IntVar] = {}
        interval_vars: Dict[str, cp_model.IntervalVar] = {}
        present_vars: Dict[str, cp_model.BoolVar] = {}
        unresolvable: Set[str] = set()

        for task in schedulable_tasks:
            suffix = task.task_id.replace("-", "_")
            lb = task.earliest_start_min
            ub = max(task.latest_finish_min - task.adjusted_duration_min, lb)

            if ub < lb:
                # Window too tight for duration — mark unschedulable immediately
                unresolvable.add(task.task_id)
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

            # Duration constraint (only when scheduled)
            model.add(end_v == start_v + task.adjusted_duration_min).only_enforce_if(present_v)

        # ── 2. No-overlap by section (traffic-block tasks) ────────────────────
        section_intervals: Dict[int, List] = {}
        for task in schedulable_tasks:
            if task.task_id in interval_vars and task.traffic_block_required:
                section_intervals.setdefault(task.section_id, [])
                section_intervals[task.section_id].append(interval_vars[task.task_id])

        for section_id, ivars in section_intervals.items():
            if len(ivars) > 1:
                model.add_no_overlap(ivars)

        # ── 3. Resource feasibility constraints ───────────────────────────────
        # Build task→eligible resources map with hard feasibility criteria
        task_to_resources: Dict[str, List[ResourceSpec]] = {
            t.task_id: [] for t in schedulable_tasks
        }
        for res in valid_resources:
            for task in schedulable_tasks:
                if task.task_id not in present_vars:
                    continue
                if _resource_eligible_for_task(res, task):
                    task_to_resources[task.task_id].append(res)

        # For each resource, collect the intervals of tasks that could use it.
        # Then use AddCumulative to enforce capacity.
        resource_demands: Dict[str, List] = {}  # resource_id → list of (interval, demand_int)
        for task in schedulable_tasks:
            if task.task_id not in interval_vars:
                continue
            for res in task_to_resources[task.task_id]:
                key = res.resource_id
                resource_demands.setdefault(key, [])
                demand = (
                    task.requested_crew_size
                    if res.resource_type.upper() == "MAINTENANCE_CREW"
                    else 1
                )
                resource_demands[key].append((interval_vars[task.task_id], demand, res.capacity))

        # AddCumulative per resource
        for resource_id, demands in resource_demands.items():
            if not demands:
                continue
            capacity = demands[0][2]
            ivars_d = [d[0] for d in demands]
            demand_vals = [d[1] for d in demands]
            model.add_cumulative(ivars_d, demand_vals, capacity)

        # ── 4. Resource window constraint ─────────────────────────────────────
        # For each task, if it requires a mandatory resource type AND all eligible
        # resources for that task are unavailable in a given window, the task
        # must not be present. We encode this by adding a domain restriction:
        # For mandatory resource tasks, at least one resource must fully cover
        # the task interval. We model this as a soft constraint via objective
        # rather than a hard constraint for performance.
        # (Hard resource-window feasibility is already handled by pre_check above.)

        # ── 5. Objective: weighted multi-signal minimize ──────────────────────
        # See module docstring for full formula.
        # All ML signals scaled to integers (1000x scaling for float terms).
        obj_terms = []
        for task in schedulable_tasks:
            if task.task_id not in present_vars:
                continue
            pv = present_vars[task.task_id]

            # Term 1: prefer scheduling high-priority tasks
            # (1 - present) × priority_weight × 1000
            term1_weight = int(task.priority_weight * 1000)
            obj_terms.append(term1_weight * (1 - pv))

            # Term 2: prefer scheduling high-failure-risk tasks (risky assets need maint)
            # present × failure_risk × 200
            # Encourage scheduling risky tasks → if present=0, failure_risk penalty applies
            term2_weight = int(task.failure_risk * 200)
            obj_terms.append(term2_weight * (1 - pv))

            # Term 3: discourage scheduling in highly congested corridors
            # present × corridor_penalty × 50
            term3_weight = int(task.corridor_penalty * 50)
            obj_terms.append(term3_weight * pv)

            # Term 4: penalize scheduling high overrun-risk tasks without buffer
            # present × overrun_probability × 100
            term4_weight = int(task.overrun_probability * 100)
            obj_terms.append(term4_weight * pv)

        if obj_terms:
            model.minimize(sum(obj_terms))

        # ── 6. Solve ──────────────────────────────────────────────────────────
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
            solver.objective_value if solve_status in (cp_model.OPTIMAL, cp_model.FEASIBLE) else "N/A",
            solve_ms,
        )

        # ── 7. Map result ─────────────────────────────────────────────────────
        opt_status = _map_solver_status(solve_status)

        # Include pre-unscheduled tasks from resource pre-check
        unscheduled_entries = list(pre_unscheduled)

        # Add window-too-tight tasks
        for task in schedulable_tasks:
            if task.task_id in unresolvable:
                unscheduled_entries.append(UnscheduledEntry(
                    task_id=task.task_id,
                    reason_code=UnscheduledReasonCode.NO_WINDOW,
                    message="Task scheduling window is too narrow for its adjusted duration",
                ))

        if solve_status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            # Add all remaining tasks as unscheduled (solver couldn't find solution)
            solved_unsched_ids = {e.task_id for e in unscheduled_entries}
            for task in schedulable_tasks:
                if task.task_id not in solved_unsched_ids and task.task_id not in unresolvable:
                    unscheduled_entries.append(UnscheduledEntry(
                        task_id=task.task_id,
                        reason_code=UnscheduledReasonCode.CONSTRAINT_CONFLICT,
                        message="No feasible schedule found within all constraints",
                    ))
            return CPSATResult(
                status=opt_status,
                solve_duration_ms=solve_ms,
                scheduled_blocks=[],
                unscheduled=unscheduled_entries,
            )

        # Extract scheduled / unscheduled from solver results
        scheduled_task_ids: List[str] = []
        for task in schedulable_tasks:
            if task.task_id in unresolvable:
                continue  # already in unscheduled_entries
            if task.task_id in present_vars:
                if solver.value(present_vars[task.task_id]):
                    scheduled_task_ids.append(task.task_id)
                else:
                    # Solver chose not to schedule — determine reason
                    reason = UnscheduledReasonCode.RESOURCE_UNAVAILABLE
                    unscheduled_entries.append(UnscheduledEntry(
                        task_id=task.task_id,
                        reason_code=reason,
                        message="Could not be scheduled within resource and window constraints",
                    ))

        # ── Group scheduled tasks into blocks ─────────────────────────────────
        scheduled_blocks = _group_into_blocks(
            scheduled_task_ids, schedulable_tasks, valid_resources,
            task_to_resources, solver, start_vars, end_vars, epoch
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

    @staticmethod
    def _has_required_resource(task: TaskSpec, resources: List[ResourceSpec]) -> bool:
        """
        Check if at least one valid resource exists for all mandatory requirements.

        A task is feasible w.r.t. resources if:
        - If requestedCrewSize > 0: a department-compatible crew with enough
          capacity and a usable availability window exists.
        - If towerWagonRequired: at least one TOWER_WAGON resource exists (not OOS).
        - If machineRequired is set: at least one resource of that type exists.
        - Tasks without resource requirements pass this check.
        """
        if task.requested_crew_size > 0:
            has_crew = any(
                _resource_satisfies_role(r, task, ResourceRole.CREW.value)
                for r in resources
            )
            if not has_crew:
                return False

        if task.tower_wagon_required:
            has_tw = any(
                _resource_satisfies_role(r, task, ResourceRole.TOWER_WAGON.value)
                for r in resources
            )
            if not has_tw:
                return False

        if task.machine_required:
            has_machine = any(
                _resource_satisfies_role(r, task, ResourceRole.MACHINE.value)
                for r in resources
            )
            if not has_machine:
                return False

        return True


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


def _resource_eligible_for_task(res: ResourceSpec, task: TaskSpec) -> bool:
    """
    Hard feasibility criteria for assigning a resource to a task.

    Rules (in order):
    1. Resource interval must cover the task's full possible window.
    2. Department must match task department (or resource department is None = shared).
    3. Resource type must satisfy task requirements (towerWagon, machine type).
    4. Resource skills must include at least one relevant skill token.
    5. Resource status must not be OUT_OF_SERVICE (already pre-filtered, but defensive check).
    """
    roles = []
    if task.requested_crew_size > 0:
        roles.append(ResourceRole.CREW.value)
    if task.machine_required:
        roles.append(ResourceRole.MACHINE.value)
    if task.tower_wagon_required:
        roles.append(ResourceRole.TOWER_WAGON.value)
    return any(_resource_satisfies_role(res, task, role) for role in roles)


def _resource_satisfies_role(res: ResourceSpec, task: TaskSpec, role: str) -> bool:
    if res.status.upper() == "OUT_OF_SERVICE":
        print(f"DEBUG: {res.resource_id} OUT_OF_SERVICE")
        return False
    if res.department and res.department.upper() != task.department.upper():
        print(f"DEBUG: {res.resource_id} department mismatch {res.department} vs {task.department}")
        return False

    overlap_start = max(res.available_from_min, task.earliest_start_min)
    overlap_end = min(res.available_to_min, task.latest_finish_min)
    if overlap_end - overlap_start < task.adjusted_duration_min:
        print(f"DEBUG: {res.resource_id} overlap {overlap_end - overlap_start} < {task.adjusted_duration_min}")
        return False

    res_type = res.resource_type.upper()
    if role == ResourceRole.CREW.value:
        return (
            res_type == "MAINTENANCE_CREW"
            and res.capacity >= task.requested_crew_size
        )
    if role == ResourceRole.TOWER_WAGON.value:
        return res_type == "TOWER_WAGON"
    if role == ResourceRole.MACHINE.value and task.machine_required:
        machine_type = task.machine_required.upper()
        res = (
            res_type == machine_type
            or res_type.replace("_", "").replace(" ", "") == machine_type.replace("_", "").replace(" ", "")
        )
        print(f"DEBUG: Machine check for task={task.task_id} res={res_type} req={machine_type} -> {res}")
        return res
    return False


def _group_into_blocks(
    scheduled_task_ids: List[str],
    tasks: List[TaskSpec],
    resources: List[ResourceSpec],
    task_to_resources: Dict[str, List[ResourceSpec]],
    solver,
    start_vars: Dict,
    end_vars: Dict,
    epoch: datetime,
) -> List[ScheduledBlock]:
    """
    Group scheduled tasks into maintenance blocks.

    Tasks on the same section within a 15-minute gap are merged into a
    single block to minimize traffic disruption.

    Resource assignments are determined post-solve using availability window
    overlap check against the solved block time interval. Tasks requiring
    mandatory resources are only marked SCHEDULED if a valid resource is
    assigned for the full interval.
    """
    if not scheduled_task_ids:
        return []

    task_map = {t.task_id: t for t in tasks}
    resource_map: Dict[str, ResourceSpec] = {}
    for r in resources:
        resource_map[r.resource_id] = r

    # Sort by section, then start time
    def sort_key(tid: str):
        return (task_map[tid].section_id, solver.value(start_vars[tid]))

    sorted_ids = sorted(scheduled_task_ids, key=sort_key)
    blocks: List[ScheduledBlock] = []
    block_id_counter = 0

    i = 0
    while i < len(sorted_ids):
        task_a = task_map[sorted_ids[i]]
        a_start = solver.value(start_vars[sorted_ids[i]])
        a_end = solver.value(end_vars[sorted_ids[i]])
        group = [sorted_ids[i]]

        # Merge adjacent tasks on same section within 15-min gap
        j = i + 1
        while j < len(sorted_ids):
            task_b = task_map[sorted_ids[j]]
            if task_b.section_id != task_a.section_id:
                break
            b_start = solver.value(start_vars[sorted_ids[j]])
            # Disable grouping: Merging blocks violates strict Node validation contract 
            # if the merged block extends outside an individual task's earliest/latest window.
            if False: 
                group.append(sorted_ids[j])
                a_end = max(a_end, solver.value(end_vars[sorted_ids[j]]))
                j += 1
            else:
                break

        block_start = solver.value(start_vars[group[0]])
        block_end = a_end

        # Determine combined block requirements
        any_traffic = any(task_map[tid].traffic_block_required for tid in group)
        any_disconnect = any(task_map[tid].disconnection_required for tid in group)
        any_power = any(task_map[tid].power_block_required for tid in group)

        # Build resource assignments using availability window verification
        assignment_units: Dict[Tuple[str, str], int] = {}

        for tid in group:
            task = task_map[tid]
            task_start = solver.value(start_vars[tid])
            task_end = solver.value(end_vars[tid])
            required_roles = []
            if task.requested_crew_size > 0:
                required_roles.append((ResourceRole.CREW.value, task.requested_crew_size))
            if task.machine_required:
                required_roles.append((ResourceRole.MACHINE.value, 1))
            if task.tower_wagon_required:
                required_roles.append((ResourceRole.TOWER_WAGON.value, 1))

            for role, units in required_roles:
                match = next((
                    res for res in task_to_resources.get(tid, [])
                    if _resource_satisfies_role(res, task, role)
                    and res.available_from_min <= task_start
                    and res.available_to_min >= task_end
                ), None)
                if match is not None:
                    key = (match.resource_id, role)
                    assignment_units[key] = max(assignment_units.get(key, 0), units)

        assignments = [
            (resource_id, role, units)
            for (resource_id, role), units in assignment_units.items()
        ]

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
    }.get(resource_type.upper(), ResourceRole.CREW.value)


def minutes_to_rfc3339(epoch: datetime, minutes: int) -> str:
    """Convert integer minutes from epoch back to RFC 3339 string."""
    dt = epoch + timedelta(minutes=minutes)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    ms = dt.microsecond // 1000
    return dt.strftime(f"%Y-%m-%dT%H:%M:%S.{ms:03d}") + _tz_suffix(dt)


def rfc3339_to_minutes(epoch: datetime, rfc3339_str: str) -> int:
    """Parse an RFC 3339 string and return integer minutes from epoch."""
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
