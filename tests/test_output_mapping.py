from dataclasses import FrozenInstanceError
from datetime import datetime, timedelta, timezone

import pytest

from optimizer.cp_sat_solver import (
    ReplanFixedBlock,
    ReplanScheduleResult,
    ResourceScheduledCandidate,
    solve_strategy_schedule,
)
from optimizer.grouping import ShadowBlockCandidate
from optimizer.output import (
    AFFECTED_TRAIN_MINUTES_CONTRACT_BLOCKER,
    AVAILABILITY_PROBABILITY_WARNING,
    CP_SAT_SOLVER_VERSION,
    FEASIBLE_STATUS_WARNING,
    FIXED_RESERVED_DURATION_CONTRACT_BLOCKER,
    FIXED_TASK_IDS_CONTRACT_BLOCKER,
    INFEASIBLE_STATUS_WARNING,
    MOVABLE_BLOCK_ID_PREFIX,
    RESOURCE_TRAVEL_WARNING,
    TRAIN_AVAILABILITY_PROXY_WARNING,
    TRAIN_IMPACT_WARNING,
    UNKNOWN_STATUS_WARNING,
    UTILIZATION_CONTRACT_BLOCKER,
    UTILIZATION_WARNING,
    OutputBlockSource,
    OutputMappingError,
    PlanningOutput,
    PlanningOutputBlock,
    PlanningOutputUnscheduledTask,
    UnscheduledReason,
    build_planning_output,
)
from optimizer.schemas import (
    AvailableResource,
    FixedBlock,
    PlanningResponse,
    PlanningStrategy,
    PlanningTask,
    ScheduledBlock,
    SolverStatus,
    TrainMovement,
)
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)
HORIZON_END = ORIGIN + timedelta(hours=2)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def at(slot: int) -> datetime:
    return ORIGIN + timedelta(minutes=5 * slot)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 0,
    end_slot: int = 24,
    tower_wagon_required: bool = False,
    priority: float = 50,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department=f"D_{task_id}",
        work_type="maintenance",
        priority_score=priority,
        failure_risk=0.2,
        requested_duration_min=30,
        predicted_duration_min=30,
        overrun_probability=0,
        earliest_start=at(start_slot),
        latest_finish=at(end_slot),
        tower_wagon_required=tower_wagon_required,
    )


def make_candidate(
    candidate_id: str,
    task_ids: tuple[str, ...],
    *,
    section_id: str = "SEC_X",
    start_slot: int = 0,
    end_slot: int = 24,
    reserved_slots: int = 6,
    block_types: tuple[str, ...] = ("TRAFFIC",),
    window_feasible: bool = True,
) -> ShadowBlockCandidate:
    return ShadowBlockCandidate(
        candidate_id=candidate_id,
        section_id=section_id,
        task_ids=task_ids,
        departments=tuple(f"D{index}" for index, _ in enumerate(task_ids)),
        earliest_start=at(start_slot),
        latest_finish=at(end_slot),
        window_start_slot=start_slot,
        window_end_slot=end_slot,
        reserved_slots=reserved_slots,
        reserved_duration_min=5 * reserved_slots,
        block_types=block_types,
        window_feasible=window_feasible,
    )


def selected_from(
    candidate: ShadowBlockCandidate,
    *,
    start_slot: int = 0,
    resource_ids: tuple[str, ...] = (),
) -> ResourceScheduledCandidate:
    return ResourceScheduledCandidate(
        candidate_id=candidate.candidate_id,
        section_id=candidate.section_id,
        task_ids=candidate.task_ids,
        start_slot=start_slot,
        end_slot=start_slot + candidate.reserved_slots,
        reserved_slots=candidate.reserved_slots,
        reserved_duration_min=candidate.reserved_duration_min,
        block_types=candidate.block_types,
        resource_ids=resource_ids,
    )


