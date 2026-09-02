from dataclasses import FrozenInstanceError
from datetime import datetime, timedelta, timezone

import pytest

import optimizer.cp_sat_solver as solver_module
from optimizer.cp_sat_solver import (
    ReplanFixedBlock,
    ReplanScheduleResult,
    ResourceScheduledCandidate,
    solve_replanning_schedule,
    solve_resource_protected_schedule,
)
from optimizer.grouping import ShadowBlockCandidate
from optimizer.schemas import (
    AvailableResource,
    FixedBlock,
    FreightForecast,
    PlanningTask,
    SolverStatus,
    TrainMovement,
)
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def instant(slot: int) -> datetime:
    return ORIGIN + timedelta(minutes=5 * slot)


def horizon(slot: int = 24) -> datetime:
    return instant(slot)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 0,
    end_slot: int = 24,
    tower_wagon_required: bool = False,
    department: str = "ENGG",
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department=department,
        work_type="maintenance",
        priority_score=50,
        failure_risk=0.2,
        requested_duration_min=30,
        predicted_duration_min=30,
        overrun_probability=0,
        earliest_start=instant(start_slot),
        latest_finish=instant(end_slot),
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
) -> ShadowBlockCandidate:
    return ShadowBlockCandidate(
        candidate_id=candidate_id,
        section_id=section_id,
        task_ids=task_ids,
        departments=tuple(f"D{index}" for index, _ in enumerate(task_ids)),
        earliest_start=instant(start_slot),
        latest_finish=instant(end_slot),
        window_start_slot=start_slot,
        window_end_slot=end_slot,
        reserved_slots=reserved_slots,
        reserved_duration_min=5 * reserved_slots,
        block_types=("TRAFFIC",),
        window_feasible=True,
    )


def make_fixed(
    block_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 6,
    end_slot: int = 12,
    start_time: datetime | None = None,
    end_time: datetime | None = None,
    task_ids: tuple[str, ...] = (),
    resource_ids: tuple[str, ...] = (),
    block_types: tuple[str, ...] = ("TRAFFIC",),
) -> FixedBlock:
    return FixedBlock(
        block_id=block_id,
        section_id=section_id,
        start_time=start_time if start_time is not None else instant(start_slot),
        end_time=end_time if end_time is not None else instant(end_slot),
        task_ids=list(task_ids),
        resource_ids=list(resource_ids),
        block_types=list(block_types),
    )


def wagon(resource_id: str, resource_type: str = "TOWER_WAGON") -> AvailableResource:
    return AvailableResource(
        resource_id=resource_id,
        resource_type=resource_type,
        availability_probability=1,
    )


def passenger(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 6,
    end_slot: int = 12,
) -> TrainMovement:
    return TrainMovement(
        train_id=train_id,
        section_id=section_id,
        entry_time=instant(start_slot),
        exit_time=instant(end_slot),
    )


def freight(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 6,
    end_slot: int = 12,
) -> FreightForecast:
    return FreightForecast(
        train_id=train_id,
        section_id=section_id,
        entry_time=instant(start_slot),
        exit_time=instant(end_slot),
    )


def solve(
    candidates: list[ShadowBlockCandidate] | tuple[ShadowBlockCandidate, ...],
    tasks: list[PlanningTask] | tuple[PlanningTask, ...],
    grid: SolverTimeGrid,
    *,
    fixed_blocks: list[FixedBlock] | tuple[FixedBlock, ...] = (),
    resources: list[AvailableResource] | tuple[AvailableResource, ...] = (),
    passengers: list[TrainMovement] | tuple[TrainMovement, ...] = (),
    freight_records: list[FreightForecast] | tuple[FreightForecast, ...] = (),
    horizon_slot: int = 24,
    horizon_end: datetime | None = None,
) -> ReplanScheduleResult:
    return solve_replanning_schedule(
        candidates,
        tasks,
        grid,
        horizon_end if horizon_end is not None else horizon(horizon_slot),
        fixed_blocks=fixed_blocks,
        available_resources=resources,
        train_movements=passengers,
        freight_forecasts=freight_records,
    )


