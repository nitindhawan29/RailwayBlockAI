from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from optimizer.cp_sat_solver import (
    ReplanFixedBlock,
    ReplanScheduleResult,
    ResourceScheduledCandidate,
    solve_strategy_schedule,
)
from optimizer.grouping import ShadowBlockCandidate
from optimizer.output import (
    CP_SAT_SOLVER_VERSION,
    INFEASIBLE_STATUS_WARNING,
    TRAIN_AVAILABILITY_PROXY_WARNING,
    TRAIN_IMPACT_WARNING,
    UTILIZATION_WARNING,
    OutputBlockSource,
    build_planning_output,
    build_planning_response,
)
from optimizer.schemas import (
    AvailableResource,
    FixedBlock,
    PlanningResponse,
    PlanningStrategy,
    PlanningTask,
    ScheduledBlock,
    SolverStatus,
)
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)
HORIZON_END = ORIGIN + timedelta(hours=2)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def at(slot: int) -> datetime:
    return ORIGIN + timedelta(minutes=5 * slot)


def block_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "blockId": "BLOCK_1",
        "sectionId": "SEC_X",
        "startTime": at(0),
        "endTime": at(6),
        "taskIds": ["A"],
        "blockTypes": ["TRAFFIC"],
        "resourceIds": [],
        "reservedDurationMin": 30,
    }
    payload.update(overrides)
    return payload


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 0,
    end_slot: int = 24,
    tower_wagon_required: bool = False,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department=f"D_{task_id}",
        work_type="maintenance",
        priority_score=50,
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
    block_id: str = "BLOCK_LOCKED",
    *,
    section_id: str = "SEC_X",
    start_time: datetime | None = None,
    end_time: datetime | None = None,
    task_ids: tuple[str, ...] = ("A",),
) -> FixedBlock:
    return FixedBlock(
        block_id=block_id,
        section_id=section_id,
        start_time=start_time if start_time is not None else at(12),
        end_time=end_time if end_time is not None else at(18),
        task_ids=list(task_ids),
        resource_ids=[],
        block_types=["TRAFFIC"],
    )


def result_fixed(block: FixedBlock) -> ReplanFixedBlock:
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
    task_ids = {task_id for item in selected for task_id in item.task_ids}
    return ReplanScheduleResult(
        solver_status=status,
        fixed_blocks=tuple(result_fixed(block) for block in fixed_blocks),
        selected_candidates=selected,
        scheduled_task_count=len(task_ids),
        selected_block_count=len(selected),
        fixed_block_count=len(fixed_blocks),
    )


def wagon(resource_id: str = "TW_01") -> AvailableResource:
    return AvailableResource(
        resource_id=resource_id,
        resource_type="TOWER_WAGON",
        availability_probability=1,
    )


def response(
    *,
    tasks: tuple[PlanningTask, ...] = (),
    candidates: tuple[ShadowBlockCandidate, ...] = (),
    selected: tuple[ResourceScheduledCandidate, ...] = (),
    fixed_blocks: tuple[FixedBlock, ...] = (),
    resources: tuple[AvailableResource, ...] = (),
    status: SolverStatus = SolverStatus.OPTIMAL,
    strategy: PlanningStrategy = PlanningStrategy.BALANCED,
    solver_time_ms: int = 21,
    solve_result: ReplanScheduleResult | None = None,
    grid: SolverTimeGrid | None = None,
) -> PlanningResponse:
    active_grid = grid if grid is not None else SolverTimeGrid(origin=ORIGIN)
    active_result = (
        solve_result
        if solve_result is not None
        else make_result(selected=selected, fixed_blocks=fixed_blocks, status=status)
    )
    return build_planning_response(
        tasks=tasks,
        candidates=candidates,
        time_grid=active_grid,
        horizon_end=HORIZON_END,
        strategy=strategy,
        solve_result=active_result,
        fixed_blocks=fixed_blocks,
        available_resources=resources,
        solver_time_ms=solver_time_ms,
    )