def make_fixed(
    block_id: str = "FIXED_1",
    *,
    section_id: str = "SEC_X",
    start_time: datetime | None = None,
    end_time: datetime | None = None,
    task_ids: tuple[str, ...] = ("A",),
    resource_ids: tuple[str, ...] = (),
    block_types: tuple[str, ...] = ("TRAFFIC",),
) -> FixedBlock:
    return FixedBlock(
        block_id=block_id,
        section_id=section_id,
        start_time=start_time if start_time is not None else at(6),
        end_time=end_time if end_time is not None else at(12),
        task_ids=list(task_ids),
        resource_ids=list(resource_ids),
        block_types=list(block_types),
    )


def as_result_fixed(block: FixedBlock) -> ReplanFixedBlock:
    return ReplanFixedBlock(
        block_id=block.block_id,
        section_id=block.section_id,
        start_time=block.start_time,
        end_time=block.end_time,
        task_ids=tuple(block.task_ids),
        resource_ids=tuple(block.resource_ids),
        block_types=tuple(block.block_types),
    )


def make_result(
    *,
    selected: tuple[ResourceScheduledCandidate, ...] = (),
    fixed_blocks: tuple[FixedBlock, ...] = (),
    status: SolverStatus = SolverStatus.OPTIMAL,
) -> ReplanScheduleResult:
    selected_task_ids = {
        task_id for candidate in selected for task_id in candidate.task_ids
    }
    return ReplanScheduleResult(
        solver_status=status,
        fixed_blocks=tuple(as_result_fixed(block) for block in fixed_blocks),
        selected_candidates=selected,
        scheduled_task_count=len(selected_task_ids),
        selected_block_count=len(selected),
        fixed_block_count=len(fixed_blocks),
    )


def wagon(
    resource_id: str = "TW_01",
    *,
    resource_type: str = "TOWER_WAGON",
    probability: float = 1,
) -> AvailableResource:
    return AvailableResource(
        resource_id=resource_id,
        resource_type=resource_type,
        availability_probability=probability,
    )


def passenger() -> TrainMovement:
    return TrainMovement(
        train_id="P1",
        section_id="SEC_X",
        entry_time=at(8),
        exit_time=at(10),
    )


def build(
    *,
    tasks: tuple[PlanningTask, ...] = (),
    candidates: tuple[ShadowBlockCandidate, ...] = (),
    selected: tuple[ResourceScheduledCandidate, ...] = (),
    fixed_blocks: tuple[FixedBlock, ...] = (),
    resources: tuple[AvailableResource, ...] = (),
    strategy: PlanningStrategy = PlanningStrategy.BALANCED,
    status: SolverStatus = SolverStatus.OPTIMAL,
    solver_time_ms: int = 17,
    solver_version: str = CP_SAT_SOLVER_VERSION,
    solve_result: ReplanScheduleResult | None = None,
    grid: SolverTimeGrid | None = None,
    horizon_end: datetime = HORIZON_END,
    train_movements: tuple[TrainMovement, ...] = (),
) -> PlanningOutput:
    active_grid = grid if grid is not None else SolverTimeGrid(origin=ORIGIN)
    result = (
        solve_result
        if solve_result is not None
        else make_result(selected=selected, fixed_blocks=fixed_blocks, status=status)
    )
    return build_planning_output(
        tasks=tasks,
        candidates=candidates,
        time_grid=active_grid,
        horizon_end=horizon_end,
        strategy=strategy,
        solve_result=result,
        fixed_blocks=fixed_blocks,
        available_resources=resources,
        train_movements=train_movements,
        solver_time_ms=solver_time_ms,
        solver_version=solver_version,
    )


def test_supported_result_type_is_internal_immutable_output() -> None:
    output = build()

    assert isinstance(output, PlanningOutput)
    assert not isinstance(output, PlanningResponse)


def test_output_is_frozen() -> None:
    output = build()

    with pytest.raises(FrozenInstanceError):
        output.solver_time_ms = 20  # type: ignore[misc]


def test_output_collections_are_tuples() -> None:
    output = build()

    assert isinstance(output.blocks, tuple)
    assert isinstance(output.unscheduled_tasks, tuple)
    assert isinstance(output.warnings, tuple)
    assert isinstance(output.planning_response_blockers, tuple)