def intervals_overlap(
    left: ResourceScheduledCandidate,
    right: ResourceScheduledCandidate,
) -> bool:
    return left.start_slot < right.end_slot and right.start_slot < left.end_slot


def test_one_fixed_block_without_movable_work_is_preserved(
    grid: SolverTimeGrid,
) -> None:
    result = solve([], [], grid, fixed_blocks=[make_fixed("BLOCK_1")])

    assert result.solver_status is SolverStatus.OPTIMAL
    assert tuple(block.block_id for block in result.fixed_blocks) == ("BLOCK_1",)


def test_fixed_block_returns_exact_original_timestamps(grid: SolverTimeGrid) -> None:
    start = ORIGIN + timedelta(hours=1, minutes=2)
    end = ORIGIN + timedelta(hours=1, minutes=58)

    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_time=start, end_time=end)],
        horizon_slot=36,
    )

    assert result.fixed_blocks[0].start_time is start
    assert result.fixed_blocks[0].end_time is end


def test_fixed_block_count_is_correct(grid: SolverTimeGrid) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_1"),
            make_fixed("BLOCK_2", section_id="SEC_Y"),
        ],
    )

    assert result.fixed_block_count == 2


def test_fixed_block_does_not_receive_movable_start_or_end_variables(
    grid: SolverTimeGrid,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created_names: list[str] = []
    created_bool_names: list[str] = []
    original = solver_module.cp_model.CpModel.new_int_var
    original_bool = solver_module.cp_model.CpModel.new_bool_var

    def recording_new_int_var(
        model: solver_module.cp_model.CpModel,
        lower_bound: int,
        upper_bound: int,
        name: str,
    ) -> solver_module.cp_model.IntVar:
        created_names.append(name)
        return original(model, lower_bound, upper_bound, name)

    def recording_new_bool_var(
        model: solver_module.cp_model.CpModel,
        name: str,
    ) -> solver_module.cp_model.IntVar:
        created_bool_names.append(name)
        return original_bool(model, name)

    monkeypatch.setattr(
        solver_module.cp_model.CpModel,
        "new_int_var",
        recording_new_int_var,
    )
    monkeypatch.setattr(
        solver_module.cp_model.CpModel,
        "new_bool_var",
        recording_new_bool_var,
    )

    solve([], [], grid, fixed_blocks=[make_fixed("BLOCK_1")])

    assert not any(name.startswith(("start_", "end_")) for name in created_names)
    assert not any(name.startswith("selected_") for name in created_bool_names)


def test_fixed_block_with_empty_task_ids_is_accepted(grid: SolverTimeGrid) -> None:
    result = solve([], [], grid, fixed_blocks=[make_fixed("BLOCK_1", task_ids=())])

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.fixed_blocks[0].task_ids == ()


def test_fixed_block_with_empty_resource_ids_is_accepted(grid: SolverTimeGrid) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=())],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.fixed_blocks[0].resource_ids == ()


def test_movable_same_section_never_overlaps_fixed_block(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", end_slot=18)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1")],
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 6 or selected.start_slot >= 12


def test_movable_same_section_moves_before_fixed_when_feasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=12)],
        [make_task("A", end_slot=12)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1")],
    )

    assert (result.selected_candidates[0].start_slot, result.selected_candidates[0].end_slot) == (0, 6)


def test_movable_same_section_moves_after_fixed_when_feasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=6, end_slot=18)],
        [make_task("A", start_slot=6, end_slot=18)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1")],
    )

    assert (result.selected_candidates[0].start_slot, result.selected_candidates[0].end_slot) == (12, 18)


def test_movable_different_section_is_unaffected(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", start_slot=6, end_slot=12)],
        [make_task("A", section_id="SEC_Y", start_slot=6, end_slot=12)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", section_id="SEC_X")],
    )

    assert result.scheduled_task_count == 1
    assert result.selected_candidates[0].start_slot == 6


def test_touching_fixed_and_movable_intervals_are_allowed(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=6)],
        [make_task("A", end_slot=6)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=6, end_slot=12)],
    )

    assert result.scheduled_task_count == 1
    assert result.selected_candidates[0].end_slot == 6


