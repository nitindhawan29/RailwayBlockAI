from datetime import datetime, timedelta, timezone

import pytest

import optimizer.planner as planner_module
from optimizer.planner import run_planning_request
from optimizer.schemas import (
    AvailableResource,
    FixedBlock,
    FreightForecast,
    PlanningHorizon,
    PlanningRequest,
    PlanningResponse,
    PlanningStrategy,
    PlanningTask,
    SolverStatus,
    TrainMovement,
)


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


def instant(minutes: int) -> datetime:
    return ORIGIN + timedelta(minutes=minutes)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    department: str = "ENGG",
    start_minute: int = 0,
    end_minute: int = 120,
    predicted_duration_min: int = 30,
    priority: float = 50,
    risk: float = 0.2,
    overrun: float = 0,
    tower_wagon_required: bool = False,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department=department,
        work_type="maintenance",
        priority_score=priority,
        failure_risk=risk,
        requested_duration_min=predicted_duration_min,
        predicted_duration_min=predicted_duration_min,
        overrun_probability=overrun,
        earliest_start=instant(start_minute),
        latest_finish=instant(end_minute),
        tower_wagon_required=tower_wagon_required,
    )


def make_request(
    tasks: list[PlanningTask] | tuple[PlanningTask, ...] = (),
    *,
    strategy: PlanningStrategy = PlanningStrategy.BALANCED,
    horizon_minutes: int = 180,
    resources: list[AvailableResource] | tuple[AvailableResource, ...] = (),
    passengers: list[TrainMovement] | tuple[TrainMovement, ...] = (),
    freight: list[FreightForecast] | tuple[FreightForecast, ...] = (),
    fixed_blocks: list[FixedBlock] | tuple[FixedBlock, ...] = (),
) -> PlanningRequest:
    return PlanningRequest(
        run_id="RUN_E2E",
        planning_horizon=PlanningHorizon(
            start=ORIGIN,
            end=instant(horizon_minutes),
        ),
        strategy=strategy,
        tasks=list(tasks),
        candidate_windows=[],
        available_resources=list(resources),
        train_movements=list(passengers),
        freight_forecasts=list(freight),
        fixed_blocks=list(fixed_blocks),
    )


def wagon(resource_id: str) -> AvailableResource:
    return AvailableResource(
        resource_id=resource_id,
        resource_type="TOWER_WAGON",
        availability_probability=1,
    )


def passenger(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start_minute: int = 0,
    end_minute: int = 30,
) -> TrainMovement:
    return TrainMovement(
        train_id=train_id,
        section_id=section_id,
        entry_time=instant(start_minute),
        exit_time=instant(end_minute),
    )


def freight(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start_minute: int = 0,
    end_minute: int = 30,
) -> FreightForecast:
    return FreightForecast(
        train_id=train_id,
        section_id=section_id,
        entry_time=instant(start_minute),
        exit_time=instant(end_minute),
    )


def fixed(
    block_id: str,
    *,
    section_id: str = "SEC_X",
    start_minute: int = 60,
    end_minute: int = 120,
    task_ids: tuple[str, ...] = (),
    resource_ids: tuple[str, ...] = (),
) -> FixedBlock:
    return FixedBlock(
        block_id=block_id,
        section_id=section_id,
        start_time=instant(start_minute),
        end_time=instant(end_minute),
        task_ids=list(task_ids),
        resource_ids=list(resource_ids),
        block_types=["TRAFFIC"],
    )


def selected_task_ids(response: PlanningResponse) -> set[str]:
    return {task_id for block in response.blocks for task_id in block.task_ids}


def block_for_task(response: PlanningResponse, task_id: str) -> object:
    return next(block for block in response.blocks if task_id in block.task_ids)


def overlap(left: object, right: object) -> bool:
    return (
        left.start_time < right.end_time  # type: ignore[attr-defined]
        and right.start_time < left.end_time  # type: ignore[attr-defined]
    )


def structural(response: PlanningResponse) -> dict[str, object]:
    payload = response.model_dump(by_alias=True)
    del payload["solverTimeMs"]
    return payload


def test_singleton_candidate_flows_end_to_end() -> None:
    result = run_planning_request(make_request([make_task("A")]))

    assert selected_task_ids(result) == {"A"}


