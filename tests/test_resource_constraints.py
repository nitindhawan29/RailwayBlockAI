from dataclasses import FrozenInstanceError
from datetime import datetime, timedelta, timezone

import pytest

from optimizer.cp_sat_solver import (
    ResourceScheduleResult,
    ResourceScheduledCandidate,
    solve_resource_protected_schedule,
)
from optimizer.grouping import ShadowBlockCandidate
from optimizer.schemas import (
    AvailableResource,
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


def horizon(slot: int = 24) -> datetime:
    return ORIGIN + timedelta(minutes=5 * slot)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    tower_wagon_required: bool = False,
    power_block_required: bool = False,
    disconnection_required: bool = False,
    priority_score: float = 50,
    failure_risk: float = 0.2,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department="ENGG",
        work_type="maintenance",
        priority_score=priority_score,
        failure_risk=failure_risk,
        requested_duration_min=30,
        predicted_duration_min=30,
        overrun_probability=0,
        earliest_start=ORIGIN,
        latest_finish=ORIGIN + timedelta(hours=2),
        tower_wagon_required=tower_wagon_required,
        power_block_required=power_block_required,
        disconnection_required=disconnection_required,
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
) -> ShadowBlockCandidate:
    return ShadowBlockCandidate(
        candidate_id=candidate_id,
        section_id=section_id,
        task_ids=task_ids,
        departments=tuple(f"D{index}" for index, _ in enumerate(task_ids)),
        earliest_start=ORIGIN + timedelta(minutes=5 * start_slot),
        latest_finish=ORIGIN + timedelta(minutes=5 * end_slot),
        window_start_slot=start_slot,
        window_end_slot=end_slot,
        reserved_slots=reserved_slots,
        reserved_duration_min=5 * reserved_slots,
        block_types=block_types,
        window_feasible=True,
    )


def wagon(
    resource_id: str,
    *,
    probability: float = 1,
    resource_type: str = "TOWER_WAGON",
) -> AvailableResource:
    return AvailableResource(
        resource_id=resource_id,
        resource_type=resource_type,
        availability_probability=probability,
    )


def passenger(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 0,
    end_slot: int = 6,
) -> TrainMovement:
    return TrainMovement(
        train_id=train_id,
        section_id=section_id,
        entry_time=ORIGIN + timedelta(minutes=5 * start_slot),
        exit_time=ORIGIN + timedelta(minutes=5 * end_slot),
    )


def freight(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start_slot: int = 0,
    end_slot: int = 6,
) -> FreightForecast:
    return FreightForecast(
        train_id=train_id,
        section_id=section_id,
        entry_time=ORIGIN + timedelta(minutes=5 * start_slot),
        exit_time=ORIGIN + timedelta(minutes=5 * end_slot),
    )


def solve(
    candidates: list[ShadowBlockCandidate],
    tasks: list[PlanningTask],
    grid: SolverTimeGrid,
    *,
    resources: list[AvailableResource] | tuple[AvailableResource, ...] = (),
    passengers: list[TrainMovement] | tuple[TrainMovement, ...] = (),
    freight_records: list[FreightForecast] | tuple[FreightForecast, ...] = (),
    horizon_end: datetime | None = None,
) -> ResourceScheduleResult:
    return solve_resource_protected_schedule(
        candidates,
        tasks,
        grid,
        horizon_end or horizon(),
        available_resources=resources,
        train_movements=passengers,
        freight_forecasts=freight_records,
    )


def selected_ids(result: ResourceScheduleResult) -> set[str]:
    return {candidate.candidate_id for candidate in result.selected_candidates}


def selected_by_id(
    result: ResourceScheduleResult,
    candidate_id: str,
) -> ResourceScheduledCandidate:
    return next(
        candidate
        for candidate in result.selected_candidates
        if candidate.candidate_id == candidate_id
    )


def intervals_overlap(
    left: ResourceScheduledCandidate,
    right: ResourceScheduledCandidate,
) -> bool:
    return left.start_slot < right.end_slot and right.start_slot < left.end_slot


def test_no_resource_required_candidate_schedules_with_empty_resources(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A")],
        grid,
    )

    assert selected_ids(result) == {"C_A"}