def test_all_movable_work_blocked_by_fixed_is_optimal_empty(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=12)],
        [make_task("A", end_slot=12)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=0, end_slot=12)],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_candidate_containing_fixed_task_is_excluded(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A")],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=("A",))],
    )

    assert result.selected_candidates == ()


def test_grouped_candidate_containing_one_fixed_task_is_excluded(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"), section_id="SEC_Y")],
        [make_task("A", section_id="SEC_Y"), make_task("B", section_id="SEC_Y")],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=("A",))],
    )

    assert result.selected_candidates == ()


def test_candidate_with_only_non_fixed_tasks_remains_eligible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_B", ("B",), section_id="SEC_Y")],
        [make_task("B", section_id="SEC_Y")],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=("A",))],
    )

    assert result.scheduled_task_count == 1


def test_locked_group_excludes_every_candidate_containing_its_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_Y"),
        make_candidate("C_B", ("B",), section_id="SEC_Y"),
        make_candidate("C_C", ("C",), section_id="SEC_Y"),
        make_candidate("C_AB", ("A", "B"), section_id="SEC_Y"),
        make_candidate("C_BC", ("B", "C"), section_id="SEC_Y"),
        make_candidate("C_ABC", ("A", "B", "C"), section_id="SEC_Y"),
        make_candidate("C_D", ("D",), section_id="SEC_Y"),
    ]
    tasks = [make_task(task_id, section_id="SEC_Y") for task_id in "ABCD"]

    result = solve(
        candidates,
        tasks,
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=("A", "B", "C"))],
    )

    assert tuple(item.candidate_id for item in result.selected_candidates) == ("C_D",)


def test_fixed_task_protection_applies_outside_horizon(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A")],
        grid,
        fixed_blocks=[make_fixed("OLD", start_slot=-12, end_slot=-6, task_ids=("A",))],
    )

    assert result.selected_candidates == ()


def test_overlapping_fixed_blocks_on_same_section_are_infeasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_1", start_slot=0, end_slot=12),
            make_fixed("BLOCK_2", start_slot=6, end_slot=18),
        ],
    )

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_touching_fixed_blocks_on_same_section_are_valid(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_1", start_slot=0, end_slot=12),
            make_fixed("BLOCK_2", start_slot=12, end_slot=24),
        ],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_overlapping_fixed_blocks_on_different_sections_are_valid(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_X", section_id="SEC_X"),
            make_fixed("BLOCK_Y", section_id="SEC_Y"),
        ],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_fixed_block_overlapping_same_section_passenger_is_infeasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1")],
        passengers=[passenger("P1", start_slot=8, end_slot=10)],
    )

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_fixed_block_overlapping_same_section_freight_is_infeasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1")],
        freight_records=[freight("F1", start_slot=8, end_slot=10)],
    )

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_fixed_block_and_traffic_touching_boundary_are_valid(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=6, end_slot=12)],
        passengers=[passenger("P1", start_slot=0, end_slot=6)],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_fixed_block_and_traffic_on_different_sections_are_valid(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", section_id="SEC_X")],
        passengers=[passenger("P1", section_id="SEC_Y")],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_overlapping_passenger_and_freight_remain_allowed(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_Z", section_id="SEC_Z", start_slot=0, end_slot=3)],
        passengers=[passenger("P1", start_slot=4, end_slot=12)],
        freight_records=[freight("F1", start_slot=6, end_slot=14)],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_movable_maintenance_still_avoids_traffic(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", end_slot=18)],
        grid,
        passengers=[passenger("P1", start_slot=6, end_slot=12)],
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 6 or selected.start_slot >= 12


def test_movable_wagon_cannot_overlap_fixed_same_resource(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", end_slot=18)],
        [make_task("A", section_id="SEC_Y", end_slot=18, tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("TW_01",))],
        resources=[wagon("TW_01")],
    )
    selected = result.selected_candidates[0]

    assert selected.resource_ids == ("TW_01",)
    assert selected.end_slot <= 6 or selected.start_slot >= 12


def test_movable_wagon_moves_around_fixed_resource_when_feasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", start_slot=6, end_slot=18)],
        [make_task("A", section_id="SEC_Y", start_slot=6, end_slot=18, tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("TW_01",))],
        resources=[wagon("TW_01")],
    )

    assert (result.selected_candidates[0].start_slot, result.selected_candidates[0].end_slot) == (12, 18)


def test_fixed_resource_id_need_not_be_available(grid: SolverTimeGrid) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("HISTORICAL_9",))],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.fixed_blocks[0].resource_ids == ("HISTORICAL_9",)