@pytest.mark.parametrize("status", tuple(SolverStatus))
def test_solver_status_is_preserved_exactly(status: SolverStatus) -> None:
    assert build(status=status).solver_status is status


def test_solver_time_is_preserved() -> None:
    assert build(solver_time_ms=1234).solver_time_ms == 1234


def test_zero_solver_time_is_valid() -> None:
    assert build(solver_time_ms=0).solver_time_ms == 0


def test_solver_version_default_is_stable() -> None:
    assert build().solver_version == "cpsat-planner-v1"


def test_explicit_solver_version_is_preserved() -> None:
    assert build(solver_version="test-version").solver_version == "test-version"


def test_strategy_is_preserved() -> None:
    output = build(strategy=PlanningStrategy.CRITICAL_FIRST)

    assert output.strategy is PlanningStrategy.CRITICAL_FIRST


def test_scheduled_block_contract_requires_utilization() -> None:
    assert ScheduledBlock.model_fields["utilization_pct"].is_required()


def test_scheduled_block_contract_requires_affected_train_minutes() -> None:
    assert ScheduledBlock.model_fields["affected_train_minutes"].is_required()


def test_scheduled_block_contract_requires_reserved_duration() -> None:
    assert ScheduledBlock.model_fields["reserved_duration_min"].is_required()


def test_scheduled_block_contract_requires_nonempty_task_ids() -> None:
    assert ScheduledBlock.model_fields["task_ids"].metadata


def test_movable_output_reports_kpi_contract_blockers() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    output = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    )

    assert output.planning_response_blockers == (
        UTILIZATION_CONTRACT_BLOCKER,
        AFFECTED_TRAIN_MINUTES_CONTRACT_BLOCKER,
    )


def test_fixed_output_reports_reserved_duration_contract_blocker() -> None:
    fixed = make_fixed()
    output = build(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert FIXED_RESERVED_DURATION_CONTRACT_BLOCKER in output.planning_response_blockers


def test_empty_fixed_task_ids_report_contract_blocker() -> None:
    fixed = make_fixed(task_ids=())
    output = build(fixed_blocks=(fixed,))

    assert FIXED_TASK_IDS_CONTRACT_BLOCKER in output.planning_response_blockers


def test_no_block_has_no_block_contract_blocker() -> None:
    assert build().planning_response_blockers == ()


def test_output_block_omits_unfrozen_kpis() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    ).blocks[0]

    assert not hasattr(block, "utilization_pct")
    assert not hasattr(block, "affected_train_minutes")


def test_selected_start_slot_maps_to_grid_datetime() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate, start_slot=3),),
    ).blocks[0]

    assert block.start_time == at(3)


def test_selected_end_slot_maps_to_grid_datetime() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), reserved_slots=7)
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate, start_slot=3),),
    ).blocks[0]

    assert block.end_time == at(10)


def test_movable_task_ids_are_preserved() -> None:
    tasks = (make_task("A"), make_task("B"))
    candidate = make_candidate("C_AB", ("A", "B"))
    block = build(
        tasks=tasks,
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    ).blocks[0]

    assert block.task_ids == ("A", "B")


def test_movable_block_types_are_preserved() -> None:
    task = make_task("A")
    candidate = make_candidate(
        "C_A",
        ("A",),
        block_types=("TRAFFIC", "POWER", "DISCONNECTION"),
    )
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    ).blocks[0]

    assert block.block_types == ("TRAFFIC", "POWER", "DISCONNECTION")


def test_movable_resource_ids_are_preserved() -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate, resource_ids=("TW_01",)),),
        resources=(wagon(),),
    ).blocks[0]

    assert block.resource_ids == ("TW_01",)


def test_movable_reserved_duration_is_preserved() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), reserved_slots=7)
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    ).blocks[0]

    assert block.reserved_duration_min == 35


def test_movable_source_is_explicit() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))

    assert build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    ).blocks[0].source is OutputBlockSource.MOVABLE