def test_one_required_candidate_schedules_with_one_tower_wagon(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
    )

    assert selected_ids(result) == {"C_A"}


def test_selected_required_candidate_returns_assigned_resource_id(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_candidates[0].resource_ids == ("TW_01",)


def test_assigned_resource_ids_are_immutable_tuples(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
    )

    assert isinstance(result.selected_candidates[0].resource_ids, tuple)
    with pytest.raises(FrozenInstanceError):
        result.selected_candidates[0].resource_ids = ()  # type: ignore[misc]


def test_required_candidate_without_wagon_remains_unselected(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_non_tower_wagon_resource_does_not_satisfy_requirement(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("CREW_01", resource_type="MAINTENANCE_CREW")],
    )

    assert result.selected_candidates == ()


def test_exact_tower_wagon_type_satisfies_requirement(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01", resource_type="TOWER_WAGON")],
    )

    assert result.selected_candidates[0].resource_ids == ("TW_01",)


def test_group_with_one_requiring_task_uses_one_wagon(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [make_task("A", tower_wagon_required=True), make_task("B")],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_candidates[0].resource_ids == ("TW_01",)


def test_group_with_two_requiring_tasks_uses_two_distinct_wagons(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )
    resource_ids = result.selected_candidates[0].resource_ids

    assert len(resource_ids) == 2
    assert len(set(resource_ids)) == 2


def test_group_requiring_two_wagons_cannot_use_only_one(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_candidates == ()


def test_group_requiring_two_wagons_can_use_two(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )

    assert selected_ids(result) == {"C_AB"}


def test_one_physical_resource_cannot_count_twice_for_one_group(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.scheduled_task_count == 0


def test_same_wagon_cannot_serve_fixed_overlapping_blocks_on_other_sections(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    assert result.scheduled_task_count == 1


def test_same_wagon_can_serve_touching_blocks_sequentially(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate(
            "C_B",
            ("B",),
            section_id="SEC_Y",
            start_slot=6,
            end_slot=12,
        ),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    assert result.scheduled_task_count == 2
    assert all(item.resource_ids == ("TW_01",) for item in result.selected_candidates)


def test_same_wagon_can_serve_separated_blocks(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=4, reserved_slots=4),
        make_candidate("C_B", ("B",), section_id="SEC_Y", start_slot=8, end_slot=12, reserved_slots=4),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    assert result.selected_block_count == 2


def test_solver_moves_resource_blocks_when_windows_allow(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=12),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=12),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])
    first, second = result.selected_candidates

    assert result.scheduled_task_count == 2
    assert not intervals_overlap(first, second)


def test_one_wagon_and_impossible_simultaneous_windows_reduce_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    assert result.scheduled_task_count == 1


def test_two_wagons_allow_simultaneous_different_section_blocks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )

    assert result.scheduled_task_count == 2
    assert {(item.start_slot, item.end_slot) for item in result.selected_candidates} == {
        (0, 6)
    }


def test_different_physical_resources_remain_independent(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )
    assigned = [item.resource_ids[0] for item in result.selected_candidates]

    assert len(set(assigned)) == 2


def test_two_required_group_is_unavailable_with_one_wagon(
    grid: SolverTimeGrid,
) -> None:
    group = make_candidate("C_AB", ("A", "B"), end_slot=12)
    tasks = [
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    ]

    result = solve([group], tasks, grid, resources=[wagon("TW_01")])

    assert result.selected_candidates == ()


def test_singleton_alternatives_can_run_sequentially_with_one_wagon(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_B", ("B",), start_slot=6, end_slot=12),
        make_candidate("C_AB", ("A", "B"), end_slot=12),
    ]
    tasks = [
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    assert selected_ids(result) == {"C_A", "C_B"}


def test_group_with_only_one_requiring_task_needs_one_wagon(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [make_task("A", tower_wagon_required=True), make_task("B")],
        grid,
        resources=[wagon("TW_01")],
    )

    assert len(result.selected_candidates[0].resource_ids) == 1


def test_resource_feasible_group_is_preferred_for_equal_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_B", ("B",), start_slot=6, end_slot=12),
        make_candidate("C_AB", ("A", "B"), end_slot=12),
    ]
    tasks = [make_task("A", tower_wagon_required=True), make_task("B")]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    assert selected_ids(result) == {"C_AB"}
    assert result.selected_block_count == 1


def test_resource_schedule_still_avoids_passenger_traffic(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=12)],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
        passengers=[passenger("P1", end_slot=6)],
    )
    selected = result.selected_candidates[0]

    assert selected.start_slot >= 6
    assert selected.resource_ids == ("TW_01",)