def test_cross_department_shadow_block_is_generated_and_selected() -> None:
    tasks = [
        make_task("A", department="ENGG", end_minute=30),
        make_task("B", department="ELECTRICAL", end_minute=30),
    ]
    result = run_planning_request(make_request(tasks))

    assert len(result.blocks) == 1
    assert result.blocks[0].task_ids == ["A", "B"]


def test_cp3_reserved_duration_reaches_public_response() -> None:
    task = make_task(
        "A",
        end_minute=180,
        predicted_duration_min=132,
        overrun=0.18,
    )
    result = run_planning_request(make_request([task]))

    assert result.blocks[0].reserved_duration_min == 145


def test_balanced_public_path_prefers_high_priority() -> None:
    tasks = [
        make_task("A", end_minute=30, priority=90, risk=0),
        make_task("B", end_minute=30, priority=40, risk=0.9),
    ]
    result = run_planning_request(
        make_request(tasks, strategy=PlanningStrategy.BALANCED)
    )

    assert selected_task_ids(result) == {"A"}


def test_critical_first_public_path_prefers_high_risk() -> None:
    tasks = [
        make_task("A", end_minute=30, priority=90, risk=0),
        make_task("B", end_minute=30, priority=40, risk=0.9),
    ]
    result = run_planning_request(
        make_request(tasks, strategy=PlanningStrategy.CRITICAL_FIRST)
    )

    assert selected_task_ids(result) == {"B"}


def test_max_maintenance_clearance_prefers_two_tasks() -> None:
    tasks = [
        make_task("A", end_minute=60, predicted_duration_min=60, priority=100),
        make_task("B", end_minute=30, predicted_duration_min=30, priority=10),
        make_task(
            "C",
            start_minute=30,
            end_minute=60,
            predicted_duration_min=30,
            priority=10,
        ),
    ]
    result = run_planning_request(
        make_request(
            tasks,
            strategy=PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
            horizon_minutes=60,
        )
    )

    assert selected_task_ids(result) == {"B", "C"}


def test_max_train_availability_prefers_shorter_closure() -> None:
    tasks = [
        make_task("LONG", end_minute=60, predicted_duration_min=60),
        make_task("SHORT", end_minute=60, predicted_duration_min=30),
    ]
    result = run_planning_request(
        make_request(
            tasks,
            strategy=PlanningStrategy.MAX_TRAIN_AVAILABILITY,
            horizon_minutes=60,
        )
    )

    assert selected_task_ids(result) == {"SHORT"}


def test_train_availability_never_emits_proxy_as_kpi() -> None:
    tasks = [
        make_task("LONG", end_minute=60, predicted_duration_min=60),
        make_task("SHORT", end_minute=60, predicted_duration_min=30),
    ]
    result = run_planning_request(
        make_request(
            tasks,
            strategy=PlanningStrategy.MAX_TRAIN_AVAILABILITY,
            horizon_minutes=60,
        )
    )

    assert result.blocks[0].affected_train_minutes is None


def test_same_section_passenger_traffic_blocks_maintenance() -> None:
    task = make_task("A", end_minute=30)
    result = run_planning_request(
        make_request([task], passengers=[passenger("P1")])
    )

    assert result.blocks == []


def test_same_section_freight_traffic_blocks_maintenance() -> None:
    task = make_task("A", end_minute=30)
    result = run_planning_request(
        make_request([task], freight=[freight("F1")])
    )

    assert result.blocks == []


def test_other_section_traffic_is_independent() -> None:
    task = make_task("A", section_id="SEC_X", end_minute=30)
    result = run_planning_request(
        make_request(
            [task],
            passengers=[passenger("P1", section_id="SEC_Y")],
        )
    )

    assert selected_task_ids(result) == {"A"}


def test_outward_traffic_rounding_protects_subslot_movement() -> None:
    task = make_task("A", end_minute=5, predicted_duration_min=5)
    movement = passenger("P1", start_minute=2, end_minute=3)
    result = run_planning_request(
        make_request([task], passengers=[movement], horizon_minutes=10)
    )

    assert result.blocks == []