def test_movable_block_id_is_derived_from_candidate_id() -> None:
    task = make_task("A")
    candidate = make_candidate("CAND__5:SEC_X__1:A", ("A",))
    block = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    ).blocks[0]

    assert block.block_id == f"{MOVABLE_BLOCK_ID_PREFIX}{candidate.candidate_id}"


def test_repeated_mapping_gives_same_movable_block_id() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    selected = (selected_from(candidate),)

    left = build(tasks=(task,), candidates=(candidate,), selected=selected)
    right = build(tasks=(task,), candidates=(candidate,), selected=selected)

    assert left.blocks[0].block_id == right.blocks[0].block_id


def test_distinct_candidates_give_unique_block_ids() -> None:
    tasks = (make_task("A", section_id="SEC_A"), make_task("B", section_id="SEC_B"))
    first = make_candidate("C_A", ("A",), section_id="SEC_A")
    second = make_candidate("C_B", ("B",), section_id="SEC_B")
    output = build(
        tasks=tasks,
        candidates=(first, second),
        selected=(selected_from(first), selected_from(second)),
    )

    assert len({block.block_id for block in output.blocks}) == 2


def test_generated_and_fixed_block_id_collision_is_rejected() -> None:
    fixed = make_fixed(block_id="BLOCK__C_B", task_ids=("A",))
    tasks = (make_task("A"), make_task("B", section_id="SEC_Y"))
    candidate = make_candidate("C_B", ("B",), section_id="SEC_Y")

    with pytest.raises(OutputMappingError, match="collides"):
        build(
            tasks=tasks,
            candidates=(candidate,),
            selected=(selected_from(candidate),),
            fixed_blocks=(fixed,),
        )


def test_fixed_original_timestamps_are_preserved_exactly() -> None:
    start = ORIGIN + timedelta(hours=1, minutes=2)
    end = ORIGIN + timedelta(hours=1, minutes=58)
    fixed = make_fixed(start_time=start, end_time=end)
    block = build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0]

    assert block.start_time is start
    assert block.end_time is end


def test_fixed_solver_rounding_never_leaks_to_output() -> None:
    start = ORIGIN + timedelta(minutes=62)
    end = ORIGIN + timedelta(minutes=118)
    fixed = make_fixed(start_time=start, end_time=end)
    block = build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0]

    assert block.start_time != at(12)
    assert block.end_time != at(24)
    assert (block.start_time, block.end_time) == (start, end)


def test_fixed_block_id_is_preserved() -> None:
    fixed = make_fixed(block_id="AUTHORITATIVE_ID")

    assert build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0].block_id == "AUTHORITATIVE_ID"


def test_fixed_task_ids_are_preserved() -> None:
    fixed = make_fixed(task_ids=("A", "B"))

    assert build(
        tasks=(make_task("A"), make_task("B")),
        fixed_blocks=(fixed,),
    ).blocks[0].task_ids == ("A", "B")


def test_fixed_resource_ids_are_preserved() -> None:
    fixed = make_fixed(resource_ids=("TW_01", "TW_02"))

    assert build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0].resource_ids == ("TW_01", "TW_02")


def test_fixed_block_types_are_preserved() -> None:
    fixed = make_fixed(block_types=("POWER", "DISCONNECTION"))

    assert build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0].block_types == ("POWER", "DISCONNECTION")


def test_fixed_reserved_duration_is_not_manufactured() -> None:
    fixed = make_fixed()

    assert build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0].reserved_duration_min is None