def test_resource_schedule_still_avoids_freight_traffic(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=12)],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
        freight_records=[freight("F1", end_slot=6)],
    )
    selected = result.selected_candidates[0]

    assert selected.start_slot >= 6


def test_traffic_can_move_block_while_resource_remains_assigned(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
        passengers=[passenger("P1", start_slot=3, end_slot=9)],
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 3 or selected.start_slot >= 9
    assert selected.resource_ids == ("TW_01",)


def test_traffic_and_resource_shortage_combine_correctly(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=12),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=12),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y"),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        passengers=[passenger("P1", section_id="SEC_Y", end_slot=6)],
    )

    assert selected_ids(result) == {"C_B"}
    assert result.selected_candidates[0].start_slot >= 6


def test_overlapping_traffic_records_do_not_invalidate_resource_model(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=24)],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
        passengers=[passenger("P1", start_slot=2, end_slot=8)],
        freight_records=[freight("F1", start_slot=4, end_slot=10)],
    )
    selected = result.selected_candidates[0]

    assert result.solver_status is SolverStatus.OPTIMAL
    assert selected.end_slot <= 2 or selected.start_slot >= 10


def test_two_resources_do_not_override_same_section_no_overlap(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_B", ("B",), end_slot=6),
    ]
    tasks = [
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )

    assert result.scheduled_task_count == 1


def test_different_sections_overlap_when_different_resources_are_used(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )

    assert result.selected_block_count == 2
    assert intervals_overlap(*result.selected_candidates)


def test_probability_zero_does_not_disable_present_wagon(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01", probability=0)],
    )

    assert selected_ids(result) == {"C_A"}


def test_probability_one_is_structurally_available(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01", probability=1)],
    )

    assert selected_ids(result) == {"C_A"}


def test_probability_does_not_affect_basic_coverage(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",))
    tasks = [make_task("A", tower_wagon_required=True)]

    zero = solve([candidate], tasks, grid, resources=[wagon("TW", probability=0)])
    one = solve([candidate], tasks, grid, resources=[wagon("TW", probability=1)])

    assert zero.scheduled_task_count == one.scheduled_task_count == 1
    assert zero.selected_block_count == one.selected_block_count == 1


def test_unused_maintenance_crew_resource_is_ignored(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A")],
        grid,
        resources=[wagon("CREW_01", resource_type="MAINTENANCE_CREW")],
    )

    assert result.selected_candidates[0].resource_ids == ()


def test_power_flag_alone_does_not_require_tower_wagon(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), block_types=("TRAFFIC", "POWER"))],
        [make_task("A", power_block_required=True)],
        grid,
    )

    assert selected_ids(result) == {"C_A"}
    assert result.selected_candidates[0].resource_ids == ()


def test_disconnection_flag_alone_does_not_require_tower_wagon(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [
            make_candidate(
                "C_A",
                ("A",),
                block_types=("TRAFFIC", "DISCONNECTION"),
            )
        ],
        [make_task("A", disconnection_required=True)],
        grid,
    )

    assert selected_ids(result) == {"C_A"}


def test_tower_wagon_required_flag_is_authoritative(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",), block_types=("TRAFFIC",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
    )

    assert result.selected_candidates == ()


@pytest.mark.parametrize("resource_type", ["tower_wagon", "Tower Wagon", "TW", "WAGON"])
def test_resource_type_matching_is_exact(
    grid: SolverTimeGrid,
    resource_type: str,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("R_01", resource_type=resource_type)],
    )

    assert result.selected_candidates == ()


def test_duplicate_resource_id_is_rejected(grid: SolverTimeGrid) -> None:
    resources = [
        wagon("R_01"),
        wagon("R_01", resource_type="MAINTENANCE_CREW"),
    ]

    with pytest.raises(ValueError, match="resource IDs must be unique"):
        solve([], [], grid, resources=resources)