def test_overlapping_fixed_blocks_sharing_resource_are_infeasible(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_X", section_id="SEC_X", resource_ids=("TW_01",)),
            make_fixed("BLOCK_Y", section_id="SEC_Y", resource_ids=("TW_01",)),
        ],
    )

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_touching_fixed_blocks_sharing_resource_are_valid(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_X", section_id="SEC_X", start_slot=0, end_slot=12, resource_ids=("TW_01",)),
            make_fixed("BLOCK_Y", section_id="SEC_Y", start_slot=12, end_slot=24, resource_ids=("TW_01",)),
        ],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_distinct_fixed_resources_may_overlap_on_different_sections(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_X", section_id="SEC_X", resource_ids=("TW_01",)),
            make_fixed("BLOCK_Y", section_id="SEC_Y", resource_ids=("TW_02",)),
        ],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_removed_resource_does_not_invalidate_fixed_use(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y")],
        [make_task("A", section_id="SEC_Y", tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("TW_02",))],
        resources=[wagon("TW_01")],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates[0].resource_ids == ("TW_01",)


def test_removed_resource_is_unavailable_to_movable_candidates(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y")],
        [make_task("A", section_id="SEC_Y", tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("TW_02",))],
        resources=(),
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_fixed_block_crossing_horizon_start_clips_occupancy(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=12)],
        [make_task("A", end_slot=12)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=-6, end_slot=6)],
    )

    assert result.selected_candidates[0].start_slot == 6


def test_fixed_block_crossing_horizon_end_clips_occupancy(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=18, end_slot=24, reserved_slots=2)],
        [make_task("A", start_slot=18, end_slot=24)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=20, end_slot=30)],
    )

    assert result.selected_candidates[0].end_slot <= 20


def test_fixed_block_completely_before_horizon_creates_no_section_occupancy(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=6)],
        [make_task("A", end_slot=6)],
        grid,
        fixed_blocks=[make_fixed("OLD", start_slot=-12, end_slot=-6)],
    )

    assert result.scheduled_task_count == 1


def test_fixed_block_completely_after_horizon_creates_no_section_occupancy(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=18, end_slot=24)],
        [make_task("A", start_slot=18, end_slot=24)],
        grid,
        fixed_blocks=[make_fixed("FUTURE", start_slot=24, end_slot=30)],
    )

    assert result.scheduled_task_count == 1


def test_original_times_survive_outward_rounding_and_clipping(
    grid: SolverTimeGrid,
) -> None:
    start = ORIGIN - timedelta(minutes=2)
    end = ORIGIN + timedelta(minutes=28, seconds=30)

    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_time=start, end_time=end)],
    )

    assert result.fixed_blocks[0].start_time == start
    assert result.fixed_blocks[0].end_time == end


def test_non_grid_fixed_time_is_protected_outward(grid: SolverTimeGrid) -> None:
    fixed_start = ORIGIN + timedelta(minutes=32)
    fixed_end = ORIGIN + timedelta(minutes=58)
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=6, end_slot=7, reserved_slots=1)],
        [make_task("A", start_slot=6, end_slot=7)],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_1", start_time=fixed_start, end_time=fixed_end)
        ],
    )

    assert result.selected_candidates == ()


