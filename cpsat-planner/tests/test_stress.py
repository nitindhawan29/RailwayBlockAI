from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import pytest

from optimizer.grouping import generate_shadow_block_candidates
from optimizer.planner import run_planning_request
from optimizer.schemas import (
    AvailableResource,
    FreightForecast,
    PlanningHorizon,
    PlanningRequest,
    PlanningResponse,
    PlanningStrategy,
    PlanningTask,
    SolverStatus,
    TrainMovement,
)
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)
HORIZON_END = ORIGIN + timedelta(hours=8)


@dataclass(frozen=True)
class StressRun:
    request: PlanningRequest
    response: PlanningResponse
    candidate_count: int


def _task(section_index: int, task_index: int) -> PlanningTask:
    task_id = f"T_{section_index:02d}_{task_index}"
    return PlanningTask(
        task_id=task_id,
        section_id=f"SEC_{section_index:02d}",
        department=("ENGG", "ELECTRICAL", "SIGNAL")[task_index],
        work_type="maintenance",
        priority_score=40 + task_index * 10,
        failure_risk=0.1 + task_index * 0.1,
        requested_duration_min=20 + task_index * 5,
        predicted_duration_min=20 + task_index * 5,
        overrun_probability=0,
        earliest_start=ORIGIN,
        latest_finish=HORIZON_END,
        tower_wagon_required=(task_index == 0 and section_index % 3 == 0),
    )


def _passenger(section_index: int) -> TrainMovement:
    return TrainMovement(
        train_id=f"P_{section_index:02d}",
        section_id=f"SEC_{section_index:02d}",
        entry_time=ORIGIN,
        exit_time=ORIGIN + timedelta(minutes=15),
    )


def _freight(section_index: int) -> FreightForecast:
    return FreightForecast(
        train_id=f"F_{section_index:02d}",
        section_id=f"SEC_{section_index:02d}",
        entry_time=ORIGIN + timedelta(hours=2),
        exit_time=ORIGIN + timedelta(hours=2, minutes=15),
    )


def _resource(index: int) -> AvailableResource:
    return AvailableResource(
        resource_id=f"TW_{index:02d}",
        resource_type="TOWER_WAGON",
        availability_probability=0.75 + index * 0.01,
    )


@pytest.fixture(scope="module")
def stress_run() -> StressRun:
    tasks = [_task(section, task) for section in range(20) for task in range(3)]
    passengers = [_passenger(section) for section in range(0, 20, 4)]
    freight = [_freight(section) for section in range(0, 20, 5)]
    resources = [_resource(index) for index in range(8)]
    request = PlanningRequest(
        run_id="STRESS_60",
        planning_horizon=PlanningHorizon(start=ORIGIN, end=HORIZON_END),
        strategy=PlanningStrategy.BALANCED,
        tasks=tasks,
        candidate_windows=[],
        available_resources=resources,
        train_movements=passengers,
        freight_forecasts=freight,
        fixed_blocks=[],
    )
    candidates = generate_shadow_block_candidates(
        request.tasks,
        SolverTimeGrid(origin=request.planning_horizon.start),
    )
    return StressRun(
        request=request,
        response=run_planning_request(request),
        candidate_count=len(candidates),
    )


def _overlap(
    left_start: datetime,
    left_end: datetime,
    right_start: datetime,
    right_end: datetime,
) -> bool:
    return left_start < right_end and right_start < left_end


def test_sixty_task_stress_run_completes(stress_run: StressRun) -> None:
    assert len(stress_run.request.tasks) == 60
    assert stress_run.candidate_count == 140
    assert stress_run.response.solver_status is SolverStatus.OPTIMAL


def test_stress_selected_tasks_are_unique(stress_run: StressRun) -> None:
    selected = [
        task_id for block in stress_run.response.blocks for task_id in block.task_ids
    ]

    assert len(selected) == len(set(selected))
    assert len(selected) == 60


def test_stress_same_section_blocks_do_not_overlap(stress_run: StressRun) -> None:
    for left_index, left in enumerate(stress_run.response.blocks):
        for right in stress_run.response.blocks[left_index + 1 :]:
            if left.section_id == right.section_id:
                assert not _overlap(
                    left.start_time,
                    left.end_time,
                    right.start_time,
                    right.end_time,
                )


def test_stress_blocks_avoid_all_same_section_traffic(stress_run: StressRun) -> None:
    traffic = [
        *stress_run.request.train_movements,
        *stress_run.request.freight_forecasts,
    ]
    for block in stress_run.response.blocks:
        for movement in traffic:
            if block.section_id == movement.section_id:
                assert not _overlap(
                    block.start_time,
                    block.end_time,
                    movement.entry_time,
                    movement.exit_time,
                )


def test_stress_resource_assignments_are_valid_and_nonoverlapping(
    stress_run: StressRun,
) -> None:
    valid_ids = {
        resource.resource_id for resource in stress_run.request.available_resources
    }
    by_resource: dict[str, list[object]] = {}
    for block in stress_run.response.blocks:
        assert set(block.resource_ids) <= valid_ids
        for resource_id in block.resource_ids:
            by_resource.setdefault(resource_id, []).append(block)
    for blocks in by_resource.values():
        canonical = sorted(blocks, key=lambda block: block.start_time)  # type: ignore[attr-defined]
        assert all(
            canonical[index].end_time <= canonical[index + 1].start_time  # type: ignore[attr-defined]
            for index in range(len(canonical) - 1)
        )


def test_stress_response_revalidates_against_public_schema(
    stress_run: StressRun,
) -> None:
    revalidated = PlanningResponse.model_validate(
        stress_run.response.model_dump(by_alias=True)
    )

    assert revalidated == stress_run.response
    assert all(block.utilization_pct is None for block in revalidated.blocks)
    assert all(block.affected_train_minutes is None for block in revalidated.blocks)