def one_movable_response(
    *,
    start_slot: int = 0,
    reserved_slots: int = 6,
    resource_ids: tuple[str, ...] = (),
    block_types: tuple[str, ...] = ("TRAFFIC",),
) -> PlanningResponse:
    task = make_task("A", tower_wagon_required=bool(resource_ids))
    candidate = make_candidate(
        "C_A",
        ("A",),
        reserved_slots=reserved_slots,
        block_types=block_types,
    )
    resources = tuple(wagon(resource_id) for resource_id in resource_ids)
    return response(
        tasks=(task,),
        candidates=(candidate,),
        selected=(
            selected_from(
                candidate,
                start_slot=start_slot,
                resource_ids=resource_ids,
            ),
        ),
        resources=resources,
    )


def test_utilization_none_is_accepted() -> None:
    block = ScheduledBlock.model_validate(block_payload(utilizationPct=None))

    assert block.utilization_pct is None


def test_affected_train_minutes_none_is_accepted() -> None:
    block = ScheduledBlock.model_validate(block_payload(affectedTrainMinutes=None))

    assert block.affected_train_minutes is None


def test_both_kpis_default_to_none_when_omitted() -> None:
    block = ScheduledBlock.model_validate(block_payload())

    assert block.utilization_pct is None
    assert block.affected_train_minutes is None


@pytest.mark.parametrize("value", (0, 50, 100))
def test_valid_numeric_utilization_is_accepted(value: float) -> None:
    assert ScheduledBlock.model_validate(
        block_payload(utilizationPct=value)
    ).utilization_pct == value


def test_negative_utilization_is_rejected() -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(block_payload(utilizationPct=-1))


def test_utilization_over_one_hundred_is_rejected() -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(block_payload(utilizationPct=101))


def test_explicit_zero_affected_train_minutes_is_accepted() -> None:
    block = ScheduledBlock.model_validate(block_payload(affectedTrainMinutes=0))

    assert block.affected_train_minutes == 0


@pytest.mark.parametrize("value", (1, 30, 1440))
def test_positive_affected_train_minutes_is_accepted(value: int) -> None:
    assert ScheduledBlock.model_validate(
        block_payload(affectedTrainMinutes=value)
    ).affected_train_minutes == value


def test_negative_affected_train_minutes_is_rejected() -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(block_payload(affectedTrainMinutes=-1))


def test_nullable_kpis_keep_camel_case_serialization() -> None:
    dumped = ScheduledBlock.model_validate(block_payload()).model_dump(by_alias=True)

    assert dumped["utilizationPct"] is None
    assert dumped["affectedTrainMinutes"] is None


def test_nullable_kpis_do_not_change_global_alias_behavior() -> None:
    dumped = ScheduledBlock.model_validate(block_payload()).model_dump(by_alias=True)

    assert "blockId" in dumped
    assert "reservedDurationMin" in dumped
    assert "block_id" not in dumped


def test_reserved_duration_remains_required() -> None:
    payload = block_payload()
    del payload["reservedDurationMin"]

    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(payload)


def test_reserved_duration_remains_positive() -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(block_payload(reservedDurationMin=0))


def test_task_ids_remain_nonempty() -> None:
    with pytest.raises(ValidationError):
        ScheduledBlock.model_validate(block_payload(taskIds=[]))


def test_public_builder_returns_planning_response() -> None:
    assert isinstance(response(), PlanningResponse)


@pytest.mark.parametrize("status", tuple(SolverStatus))
def test_public_response_preserves_every_solver_status(status: SolverStatus) -> None:
    assert response(status=status).solver_status is status


def test_public_response_preserves_solver_time() -> None:
    assert response(solver_time_ms=987).solver_time_ms == 987


def test_public_response_uses_frozen_solver_version() -> None:
    assert response().solver_version == "cp-sat-v1"
    assert CP_SAT_SOLVER_VERSION == "cp-sat-v1"


def test_public_response_warnings_are_deterministic() -> None:
    assert response().warnings == response().warnings


def test_empty_optimal_response_has_empty_collections() -> None:
    result = response()

    assert result.blocks == []
    assert result.unscheduled_tasks == []
    assert result.warnings == []