def test_partial_final_horizon_slot_is_not_schedulable(
    grid: SolverTimeGrid,
) -> None:
    exact_horizon_end = ORIGIN + timedelta(hours=23, minutes=59, seconds=59)
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=286, end_slot=288, reserved_slots=1)],
        [make_task("A", start_slot=286, end_slot=288)],
        grid,
        fixed_blocks=[make_fixed("FUTURE", start_slot=287, end_slot=288)],
        horizon_end=exact_horizon_end,
    )

    assert result.selected_candidates[0].end_slot == 287


def test_duplicate_fixed_block_id_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(ValueError, match="fixed block IDs must be unique"):
        solve(
            [],
            [],
            grid,
            fixed_blocks=[
                make_fixed("BLOCK_1"),
                make_fixed("BLOCK_1", section_id="SEC_Y"),
            ],
        )


def test_same_task_id_across_fixed_blocks_is_rejected(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(ValueError, match="appears in more than one fixed block"):
        solve(
            [],
            [],
            grid,
            fixed_blocks=[
                make_fixed("BLOCK_1", task_ids=("A",)),
                make_fixed("BLOCK_2", section_id="SEC_Y", task_ids=("A",)),
            ],
        )


def test_non_fixed_block_item_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"fixed_blocks\[0\]"):
        solve_replanning_schedule(
            [],
            [],
            grid,
            horizon(),
            fixed_blocks=[object()],  # type: ignore[list-item]
        )


def test_invalid_fixed_blocks_collection_is_rejected(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(TypeError, match="fixed_blocks must be a sequence"):
        solve_replanning_schedule(
            [],
            [],
            grid,
            horizon(),
            fixed_blocks=object(),  # type: ignore[arg-type]
        )


def test_none_fixed_blocks_collection_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match="fixed_blocks must be a sequence"):
        solve_replanning_schedule(
            [],
            [],
            grid,
            horizon(),
            fixed_blocks=None,  # type: ignore[arg-type]
        )


def test_fixed_resource_absent_from_available_resources_is_accepted_again(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("UNKNOWN",))],
        resources=[wagon("TW_01")],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_existing_invalid_task_collection_validation_remains_active(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(TypeError, match="tasks must be a sequence"):
        solve_replanning_schedule([], object(), grid, horizon())  # type: ignore[arg-type]


def test_existing_invalid_resource_collection_validation_remains_active(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(TypeError, match="available_resources must be a sequence"):
        solve_replanning_schedule(
            [],
            [],
            grid,
            horizon(),
            available_resources=object(),  # type: ignore[arg-type]
        )


def test_existing_invalid_traffic_collection_validation_remains_active(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(TypeError, match="train_movements must be a sequence"):
        solve_replanning_schedule(
            [],
            [],
            grid,
            horizon(),
            train_movements=object(),  # type: ignore[arg-type]
        )


def test_existing_invalid_time_grid_validation_remains_active() -> None:
    with pytest.raises(TypeError, match="time_grid must be a SolverTimeGrid"):
        solve_replanning_schedule([], [], object(), horizon())  # type: ignore[arg-type]


def test_existing_unknown_candidate_task_validation_remains_active(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(ValueError, match="unknown task ID 'A'"):
        solve([make_candidate("C_A", ("A",))], [], grid)


def test_empty_fixed_blocks_matches_resource_solver_task_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X"),
        make_candidate("C_B", ("B",), section_id="SEC_Y"),
    ]
    tasks = [
        make_task("A", section_id="SEC_X"),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]
    resources = [wagon("TW_01")]

    replan = solve(candidates, tasks, grid, resources=resources)
    resource = solve_resource_protected_schedule(
        candidates,
        tasks,
        grid,
        horizon(),
        available_resources=resources,
    )

    assert replan.scheduled_task_count == resource.scheduled_task_count


def test_empty_fixed_blocks_matches_resource_solver_block_optimum(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",)),
        make_candidate("C_B", ("B",)),
        make_candidate("C_AB", ("A", "B")),
    ]
    tasks = [make_task("A"), make_task("B")]

    replan = solve(candidates, tasks, grid)
    resource = solve_resource_protected_schedule(candidates, tasks, grid, horizon())

    assert replan.selected_block_count == resource.selected_block_count == 1


def test_empty_candidates_with_consistent_fixed_blocks_is_optimal(
    grid: SolverTimeGrid,
) -> None:
    result = solve([], [], grid, fixed_blocks=[make_fixed("BLOCK_1")])

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_empty_everything_is_optimal(grid: SolverTimeGrid) -> None:
    result = solve([], [], grid)

    assert result == ReplanScheduleResult(SolverStatus.OPTIMAL, (), (), 0, 0, 0)


def test_result_type_is_replan_schedule_result(grid: SolverTimeGrid) -> None:
    assert isinstance(solve([], [], grid), ReplanScheduleResult)


def test_returned_fixed_block_is_immutable(grid: SolverTimeGrid) -> None:
    block = solve([], [], grid, fixed_blocks=[make_fixed("BLOCK_1")]).fixed_blocks[0]

    with pytest.raises(FrozenInstanceError):
        block.section_id = "SEC_Y"  # type: ignore[misc]


def test_selected_movable_candidate_is_immutable(grid: SolverTimeGrid) -> None:
    selected = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A")],
        grid,
    ).selected_candidates[0]

    with pytest.raises(FrozenInstanceError):
        selected.start_slot = 7  # type: ignore[misc]


def test_scheduled_task_count_counts_only_movable_tasks(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_B", ("B",), section_id="SEC_Y")],
        [make_task("B", section_id="SEC_Y")],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=("A",))],
    )

    assert result.scheduled_task_count == 1