def test_fixed_source_is_explicit() -> None:
    fixed = make_fixed()

    assert build(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks[0].source is OutputBlockSource.FIXED


def test_fixed_and_movable_blocks_have_chronological_order() -> None:
    fixed = make_fixed(start_time=at(12), end_time=at(18), task_ids=("A",))
    task_b = make_task("B", section_id="SEC_Y")
    candidate = make_candidate("C_B", ("B",), section_id="SEC_Y")
    output = build(
        tasks=(make_task("A"), task_b),
        candidates=(candidate,),
        selected=(selected_from(candidate, start_slot=0),),
        fixed_blocks=(fixed,),
    )

    assert tuple(block.block_id for block in output.blocks) == ("BLOCK__C_B", "FIXED_1")


def test_equal_start_blocks_order_by_section_then_id() -> None:
    fixed_z = make_fixed("Z", section_id="SEC_B", start_time=at(0), end_time=at(2), task_ids=())
    fixed_b = make_fixed("B", section_id="SEC_A", start_time=at(0), end_time=at(2), task_ids=())
    fixed_a = make_fixed("A", section_id="SEC_A", start_time=at(0), end_time=at(2), task_ids=())
    output = build(fixed_blocks=(fixed_z, fixed_b, fixed_a))

    assert tuple(block.block_id for block in output.blocks) == ("A", "B", "Z")


def test_selected_task_is_not_unscheduled() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    output = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    )

    assert output.unscheduled_tasks == ()


def test_fixed_task_is_not_unscheduled() -> None:
    fixed = make_fixed(task_ids=("A",))
    output = build(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert output.unscheduled_tasks == ()


def test_genuinely_remaining_task_is_unscheduled() -> None:
    output = build(tasks=(make_task("A"),))

    assert tuple(item.task_id for item in output.unscheduled_tasks) == ("A",)


def test_unscheduled_tasks_are_sorted_by_task_id() -> None:
    output = build(tasks=(make_task("C"), make_task("A"), make_task("B")))

    assert tuple(item.task_id for item in output.unscheduled_tasks) == ("A", "B", "C")


def test_no_candidate_reason_is_direct() -> None:
    output = build(tasks=(make_task("A"),))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NO_CANDIDATE


def test_all_window_infeasible_candidates_have_no_usable_window_reason() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), window_feasible=False)
    output = build(tasks=(task,), candidates=(candidate,))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NO_USABLE_WINDOW


def test_all_candidates_failing_horizon_fit_have_no_usable_window_reason() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), start_slot=20, end_slot=30, reserved_slots=6)
    output = build(tasks=(task,), candidates=(candidate,))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NO_USABLE_WINDOW


def test_negative_candidate_window_is_clipped_like_solver() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), start_slot=-4, end_slot=4, reserved_slots=6)
    output = build(tasks=(task,), candidates=(candidate,))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NO_USABLE_WINDOW


def test_one_usable_alternative_avoids_no_usable_window_reason() -> None:
    task = make_task("A")
    unusable = make_candidate("C_BAD", ("A",), window_feasible=False)
    usable = make_candidate("C_OK", ("A",))
    output = build(tasks=(task,), candidates=(unusable, usable))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS


def test_provable_tower_wagon_shortage_has_specific_reason() -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    output = build(tasks=(task,), candidates=(candidate,))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.INSUFFICIENT_TOWER_WAGON_CAPACITY


def test_group_demand_counts_each_tower_wagon_task() -> None:
    tasks = (
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    )
    group = make_candidate("C_AB", ("A", "B"))
    output = build(tasks=tasks, candidates=(group,), resources=(wagon(),))

    assert {item.reason for item in output.unscheduled_tasks} == {
        UnscheduledReason.INSUFFICIENT_TOWER_WAGON_CAPACITY
    }


def test_oversized_group_with_valid_singleton_is_not_false_shortage() -> None:
    tasks = (
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    )
    group = make_candidate("C_AB", ("A", "B"))
    singleton = make_candidate("C_A", ("A",))
    output = build(
        tasks=tasks,
        candidates=(group, singleton),
        resources=(wagon(),),
    )

    reasons = {item.task_id: item.reason for item in output.unscheduled_tasks}
    assert reasons["A"] is UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS
    assert reasons["B"] is UnscheduledReason.INSUFFICIENT_TOWER_WAGON_CAPACITY


def test_exact_tower_wagon_type_counts_as_capacity() -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    output = build(tasks=(task,), candidates=(candidate,), resources=(wagon(),))

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS


@pytest.mark.parametrize("resource_type", ("tower_wagon", "TOWER-WAGON", "CREW"))
def test_nonexact_resource_type_does_not_count_as_wagon(resource_type: str) -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    output = build(
        tasks=(task,),
        candidates=(candidate,),
        resources=(wagon(resource_type=resource_type),),
    )

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.INSUFFICIENT_TOWER_WAGON_CAPACITY


@pytest.mark.parametrize("probability", (0, 0.25, 1))
def test_availability_probability_does_not_change_capacity_reason(probability: float) -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    output = build(
        tasks=(task,),
        candidates=(candidate,),
        resources=(wagon(probability=probability),),
    )

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS


def test_feasible_competing_task_uses_joint_constraints_fallback() -> None:
    tasks = (make_task("A", priority=100), make_task("B", priority=1))
    candidates = (
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_B", ("B",), end_slot=6),
    )
    output = build(tasks=tasks, candidates=candidates)

    assert {item.reason.value for item in output.unscheduled_tasks} == {
        "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS"
    }


def test_priority_is_never_used_as_unscheduled_reason() -> None:
    task = make_task("LOW", priority=0)
    candidate = make_candidate("C_LOW", ("LOW",))
    output = build(tasks=(task,), candidates=(candidate,))

    assert "PRIORITY" not in output.unscheduled_tasks[0].reason.value


def test_traffic_is_not_claimed_without_dedicated_proof() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    output = build(
        tasks=(task,),
        candidates=(candidate,),
        train_movements=(passenger(),),
    )

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS


def test_infeasible_result_avoids_per_task_causal_claim() -> None:
    output = build(tasks=(make_task("A"),), status=SolverStatus.INFEASIBLE)

    assert output.unscheduled_tasks[0].reason is UnscheduledReason.NOT_SELECTED_UNDER_JOINT_CONSTRAINTS
    assert INFEASIBLE_STATUS_WARNING in output.warnings