def test_movable_block_id_is_mapped() -> None:
    assert one_movable_response().blocks[0].block_id == "BLOCK__C_A"


def test_movable_section_is_mapped() -> None:
    assert one_movable_response().blocks[0].section_id == "SEC_X"


def test_movable_start_uses_actual_selected_slot() -> None:
    assert one_movable_response(start_slot=3).blocks[0].start_time == at(3)


def test_movable_end_uses_actual_selected_slot() -> None:
    assert one_movable_response(start_slot=3, reserved_slots=7).blocks[0].end_time == at(10)


def test_movable_reserved_duration_is_preserved() -> None:
    assert one_movable_response(reserved_slots=7).blocks[0].reserved_duration_min == 35


def test_movable_task_ids_are_preserved() -> None:
    tasks = (make_task("A"), make_task("B"))
    candidate = make_candidate("C_AB", ("A", "B"))
    result = response(
        tasks=tasks,
        candidates=(candidate,),
        selected=(selected_from(candidate),),
    )

    assert result.blocks[0].task_ids == ["A", "B"]


def test_movable_block_types_are_preserved() -> None:
    expected = ["TRAFFIC", "POWER", "DISCONNECTION"]

    assert one_movable_response(block_types=tuple(expected)).blocks[0].block_types == expected


def test_movable_resource_ids_are_preserved() -> None:
    assert one_movable_response(resource_ids=("TW_01",)).blocks[0].resource_ids == ["TW_01"]


def test_public_utilization_is_none() -> None:
    assert one_movable_response().blocks[0].utilization_pct is None


def test_public_affected_train_minutes_is_none() -> None:
    assert one_movable_response().blocks[0].affected_train_minutes is None


def test_public_kpi_none_values_survive_alias_serialization() -> None:
    dumped = one_movable_response().model_dump(by_alias=True)

    assert dumped["blocks"][0]["utilizationPct"] is None
    assert dumped["blocks"][0]["affectedTrainMinutes"] is None


def test_closure_slots_are_not_emitted_as_affected_train_minutes() -> None:
    block = one_movable_response(reserved_slots=9).blocks[0]

    assert block.reserved_duration_min == 45
    assert block.affected_train_minutes is None


def test_no_fake_utilization_percentage_is_emitted() -> None:
    block = one_movable_response().blocks[0]

    assert block.utilization_pct is None
    assert block.utilization_pct not in (0, 100)


def test_initial_plan_returns_every_selected_movable_block() -> None:
    tasks = (
        make_task("A", section_id="SEC_A"),
        make_task("B", section_id="SEC_B"),
    )
    first = make_candidate("C_A", ("A",), section_id="SEC_A")
    second = make_candidate("C_B", ("B",), section_id="SEC_B")
    result = response(
        tasks=tasks,
        candidates=(first, second),
        selected=(selected_from(first), selected_from(second)),
    )

    assert [block.block_id for block in result.blocks] == ["BLOCK__C_A", "BLOCK__C_B"]