def test_duplicate_task_id_is_rejected(grid: SolverTimeGrid) -> None:
    tasks = [make_task("A"), make_task("A")]

    with pytest.raises(ValueError, match="task IDs must be unique"):
        solve([], tasks, grid)


def test_non_available_resource_input_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"available_resources\[0\]"):
        solve_resource_protected_schedule(
            [],
            [],
            grid,
            horizon(),
            available_resources=[object()],  # type: ignore[list-item]
        )


def test_non_planning_task_input_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"tasks\[0\]"):
        solve_resource_protected_schedule(
            [],
            [object()],  # type: ignore[list-item]
            grid,
            horizon(),
        )


def test_candidate_referencing_missing_task_is_rejected(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(ValueError, match="unknown task ID 'A'"):
        solve([make_candidate("C_A", ("A",))], [], grid)


def test_invalid_resource_collection_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match="must be a sequence"):
        solve_resource_protected_schedule(
            [],
            [],
            grid,
            horizon(),
            available_resources=object(),  # type: ignore[arg-type]
        )


def test_invalid_task_collection_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match="tasks must be a sequence"):
        solve_resource_protected_schedule(
            [],
            object(),  # type: ignore[arg-type]
            grid,
            horizon(),
        )


def test_existing_invalid_time_grid_validation_is_preserved() -> None:
    with pytest.raises(TypeError, match="SolverTimeGrid"):
        solve_resource_protected_schedule(
            [],
            [],
            object(),  # type: ignore[arg-type]
            horizon(),
        )


@pytest.mark.parametrize(
    "invalid_horizon",
    [datetime(2026, 9, 2), ORIGIN, ORIGIN - timedelta(seconds=1)],
)
def test_existing_horizon_validation_is_preserved(
    grid: SolverTimeGrid,
    invalid_horizon: datetime,
) -> None:
    with pytest.raises(ValueError):
        solve_resource_protected_schedule([], [], grid, invalid_horizon)


def test_reversed_resource_order_preserves_optimum_counts(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
    ]
    resources = [wagon("TW_02"), wagon("TW_01")]

    forward = solve(candidates, tasks, grid, resources=resources)
    reverse = solve(candidates, tasks, grid, resources=list(reversed(resources)))

    assert forward.scheduled_task_count == reverse.scheduled_task_count == 2
    assert forward.selected_block_count == reverse.selected_block_count == 2


def test_reversed_task_order_preserves_result_invariants(
    grid: SolverTimeGrid,
) -> None:
    candidates = [make_candidate("C_AB", ("A", "B"))]
    tasks = [make_task("B"), make_task("A", tower_wagon_required=True)]

    forward = solve(candidates, tasks, grid, resources=[wagon("TW_01")])
    reverse = solve(candidates, list(reversed(tasks)), grid, resources=[wagon("TW_01")])

    assert forward.scheduled_task_count == reverse.scheduled_task_count == 2
    assert forward.selected_block_count == reverse.selected_block_count == 1
    assert len(forward.selected_candidates[0].resource_ids) == 1
    assert len(reverse.selected_candidates[0].resource_ids) == 1


def test_returned_resource_ids_are_canonically_ordered(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_Z"), wagon("TW_A")],
    )

    assert result.selected_candidates[0].resource_ids == ("TW_A", "TW_Z")


def test_resource_assignment_has_no_duplicate_ids(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )
    resource_ids = result.selected_candidates[0].resource_ids

    assert len(resource_ids) == len(set(resource_ids))


def test_result_type_is_resource_schedule_result(grid: SolverTimeGrid) -> None:
    result = solve([], [], grid)

    assert isinstance(result, ResourceScheduleResult)


def test_resource_result_is_immutable() -> None:
    result = ResourceScheduleResult(SolverStatus.OPTIMAL, (), 0, 0)

    with pytest.raises(FrozenInstanceError):
        result.selected_block_count = 1  # type: ignore[misc]


def test_empty_candidates_return_optimal_empty_resource_result(
    grid: SolverTimeGrid,
) -> None:
    result = solve([], [], grid)

    assert result == ResourceScheduleResult(SolverStatus.OPTIMAL, (), 0, 0)