def test_selected_block_count_counts_only_movable_blocks(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y")],
        [make_task("A", section_id="SEC_Y")],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1")],
    )

    assert result.selected_block_count == 1


def test_fixed_block_count_counts_all_preserved_blocks(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("OLD", start_slot=-12, end_slot=-6),
            make_fixed("NOW", section_id="SEC_Y"),
            make_fixed("FUTURE", section_id="SEC_Z", start_slot=24, end_slot=30),
        ],
    )

    assert result.fixed_block_count == 3


def test_reversing_fixed_input_preserves_status_and_optimum_counts(
    grid: SolverTimeGrid,
) -> None:
    candidates = [make_candidate("C_A", ("A",), section_id="SEC_Z")]
    tasks = [make_task("A", section_id="SEC_Z")]
    fixed_blocks = [
        make_fixed("BLOCK_X", section_id="SEC_X", start_slot=0, end_slot=6),
        make_fixed("BLOCK_Y", section_id="SEC_Y", start_slot=6, end_slot=12),
    ]

    forward = solve(candidates, tasks, grid, fixed_blocks=fixed_blocks)
    reverse = solve(candidates, tasks, grid, fixed_blocks=list(reversed(fixed_blocks)))

    assert forward.solver_status is reverse.solver_status
    assert forward.scheduled_task_count == reverse.scheduled_task_count
    assert forward.selected_block_count == reverse.selected_block_count


def test_returned_fixed_block_order_is_deterministic(grid: SolverTimeGrid) -> None:
    blocks = [
        make_fixed("B", section_id="SEC_Z", start_slot=6, end_slot=12),
        make_fixed("C", section_id="SEC_A", start_slot=0, end_slot=6),
        make_fixed("A", section_id="SEC_A", start_slot=0, end_slot=6),
    ]

    result = solve([], [], grid, fixed_blocks=blocks)

    assert tuple(block.block_id for block in result.fixed_blocks) == ("A", "C", "B")