def test_replan_excludes_fixed_block_from_public_blocks() -> None:
    fixed = make_fixed()
    result = response(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert all(block.block_id != "BLOCK_LOCKED" for block in result.blocks)


def test_replan_includes_new_movable_block() -> None:
    fixed = make_fixed(task_ids=("A",))
    tasks = (make_task("A"), make_task("B", section_id="SEC_Y"))
    candidate = make_candidate("C_B", ("B",), section_id="SEC_Y")
    result = response(
        tasks=tasks,
        candidates=(candidate,),
        selected=(selected_from(candidate),),
        fixed_blocks=(fixed,),
    )

    assert [block.block_id for block in result.blocks] == ["BLOCK__C_B"]


def test_replan_fixed_task_is_not_unscheduled() -> None:
    fixed = make_fixed(task_ids=("A",))
    result = response(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert all(item.task_id != "A" for item in result.unscheduled_tasks)


def test_internal_output_still_contains_fixed_block() -> None:
    fixed = make_fixed(task_ids=("A",))
    output = build_planning_output(
        tasks=(make_task("A"),),
        candidates=(),
        time_grid=SolverTimeGrid(origin=ORIGIN),
        horizon_end=HORIZON_END,
        strategy=PlanningStrategy.BALANCED,
        solve_result=make_result(fixed_blocks=(fixed,)),
        fixed_blocks=(fixed,),
        solver_time_ms=1,
    )

    assert output.blocks[0].source is OutputBlockSource.FIXED
    assert output.blocks[0].block_id == "BLOCK_LOCKED"


def test_internal_output_preserves_fixed_timestamp_exactly() -> None:
    start = ORIGIN + timedelta(hours=1, minutes=2)
    end = ORIGIN + timedelta(hours=1, minutes=58)
    fixed = make_fixed(start_time=start, end_time=end)
    output = build_planning_output(
        tasks=(make_task("A"),),
        candidates=(),
        time_grid=SolverTimeGrid(origin=ORIGIN),
        horizon_end=HORIZON_END,
        strategy=PlanningStrategy.BALANCED,
        solve_result=make_result(fixed_blocks=(fixed,)),
        fixed_blocks=(fixed,),
        solver_time_ms=1,
    )

    assert output.blocks[0].start_time is start
    assert output.blocks[0].end_time is end


def test_public_response_has_no_fixed_blocks_field() -> None:
    assert "fixed_blocks" not in PlanningResponse.model_fields


def test_fixed_only_replan_has_no_public_blocks() -> None:
    fixed = make_fixed()

    assert response(tasks=(make_task("A"),), fixed_blocks=(fixed,)).blocks == []


def test_backend_can_combine_authoritative_fixed_and_public_movable_ids() -> None:
    fixed = make_fixed(task_ids=("A",))
    tasks = (make_task("A"), make_task("B", section_id="SEC_Y"))
    candidate = make_candidate("C_B", ("B",), section_id="SEC_Y")
    public = response(
        tasks=tasks,
        candidates=(candidate,),
        selected=(selected_from(candidate),),
        fixed_blocks=(fixed,),
    )

    combined_ids = [fixed.block_id, *(block.block_id for block in public.blocks)]
    assert combined_ids == ["BLOCK_LOCKED", "BLOCK__C_B"]


def test_no_candidate_reason_maps_to_public_contract() -> None:
    result = response(tasks=(make_task("A"),))

    assert result.unscheduled_tasks[0].reason == "NO_CANDIDATE"


def test_no_usable_window_reason_maps_to_public_contract() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",), window_feasible=False)
    result = response(tasks=(task,), candidates=(candidate,))

    assert result.unscheduled_tasks[0].reason == "NO_USABLE_WINDOW"


def test_tower_wagon_shortage_reason_maps_to_public_contract() -> None:
    task = make_task("A", tower_wagon_required=True)
    candidate = make_candidate("C_A", ("A",))
    result = response(tasks=(task,), candidates=(candidate,))

    assert result.unscheduled_tasks[0].reason == "INSUFFICIENT_TOWER_WAGON_CAPACITY"


def test_joint_constraints_reason_maps_to_public_contract() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    result = response(tasks=(task,), candidates=(candidate,))

    assert result.unscheduled_tasks[0].reason == "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS"


def test_public_unscheduled_tasks_are_deterministically_sorted() -> None:
    result = response(tasks=(make_task("C"), make_task("A"), make_task("B")))

    assert [item.task_id for item in result.unscheduled_tasks] == ["A", "B", "C"]


def test_infeasible_response_has_no_movable_blocks() -> None:
    result = response(tasks=(make_task("A"),), status=SolverStatus.INFEASIBLE)

    assert result.solver_status is SolverStatus.INFEASIBLE
    assert result.blocks == []


def test_infeasible_response_has_mandatory_constraint_warning() -> None:
    result = response(status=SolverStatus.INFEASIBLE)

    assert INFEASIBLE_STATUS_WARNING in result.warnings


def test_kpi_warnings_are_present_for_movable_output() -> None:
    warnings = one_movable_response().warnings

    assert TRAIN_IMPACT_WARNING in warnings
    assert UTILIZATION_WARNING in warnings


def test_public_warnings_do_not_duplicate_kpi_messages() -> None:
    warnings = one_movable_response().warnings

    assert warnings.count(TRAIN_IMPACT_WARNING) == 1
    assert warnings.count(UTILIZATION_WARNING) == 1


def test_train_availability_warning_preserves_proxy_meaning() -> None:
    result = response(strategy=PlanningStrategy.MAX_TRAIN_AVAILABILITY)

    assert TRAIN_AVAILABILITY_PROXY_WARNING in result.warnings
    assert "not affectedTrainMinutes" in TRAIN_AVAILABILITY_PROXY_WARNING


def test_repeated_identical_mapping_produces_identical_response() -> None:
    left = one_movable_response(start_slot=2)
    right = one_movable_response(start_slot=2)

    assert left == right


def test_caller_solver_time_is_the_only_requested_variable_metadata() -> None:
    first = response(solver_time_ms=1)
    second = response(solver_time_ms=2)
    first_data = first.model_dump(by_alias=False)
    second_data = second.model_dump(by_alias=False)

    assert first_data.pop("solver_time_ms") == 1
    assert second_data.pop("solver_time_ms") == 2
    assert first_data == second_data


def test_reversed_candidate_input_keeps_canonical_block_order() -> None:
    tasks = (
        make_task("A", section_id="SEC_B"),
        make_task("B", section_id="SEC_A"),
    )
    first = make_candidate("C_A", ("A",), section_id="SEC_B")
    second = make_candidate("C_B", ("B",), section_id="SEC_A")
    selected = (selected_from(first), selected_from(second))
    left = response(tasks=tasks, candidates=(first, second), selected=selected)
    right = response(tasks=tasks, candidates=(second, first), selected=selected)

    assert left.blocks == right.blocks
    assert [block.section_id for block in left.blocks] == ["SEC_A", "SEC_B"]


def test_reversed_task_input_keeps_unscheduled_order() -> None:
    tasks = (make_task("A"), make_task("B"), make_task("C"))

    assert response(tasks=tasks).unscheduled_tasks == response(
        tasks=tuple(reversed(tasks))
    ).unscheduled_tasks


def test_reversed_fixed_input_does_not_change_public_blocks() -> None:
    first = make_fixed("F_A", section_id="SEC_A", start_time=at(10), end_time=at(12), task_ids=())
    second = make_fixed("F_B", section_id="SEC_B", start_time=at(14), end_time=at(16), task_ids=())

    assert response(fixed_blocks=(first, second)).blocks == response(
        fixed_blocks=(second, first)
    ).blocks == []


@pytest.mark.parametrize("strategy", tuple(PlanningStrategy))
def test_actual_strategy_solver_result_can_feed_public_builder(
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
    result = response(
        tasks=(task,),
        candidates=(candidate,),
        strategy=strategy,
        solve_result=solve_result,
        grid=grid,
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.blocks[0].task_ids == ["A"]


def test_response_building_does_not_mutate_solve_result() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    solve_result = make_result(selected=(selected_from(candidate),))
    before = solve_result

    response(tasks=(task,), candidates=(candidate,), solve_result=solve_result)

    assert solve_result == before


def test_response_building_does_not_mutate_task() -> None:
    task = make_task("A")
    before = task.model_dump()

    response(tasks=(task,))

    assert task.model_dump() == before


def test_response_building_does_not_mutate_candidate() -> None:
    task = make_task("A")
    candidate = make_candidate("C_A", ("A",))
    before = candidate

    response(tasks=(task,), candidates=(candidate,))

    assert candidate == before


def test_response_building_does_not_mutate_fixed_block() -> None:
    fixed = make_fixed()
    before = fixed.model_dump()

    response(tasks=(make_task("A"),), fixed_blocks=(fixed,))

    assert fixed.model_dump() == before


def test_response_builder_reuses_nonnegative_time_validation() -> None:
    with pytest.raises(ValueError, match="negative"):
        response(solver_time_ms=-1)