def test_resource_scheduled_task_count_is_correct(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_AB", ("A", "B"))],
        [make_task("A", tower_wagon_required=True), make_task("B")],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.scheduled_task_count == 2


def test_resource_selected_block_count_is_correct(grid: SolverTimeGrid) -> None:
    result = solve(
        [
            make_candidate("C_A", ("A",), section_id="SEC_X"),
            make_candidate("C_B", ("B",), section_id="SEC_Y"),
        ],
        [make_task("A", section_id="SEC_X"), make_task("B", section_id="SEC_Y")],
        grid,
    )

    assert result.selected_block_count == len(result.selected_candidates) == 2


def test_assigned_ids_come_from_supplied_resources(grid: SolverTimeGrid) -> None:
    resources = [wagon("TW_01"), wagon("TW_02")]
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=resources,
    )
    supplied = {resource.resource_id for resource in resources}

    assert set(result.selected_candidates[0].resource_ids) <= supplied


def test_non_resource_candidate_returns_empty_resource_ids(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A")],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_candidates[0].resource_ids == ()


def test_every_selected_required_candidate_has_exact_required_count(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X"),
        make_candidate("C_BC", ("B", "C"), section_id="SEC_Y"),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
        make_task("C", section_id="SEC_Y", tower_wagon_required=True),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        resources=[wagon("TW_01"), wagon("TW_02"), wagon("TW_03")],
    )
    required = {"C_A": 1, "C_BC": 2}

    assert all(
        len(candidate.resource_ids) == required[candidate.candidate_id]
        for candidate in result.selected_candidates
    )


def test_every_candidate_assignment_uses_unique_resource_ids(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        [make_candidate("C_ABC", ("A", "B", "C"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
            make_task("C", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01"), wagon("TW_02"), wagon("TW_03")],
    )
    resource_ids = result.selected_candidates[0].resource_ids

    assert len(resource_ids) == len(set(resource_ids)) == 3


def test_same_resource_never_overlaps_itself_across_selected_blocks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=18),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=18),
        make_candidate("C_C", ("C",), section_id="SEC_Z", end_slot=18),
    ]
    tasks = [
        make_task("A", section_id="SEC_X", tower_wagon_required=True),
        make_task("B", section_id="SEC_Y", tower_wagon_required=True),
        make_task("C", section_id="SEC_Z", tower_wagon_required=True),
    ]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])

    for index, left in enumerate(result.selected_candidates):
        for right in result.selected_candidates[index + 1 :]:
            if set(left.resource_ids) & set(right.resource_ids):
                assert not intervals_overlap(left, right)


def test_task_exclusivity_invariant_remains_active(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_X"),
        make_candidate("C_AB", ("A", "B"), section_id="SEC_Y"),
    ]
    tasks = [make_task("A", tower_wagon_required=True), make_task("B")]

    result = solve(candidates, tasks, grid, resources=[wagon("TW_01")])
    task_ids = [
        task_id
        for candidate in result.selected_candidates
        for task_id in candidate.task_ids
    ]

    assert len(task_ids) == len(set(task_ids))


def test_same_section_invariant_remains_active(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12),
        make_candidate("C_B", ("B",), end_slot=12),
    ]
    tasks = [
        make_task("A", tower_wagon_required=True),
        make_task("B", tower_wagon_required=True),
    ]

    result = solve(
        candidates,
        tasks,
        grid,
        resources=[wagon("TW_01"), wagon("TW_02")],
    )

    assert result.selected_block_count == 2
    assert not intervals_overlap(*result.selected_candidates)


def test_traffic_safety_invariant_remains_active(grid: SolverTimeGrid) -> None:
    traffic = [passenger("P1", start_slot=2, end_slot=8)]
    result = solve(
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", tower_wagon_required=True)],
        grid,
        resources=[wagon("TW_01")],
        passengers=traffic,
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 2 or selected.start_slot >= 8


def test_extra_unreferenced_tasks_are_accepted(grid: SolverTimeGrid) -> None:
    result = solve(
        [make_candidate("C_A", ("A",))],
        [make_task("A"), make_task("EXTRA", tower_wagon_required=True)],
        grid,
    )

    assert selected_ids(result) == {"C_A"}