def test_fixed_original_content_is_preserved_exactly(grid: SolverTimeGrid) -> None:
    source = make_fixed(
        "BLOCK_1",
        section_id="SEC_X",
        start_time=ORIGIN + timedelta(minutes=62),
        end_time=ORIGIN + timedelta(minutes=118),
        task_ids=("B", "A"),
        resource_ids=("TW_02", "TW_01"),
        block_types=("POWER", "TRAFFIC"),
    )

    result = solve([], [], grid, fixed_blocks=[source], horizon_slot=36)

    assert result.fixed_blocks[0] == ReplanFixedBlock(
        block_id=source.block_id,
        section_id=source.section_id,
        start_time=source.start_time,
        end_time=source.end_time,
        task_ids=tuple(source.task_ids),
        resource_ids=tuple(source.resource_ids),
        block_types=tuple(source.block_types),
    )


def test_invariant_no_movable_overlaps_same_section_fixed_occupancy(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=24)],
        [make_task("A")],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=8, end_slot=16)],
    )

    assert all(
        item.end_slot <= 8 or item.start_slot >= 16
        for item in result.selected_candidates
    )


def test_invariant_no_movable_resource_overlaps_fixed_same_resource(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", end_slot=24)],
        [make_task("A", section_id="SEC_Y", tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=8, end_slot=16, resource_ids=("TW_01",))],
        resources=[wagon("TW_01")],
    )

    assert all(
        item.end_slot <= 8 or item.start_slot >= 16
        for item in result.selected_candidates
        if "TW_01" in item.resource_ids
    )


def test_invariant_no_selected_task_appears_in_fixed_task_ids(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_Y"),
        make_candidate("C_AB", ("A", "B"), section_id="SEC_Y"),
        make_candidate("C_B", ("B",), section_id="SEC_Y"),
    ]
    tasks = [make_task("A", section_id="SEC_Y"), make_task("B", section_id="SEC_Y")]
    result = solve(
        candidates,
        tasks,
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=("A",))],
    )

    assert all("A" not in item.task_ids for item in result.selected_candidates)


def test_invariant_no_selected_maintenance_overlaps_traffic(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=24)],
        [make_task("A")],
        grid,
        passengers=[passenger("P1", start_slot=8, end_slot=16)],
    )

    assert all(
        item.end_slot <= 8 or item.start_slot >= 16
        for item in result.selected_candidates
    )


def test_invariant_movable_same_section_intervals_do_not_overlap(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [
            make_candidate("C_A", ("A",), end_slot=18),
            make_candidate("C_B", ("B",), end_slot=18),
        ],
        [make_task("A", end_slot=18), make_task("B", end_slot=18)],
        grid,
    )

    assert result.selected_block_count == 2
    assert not intervals_overlap(*result.selected_candidates)


def test_invariant_movable_resource_never_overlaps_itself(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [
            make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=18),
            make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=18),
        ],
        [
            make_task("A", section_id="SEC_X", end_slot=18, tower_wagon_required=True),
            make_task("B", section_id="SEC_Y", end_slot=18, tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_block_count == 2
    assert not intervals_overlap(*result.selected_candidates)


def test_invariant_all_mandatory_fixed_blocks_remain_in_result(
    grid: SolverTimeGrid,
) -> None:
    blocks = [
        make_fixed("BLOCK_1", start_slot=-12, end_slot=-6),
        make_fixed("BLOCK_2", section_id="SEC_Y"),
        make_fixed("BLOCK_3", section_id="SEC_Z", start_slot=24, end_slot=30),
    ]

    result = solve([], [], grid, fixed_blocks=blocks)

    assert {block.block_id for block in result.fixed_blocks} == {
        "BLOCK_1",
        "BLOCK_2",
        "BLOCK_3",
    }


def test_infeasible_result_still_preserves_all_fixed_blocks(
    grid: SolverTimeGrid,
) -> None:
    blocks = [
        make_fixed("BLOCK_1", start_slot=0, end_slot=12),
        make_fixed("BLOCK_2", start_slot=6, end_slot=18),
    ]

    result = solve([], [], grid, fixed_blocks=blocks)

    assert result.solver_status is SolverStatus.INFEASIBLE
    assert {block.block_id for block in result.fixed_blocks} == {"BLOCK_1", "BLOCK_2"}


def test_fixed_resource_id_matching_is_exact(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", start_slot=6, end_slot=12)],
        [make_task("A", section_id="SEC_Y", start_slot=6, end_slot=12, tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=("tw_01",))],
        resources=[wagon("TW_01")],
    )

    assert result.scheduled_task_count == 1


def test_fixed_block_id_validation_does_not_normalize_case(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK", section_id="SEC_X", start_slot=0, end_slot=6),
            make_fixed("block", section_id="SEC_Y", start_slot=0, end_slot=6),
        ],
    )

    assert result.fixed_block_count == 2


def test_candidate_window_partly_overlapping_fixed_is_not_rejected_wholesale(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=0, end_slot=24)],
        [make_task("A", start_slot=0, end_slot=24)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", start_slot=6, end_slot=12)],
    )

    assert result.scheduled_task_count == 1