@pytest.mark.parametrize("strategy", tuple(PlanningStrategy))
def test_output_builder_works_with_each_strategy_result(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    solve_result = solve_strategy_schedule(
        (candidate,),
        (task,),
        grid,
        HORIZON_END,
        strategy,
    )
    output = build_planning_output(
        tasks=(task,),
        candidates=(candidate,),
        time_grid=grid,
        horizon_end=HORIZON_END,
        strategy=strategy,
        solve_result=solve_result,
        solver_time_ms=1,
    )

    assert output.strategy is strategy
    assert output.solver_status is SolverStatus.OPTIMAL
    assert output.blocks[0].task_ids == ("A",)


def test_train_availability_proxy_warning_is_explicit() -> None:
    output = build(strategy=PlanningStrategy.MAX_TRAIN_AVAILABILITY)

    assert TRAIN_AVAILABILITY_PROXY_WARNING in output.warnings
    assert "not affectedTrainMinutes" in TRAIN_AVAILABILITY_PROXY_WARNING


def test_other_strategies_do_not_receive_proxy_warning() -> None:
    output = build(strategy=PlanningStrategy.BALANCED)

    assert TRAIN_AVAILABILITY_PROXY_WARNING not in output.warnings


def test_kpi_warnings_appear_only_when_blocks_exist() -> None:
    assert TRAIN_IMPACT_WARNING not in build().warnings
    assert UTILIZATION_WARNING not in build().warnings


def test_kpi_warnings_appear_for_mapped_blocks() -> None:
    fixed = make_fixed()
    output = build(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert TRAIN_IMPACT_WARNING in output.warnings
    assert UTILIZATION_WARNING in output.warnings


def test_resource_travel_warning_requires_assigned_resource() -> None:
    without_resource = build()
    fixed = make_fixed(resource_ids=("TW_01",))
    with_resource = build(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert RESOURCE_TRAVEL_WARNING not in without_resource.warnings
    assert RESOURCE_TRAVEL_WARNING in with_resource.warnings


def test_availability_probability_warning_requires_resource_metadata() -> None:
    assert AVAILABILITY_PROBABILITY_WARNING not in build().warnings
    assert AVAILABILITY_PROBABILITY_WARNING in build(resources=(wagon(),)).warnings


def test_feasible_status_has_nonoptimality_warning() -> None:
    assert FEASIBLE_STATUS_WARNING in build(status=SolverStatus.FEASIBLE).warnings


def test_unknown_status_has_no_plan_warning() -> None:
    assert UNKNOWN_STATUS_WARNING in build(status=SolverStatus.UNKNOWN).warnings


def test_optimal_empty_output_has_no_warning() -> None:
    assert build().warnings == ()


def test_reverse_candidate_order_does_not_change_output() -> None:
    tasks = (make_task("A"), make_task("B"))
    candidates = (make_candidate("C_A", ("A",)), make_candidate("C_B", ("B",)))

    assert build(tasks=tasks, candidates=candidates) == build(
        tasks=tasks,
        candidates=tuple(reversed(candidates)),
    )


def test_reverse_task_order_does_not_change_unscheduled_output() -> None:
    tasks = (make_task("A"), make_task("B"), make_task("C"))

    assert build(tasks=tasks).unscheduled_tasks == build(
        tasks=tuple(reversed(tasks))
    ).unscheduled_tasks


def test_reverse_fixed_order_does_not_change_output() -> None:
    first = make_fixed("F_A", section_id="SEC_A", start_time=at(0), end_time=at(2), task_ids=())
    second = make_fixed("F_B", section_id="SEC_B", start_time=at(4), end_time=at(6), task_ids=())

    assert build(fixed_blocks=(first, second)).blocks == build(
        fixed_blocks=(second, first)
    ).blocks


def test_reverse_available_resource_order_does_not_change_emitted_assignment() -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    selected = (selected_from(candidate, resource_ids=("TW_01",)),)
    resources = (wagon("TW_01"), wagon("TW_02"))

    left = build(tasks=(task,), candidates=(candidate,), selected=selected, resources=resources)
    right = build(
        tasks=(task,),
        candidates=(candidate,),
        selected=selected,
        resources=tuple(reversed(resources)),
    )

    assert left.blocks[0].resource_ids == right.blocks[0].resource_ids == ("TW_01",)


def test_task_input_is_not_mutated() -> None:
    task = make_task("A")
    before = task.model_dump()

    build(tasks=(task,))

    assert task.model_dump() == before


def test_candidate_input_is_not_mutated() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    before = candidate

    build(tasks=(task,), candidates=(candidate,))

    assert candidate == before


def test_fixed_input_is_not_mutated() -> None:
    fixed = make_fixed()
    before = fixed.model_dump()

    build(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert fixed.model_dump() == before


def test_solve_result_is_not_mutated() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    solve_result = make_result(selected=(selected_from(candidate),))
    before = solve_result

    build(
        tasks=(task,),
        candidates=(candidate,),
        solve_result=solve_result,
    )

    assert solve_result == before


@pytest.mark.parametrize("bad_time", (-1, -100))
def test_negative_solver_time_is_rejected(bad_time: int) -> None:
    with pytest.raises(ValueError, match="negative"):
        build(solver_time_ms=bad_time)


@pytest.mark.parametrize("bad_time", (True, 1.5, "1"))
def test_noninteger_solver_time_is_rejected(bad_time: object) -> None:
    with pytest.raises(TypeError, match="integer"):
        build(solver_time_ms=bad_time)  # type: ignore[arg-type]


@pytest.mark.parametrize("bad_version", ("", "   "))
def test_blank_solver_version_is_rejected(bad_version: str) -> None:
    with pytest.raises(ValueError, match="non-empty"):
        build(solver_version=bad_version)


def test_strategy_string_is_rejected() -> None:
    with pytest.raises(TypeError, match="PlanningStrategy"):
        build_planning_output(
            tasks=(),
            candidates=(),
            time_grid=SolverTimeGrid(origin=ORIGIN),
            horizon_end=HORIZON_END,
            strategy="BALANCED",  # type: ignore[arg-type]
            solve_result=make_result(),
            solver_time_ms=1,
        )


def test_naive_horizon_is_rejected() -> None:
    with pytest.raises(ValueError, match="timezone-aware"):
        build(horizon_end=datetime(2026, 9, 1, 2))


def test_duplicate_task_ids_are_rejected() -> None:
    with pytest.raises(OutputMappingError, match="task IDs must be unique"):
        build(tasks=(make_task("A"), make_task("A")))


def test_duplicate_candidate_ids_are_rejected() -> None:
    tasks = (make_task("A"), make_task("B"))
    candidates = (make_candidate("C", ("A",)), make_candidate("C", ("B",)))

    with pytest.raises(OutputMappingError, match="candidate IDs must be unique"):
        build(tasks=tasks, candidates=candidates)


def test_duplicate_resource_ids_are_rejected() -> None:
    with pytest.raises(OutputMappingError, match="resource IDs must be unique"):
        build(resources=(wagon(), wagon()))


def test_fixed_result_must_match_authoritative_input() -> None:
    fixed = make_fixed()

    with pytest.raises(OutputMappingError, match="does not match"):
        build(fixed_blocks=(fixed,), solve_result=make_result())


def test_selected_candidate_must_exist_in_authoritative_candidates() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))

    with pytest.raises(OutputMappingError, match="absent"):
        build(tasks=(task,), selected=(selected_from(candidate),))


def test_selected_slot_duration_must_match_reserved_slots() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    selected = selected_from(candidate)
    invalid = ResourceScheduledCandidate(
        candidate_id=selected.candidate_id,
        section_id=selected.section_id,
        task_ids=selected.task_ids,
        start_slot=selected.start_slot,
        end_slot=selected.end_slot + 1,
        reserved_slots=selected.reserved_slots,
        reserved_duration_min=selected.reserved_duration_min,
        block_types=selected.block_types,
        resource_ids=selected.resource_ids,
    )

    with pytest.raises(OutputMappingError, match="slot duration"):
        build(tasks=(task,), candidates=(candidate,), selected=(invalid,))


def test_selected_candidate_outside_window_is_rejected() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), start_slot=6)

    with pytest.raises(OutputMappingError, match="usable window"):
        build(
            tasks=(task,),
            candidates=(candidate,),
            selected=(selected_from(candidate, start_slot=0),),
        )


