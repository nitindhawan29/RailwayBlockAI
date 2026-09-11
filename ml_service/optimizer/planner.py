from __future__ import annotations

from time import perf_counter_ns

from .cp_sat_solver import solve_strategy_schedule
from .grouping import generate_shadow_block_candidates
from .output import CP_SAT_SOLVER_VERSION, build_planning_response
from .schemas import PlanningRequest, PlanningResponse
from .schemas import AvailableResource, ResourceAvailabilityWindow
from .time_utils import SolverTimeGrid


MAX_TASKS = 200
MAX_CANDIDATES = 5_000
CANDIDATE_WINDOWS_UNSUPPORTED_MESSAGE = (
    "candidateWindows-to-task mapping is not frozen for optimizer V1"
)


class PlanningOrchestrationError(ValueError):
    """Base error for planning-orchestration contract failures."""


class UnsupportedPlanningInputError(PlanningOrchestrationError):
    """Raised when a valid request uses an unsupported optimizer V1 input."""


def _subtract_interval(windows, blocked_start, blocked_end):
    remaining = []
    for window in windows:
        if window.end <= blocked_start or window.start >= blocked_end:
            remaining.append(window)
            continue
        if window.start < blocked_start:
            remaining.append(
                ResourceAvailabilityWindow(start=window.start, end=blocked_start)
            )
        if window.end > blocked_end:
            remaining.append(
                ResourceAvailabilityWindow(start=blocked_end, end=window.end)
            )
    return remaining


def _resources_under_current_conditions(request: PlanningRequest):
    outages = request.disruptions.unavailable_resources
    if not outages:
        return request.available_resources
    adjusted: list[AvailableResource] = []
    for resource in request.available_resources:
        windows = list(resource.availability_windows) or [
            ResourceAvailabilityWindow(
                start=request.planning_horizon.start,
                end=request.planning_horizon.end,
            )
        ]
        for outage in outages:
            if outage.resource_id == resource.resource_id:
                windows = _subtract_interval(
                    windows,
                    outage.unavailable_from,
                    outage.unavailable_to,
                )
        if windows:
            adjusted.append(resource.model_copy(update={"availability_windows": windows}))
    return adjusted


def run_planning_request(
    request: PlanningRequest,
    *,
    step_minutes: int = 5,
) -> PlanningResponse:
    """Run the approved optimizer stages for one validated planning request."""

    if not isinstance(request, PlanningRequest):
        raise TypeError("request must be a PlanningRequest")
    if len(request.tasks) > MAX_TASKS:
        raise UnsupportedPlanningInputError(
            f"tasks exceeds optimizer limit of {MAX_TASKS}"
        )
    if request.candidate_windows and not request.use_candidate_windows:
        raise UnsupportedPlanningInputError(CANDIDATE_WINDOWS_UNSUPPORTED_MESSAGE)

    time_grid = SolverTimeGrid(
        origin=request.planning_horizon.start,
        step_minutes=step_minutes,
    )
    candidates = (
        generate_shadow_block_candidates(
            request.tasks,
            time_grid,
            request.candidate_windows,
        )
        if request.use_candidate_windows
        else generate_shadow_block_candidates(request.tasks, time_grid)
    )
    available_resources = _resources_under_current_conditions(request)
    if len(candidates) > MAX_CANDIDATES:
        raise UnsupportedPlanningInputError(
            f"generated candidates exceeds optimizer limit of {MAX_CANDIDATES}"
        )

    solve_start_ns = perf_counter_ns()
    solve_result = solve_strategy_schedule(
        candidates,
        request.tasks,
        time_grid,
        request.planning_horizon.end,
        request.strategy,
        fixed_blocks=request.fixed_blocks,
        available_resources=available_resources,
        train_movements=request.train_movements,
        freight_forecasts=request.freight_forecasts,
        max_solver_time_seconds=request.max_solver_time_seconds,
        unavailable_section_intervals=(
            request.disruptions.unavailable_section_intervals
        ),
    )
    solver_time_ms = max(0, perf_counter_ns() - solve_start_ns) // 1_000_000

    return build_planning_response(
        tasks=request.tasks,
        candidates=candidates,
        time_grid=time_grid,
        horizon_end=request.planning_horizon.end,
        strategy=request.strategy,
        solve_result=solve_result,
        fixed_blocks=request.fixed_blocks,
        available_resources=available_resources,
        train_movements=request.train_movements,
        freight_forecasts=request.freight_forecasts,
        solver_time_ms=solver_time_ms,
        solver_version=CP_SAT_SOLVER_VERSION,
    )