def test_fixed_resource_without_task_ids_still_reserves_resource(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", start_slot=6, end_slot=12)],
        [make_task("A", section_id="SEC_Y", start_slot=6, end_slot=12, tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", task_ids=(), resource_ids=("TW_01",))],
        resources=[wagon("TW_01")],
    )

    assert result.selected_candidates == ()


def test_fixed_block_without_resource_ids_still_reserves_section(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), start_slot=6, end_slot=12)],
        [make_task("A", start_slot=6, end_slot=12)],
        grid,
        fixed_blocks=[make_fixed("BLOCK_1", resource_ids=())],
    )

    assert result.selected_candidates == ()


def test_out_of_horizon_fixed_resource_creates_no_resource_occupancy(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), section_id="SEC_Y", start_slot=0, end_slot=6)],
        [make_task("A", section_id="SEC_Y", start_slot=0, end_slot=6, tower_wagon_required=True)],
        grid,
        fixed_blocks=[make_fixed("OLD", start_slot=-12, end_slot=-6, resource_ids=("TW_01",))],
        resources=[wagon("TW_01")],
    )

    assert result.scheduled_task_count == 1


def test_overlapping_fixed_resource_use_outside_horizon_is_ignored(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("OLD_X", section_id="SEC_X", start_slot=-12, end_slot=-6, resource_ids=("TW_01",)),
            make_fixed("OLD_Y", section_id="SEC_Y", start_slot=-10, end_slot=-4, resource_ids=("TW_01",)),
        ],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


def test_updated_passenger_input_can_replan_movable_work(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=18)],
        [make_task("B", section_id="SEC_Y", end_slot=18)],
        grid,
        fixed_blocks=[make_fixed("LOCKED", task_ids=("A",))],
        passengers=[passenger("P1", section_id="SEC_Y", start_slot=0, end_slot=12)],
    )

    assert result.selected_candidates[0].start_slot == 12


def test_new_task_and_candidate_can_enter_replan(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_EMERGENCY", ("E",), section_id="SEC_Y")],
        [make_task("E", section_id="SEC_Y")],
        grid,
        fixed_blocks=[make_fixed("LOCKED", task_ids=("A",))],
    )

    assert result.scheduled_task_count == 1


def test_basic_coverage_prefers_grouped_movable_candidate(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_Y"),
        make_candidate("C_B", ("B",), section_id="SEC_Y"),
        make_candidate("C_AB", ("A", "B"), section_id="SEC_Y"),
    ]
    tasks = [make_task("A", section_id="SEC_Y"), make_task("B", section_id="SEC_Y")]

    result = solve(candidates, tasks, grid, fixed_blocks=[make_fixed("LOCKED")])

    assert tuple(item.candidate_id for item in result.selected_candidates) == ("C_AB",)


def test_fixed_blocks_do_not_add_to_objective_counts(grid: SolverTimeGrid) -> None:
    result = solve(
        [],
        [],
        grid,
        fixed_blocks=[make_fixed("LOCKED", task_ids=("A", "B"))],
    )

    assert result.scheduled_task_count == 0
    assert result.selected_block_count == 0
    assert result.fixed_block_count == 1