def test_selected_and_fixed_same_task_is_rejected() -> None:
    fixed = make_fixed(task_ids=("A",))
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))

    with pytest.raises(OutputMappingError, match="selected again"):
        build(
            tasks=(task,),
            candidates=(candidate,),
            selected=(selected_from(candidate),),
            fixed_blocks=(fixed,),
        )


def test_duplicate_selected_task_is_rejected() -> None:
    task = make_task("A")
    first = make_candidate("C_1", ("A",))
    second = make_candidate("C_2", ("A",))

    with pytest.raises(OutputMappingError, match="selected more than once"):
        build(
            tasks=(task,),
            candidates=(first, second),
            selected=(selected_from(first), selected_from(second, start_slot=6)),
        )


def test_non_success_result_cannot_contain_movable_selection() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))

    with pytest.raises(OutputMappingError, match="non-success"):
        build(
            tasks=(task,),
            candidates=(candidate,),
            selected=(selected_from(candidate),),
            status=SolverStatus.INFEASIBLE,
        )


def test_output_component_types_are_frozen() -> None:
    block = PlanningOutputBlock(
        block_id="B",
        source=OutputBlockSource.FIXED,
        section_id="S",
        start_time=at(0),
        end_time=at(1),
        task_ids=(),
        block_types=(),
        resource_ids=(),
        reserved_duration_min=None,
    )
    unscheduled = PlanningOutputUnscheduledTask(
        task_id="A",
        reason=UnscheduledReason.NO_CANDIDATE,
    )

    with pytest.raises(FrozenInstanceError):
        block.block_id = "C"  # type: ignore[misc]
    with pytest.raises(FrozenInstanceError):
        unscheduled.task_id = "B"  # type: ignore[misc]