def test_tower_wagon_task_receives_physical_resource() -> None:
    task = make_task("A", tower_wagon_required=True)
    result = run_planning_request(
        make_request([task], resources=[wagon("TW_01")])
    )

    assert result.blocks[0].resource_ids == ["TW_01"]


def test_missing_tower_wagon_leaves_required_task_unscheduled() -> None:
    task = make_task("A", tower_wagon_required=True)
    result = run_planning_request(make_request([task]))

    assert result.blocks == []
    assert result.unscheduled_tasks[0].reason == "INSUFFICIENT_TOWER_WAGON_CAPACITY"


def test_one_wagon_serves_two_sections_sequentially() -> None:
    tasks = [
        make_task("A", section_id="SEC_X", end_minute=60, tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", end_minute=60, tower_wagon_required=True),
    ]
    result = run_planning_request(
        make_request(tasks, resources=[wagon("TW_01")], horizon_minutes=60)
    )
    blocks = sorted(result.blocks, key=lambda block: block.start_time)

    assert selected_task_ids(result) == {"A", "B"}
    assert all(block.resource_ids == ["TW_01"] for block in blocks)
    assert blocks[0].end_time <= blocks[1].start_time


def test_two_wagons_allow_parallel_different_sections() -> None:
    tasks = [
        make_task("A", section_id="SEC_X", end_minute=30, tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", end_minute=30, tower_wagon_required=True),
    ]
    result = run_planning_request(
        make_request(
            tasks,
            resources=[wagon("TW_01"), wagon("TW_02")],
            horizon_minutes=30,
        )
    )

    assert selected_task_ids(result) == {"A", "B"}
    assert {tuple(block.resource_ids) for block in result.blocks} == {
        ("TW_01",),
        ("TW_02",),
    }
    assert len({block.start_time for block in result.blocks}) == 1


def test_physical_resource_never_self_overlaps() -> None:
    tasks = [
        make_task("A", section_id="SEC_X", end_minute=90, tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", end_minute=90, tower_wagon_required=True),
        make_task("C", section_id="SEC_Z", end_minute=90, tower_wagon_required=True),
    ]
    result = run_planning_request(
        make_request(tasks, resources=[wagon("TW_01")], horizon_minutes=90)
    )
    blocks = sorted(result.blocks, key=lambda block: block.start_time)

    assert len(blocks) == 3
    assert all(blocks[index].end_time <= blocks[index + 1].start_time for index in range(2))


def test_fixed_task_is_never_returned_as_new_block() -> None:
    locked = fixed("BLOCK_LOCKED", task_ids=("A",), start_minute=30, end_minute=60)
    result = run_planning_request(
        make_request([make_task("A")], fixed_blocks=[locked])
    )

    assert result.blocks == []


def test_fixed_task_is_not_reported_unscheduled() -> None:
    locked = fixed("BLOCK_LOCKED", task_ids=("A",), start_minute=30, end_minute=60)
    result = run_planning_request(
        make_request([make_task("A")], fixed_blocks=[locked])
    )

    assert result.unscheduled_tasks == []


def test_fixed_section_occupancy_moves_new_work() -> None:
    locked = fixed("BLOCK_LOCKED", start_minute=30, end_minute=60)
    task = make_task("B", start_minute=30, end_minute=90)
    result = run_planning_request(
        make_request([task], fixed_blocks=[locked], horizon_minutes=90)
    )

    assert result.blocks[0].start_time == instant(60)


def test_fixed_resource_occupancy_moves_new_work() -> None:
    locked = fixed(
        "BLOCK_LOCKED",
        section_id="SEC_X",
        start_minute=30,
        end_minute=60,
        resource_ids=("TW_01",),
    )
    task = make_task(
        "C",
        section_id="SEC_Y",
        start_minute=30,
        end_minute=90,
        tower_wagon_required=True,
    )
    result = run_planning_request(
        make_request(
            [task],
            resources=[wagon("TW_01")],
            fixed_blocks=[locked],
            horizon_minutes=90,
        )
    )

    assert result.blocks[0].start_time == instant(60)


def test_replan_response_is_movable_only() -> None:
    locked = fixed("BLOCK_LOCKED", task_ids=("A",), start_minute=30, end_minute=60)
    tasks = [make_task("A"), make_task("B", section_id="SEC_Y")]
    result = run_planning_request(make_request(tasks, fixed_blocks=[locked]))

    assert [block.block_id for block in result.blocks] == [
        next(block.block_id for block in result.blocks if "B" in block.task_ids)
    ]
    assert "BLOCK_LOCKED" not in {block.block_id for block in result.blocks}


def test_updated_traffic_changes_movable_feasibility() -> None:
    task = make_task("B", end_minute=30)
    clear = run_planning_request(make_request([task], horizon_minutes=30))
    disrupted = run_planning_request(
        make_request(
            [task],
            passengers=[passenger("P1")],
            horizon_minutes=30,
        )
    )

    assert selected_task_ids(clear) == {"B"}
    assert disrupted.blocks == []


def test_resource_omission_reduces_movable_capacity() -> None:
    task = make_task("A", tower_wagon_required=True)
    available = run_planning_request(
        make_request([task], resources=[wagon("TW_01")])
    )
    omitted = run_planning_request(make_request([task]))

    assert selected_task_ids(available) == {"A"}
    assert omitted.blocks == []


def test_fixed_passenger_conflict_returns_infeasible_response() -> None:
    locked = fixed("F1", start_minute=60, end_minute=120)
    result = run_planning_request(
        make_request(
            passengers=[passenger("P1", start_minute=90, end_minute=105)],
            fixed_blocks=[locked],
        )
    )

    assert result.solver_status is SolverStatus.INFEASIBLE
    assert result.blocks == []


def test_fixed_freight_conflict_returns_infeasible_response() -> None:
    locked = fixed("F1", start_minute=60, end_minute=120)
    result = run_planning_request(
        make_request(
            freight=[freight("F1", start_minute=90, end_minute=105)],
            fixed_blocks=[locked],
        )
    )

    assert result.solver_status is SolverStatus.INFEASIBLE
    assert result.blocks == []


def test_overlapping_fixed_sections_return_infeasible() -> None:
    blocks = [
        fixed("F1", start_minute=60, end_minute=120),
        fixed("F2", start_minute=90, end_minute=150),
    ]
    result = run_planning_request(make_request(fixed_blocks=blocks))

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_overlapping_fixed_resource_use_returns_infeasible() -> None:
    blocks = [
        fixed(
            "F1",
            section_id="SEC_X",
            start_minute=60,
            end_minute=120,
            resource_ids=("TW_01",),
        ),
        fixed(
            "F2",
            section_id="SEC_Y",
            start_minute=90,
            end_minute=150,
            resource_ids=("TW_01",),
        ),
    ]
    result = run_planning_request(make_request(fixed_blocks=blocks))

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_no_candidate_reason_flows_through_public_orchestration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        planner_module,
        "generate_shadow_block_candidates",
        lambda tasks, grid: (),
    )
    result = run_planning_request(make_request([make_task("A")]))

    assert result.unscheduled_tasks[0].reason == "NO_CANDIDATE"


def test_no_usable_window_reason_flows_end_to_end() -> None:
    task = make_task("A", end_minute=5, predicted_duration_min=10)
    result = run_planning_request(make_request([task], horizon_minutes=10))

    assert result.unscheduled_tasks[0].reason == "NO_USABLE_WINDOW"


def test_tower_wagon_shortage_reason_flows_end_to_end() -> None:
    task = make_task("A", tower_wagon_required=True)
    result = run_planning_request(make_request([task]))

    assert result.unscheduled_tasks[0].reason == "INSUFFICIENT_TOWER_WAGON_CAPACITY"


def test_joint_constraints_reason_flows_end_to_end() -> None:
    tasks = [
        make_task("A", end_minute=30, priority=100),
        make_task("B", end_minute=30, priority=1),
    ]
    result = run_planning_request(make_request(tasks, horizon_minutes=30))
    reasons = {item.task_id: item.reason for item in result.unscheduled_tasks}

    assert reasons == {"B": "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS"}


def test_public_block_id_is_deterministic() -> None:
    request = make_request([make_task("A")])

    assert run_planning_request(request).blocks[0].block_id == run_planning_request(
        request
    ).blocks[0].block_id


def test_public_kpis_remain_nullable() -> None:
    block = run_planning_request(make_request([make_task("A")])).blocks[0]

    assert block.utilization_pct is None
    assert block.affected_train_minutes is None


def test_public_solver_version_is_frozen() -> None:
    assert run_planning_request(make_request()).solver_version == "cp-sat-v1"


def test_block_order_is_deterministic() -> None:
    tasks = [
        make_task("Z", section_id="SEC_Z"),
        make_task("A", section_id="SEC_A"),
    ]
    result = run_planning_request(make_request(tasks))

    assert [block.section_id for block in result.blocks] == ["SEC_A", "SEC_Z"]


def test_unscheduled_order_is_deterministic() -> None:
    tasks = [
        make_task("C", tower_wagon_required=True),
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    ]
    result = run_planning_request(make_request(tasks))

    assert [task.task_id for task in result.unscheduled_tasks] == ["A", "B", "C"]


def test_warnings_are_deterministic() -> None:
    request = make_request(
        [make_task("A")],
        strategy=PlanningStrategy.MAX_TRAIN_AVAILABILITY,
    )

    assert run_planning_request(request).warnings == run_planning_request(request).warnings


def test_response_has_camel_case_serialization() -> None:
    dumped = run_planning_request(make_request([make_task("A")])).model_dump(
        by_alias=True
    )

    assert "solverStatus" in dumped
    assert "solverTimeMs" in dumped
    assert "reservedDurationMin" in dumped["blocks"][0]


def test_repeated_run_is_structurally_identical_excluding_time() -> None:
    request = make_request(
        [
            make_task("A", section_id="SEC_A"),
            make_task("B", section_id="SEC_B"),
        ]
    )

    assert structural(run_planning_request(request)) == structural(
        run_planning_request(request)
    )


def test_reversing_task_order_preserves_structural_result() -> None:
    tasks = [
        make_task("A", section_id="SEC_A"),
        make_task("B", section_id="SEC_B"),
    ]
    forward = run_planning_request(make_request(tasks))
    reverse = run_planning_request(make_request(list(reversed(tasks))))

    assert structural(forward) == structural(reverse)


def test_reversing_passenger_order_preserves_structural_result() -> None:
    movements = [
        passenger("P1", section_id="SEC_Y", start_minute=0, end_minute=10),
        passenger("P2", section_id="SEC_Y", start_minute=20, end_minute=30),
    ]
    task = make_task("A", section_id="SEC_X")
    forward = run_planning_request(make_request([task], passengers=movements))
    reverse = run_planning_request(
        make_request([task], passengers=list(reversed(movements)))
    )

    assert structural(forward) == structural(reverse)


def test_reversing_freight_order_preserves_structural_result() -> None:
    records = [
        freight("F1", section_id="SEC_Y", start_minute=0, end_minute=10),
        freight("F2", section_id="SEC_Y", start_minute=20, end_minute=30),
    ]
    task = make_task("A", section_id="SEC_X")
    forward = run_planning_request(make_request([task], freight=records))
    reverse = run_planning_request(
        make_request([task], freight=list(reversed(records)))
    )

    assert structural(forward) == structural(reverse)


def test_reversing_fixed_order_preserves_structural_result() -> None:
    blocks = [
        fixed("F1", section_id="SEC_A", start_minute=60, end_minute=90),
        fixed("F2", section_id="SEC_B", start_minute=120, end_minute=150),
    ]
    task = make_task("A", section_id="SEC_X")
    forward = run_planning_request(make_request([task], fixed_blocks=blocks))
    reverse = run_planning_request(
        make_request([task], fixed_blocks=list(reversed(blocks)))
    )

    assert structural(forward) == structural(reverse)


def test_reversing_resource_order_preserves_schedule_invariants() -> None:
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]
    resources = [wagon("TW_01"), wagon("TW_02")]
    forward = run_planning_request(make_request(tasks, resources=resources))
    reverse = run_planning_request(
        make_request(tasks, resources=list(reversed(resources)))
    )

    assert selected_task_ids(forward) == selected_task_ids(reverse) == {"A", "B"}
    assert all(len(block.resource_ids) == 1 for block in forward.blocks + reverse.blocks)
