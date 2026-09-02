from datetime import datetime, timedelta, timezone

import pytest

from optimizer.cp_sat_solver import (
    BasicScheduleResult,
    solve_traffic_protected_schedule,
)
from optimizer.grouping import ShadowBlockCandidate
from optimizer.schemas import FreightForecast, SolverStatus, TrainMovement
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def horizon(slot: int = 24) -> datetime:
    return ORIGIN + timedelta(minutes=5 * slot)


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
        earliest_start=ORIGIN + timedelta(minutes=5 * start_slot),
        latest_finish=ORIGIN + timedelta(minutes=5 * end_slot),
        window_start_slot=start_slot,
        window_end_slot=end_slot,
        reserved_slots=reserved_slots,
        reserved_duration_min=5 * reserved_slots,
        block_types=("TRAFFIC",),
        window_feasible=True,
    )


def passenger(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start: timedelta = timedelta(0),
    end: timedelta = timedelta(minutes=30),
) -> TrainMovement:
    return TrainMovement(
        train_id=train_id,
        section_id=section_id,
        entry_time=ORIGIN + start,
        exit_time=ORIGIN + end,
    )


def freight(
    train_id: str,
    *,
    section_id: str = "SEC_X",
    start: timedelta = timedelta(0),
    end: timedelta = timedelta(minutes=30),
) -> FreightForecast:
    return FreightForecast(
        train_id=train_id,
        section_id=section_id,
        entry_time=ORIGIN + start,
        exit_time=ORIGIN + end,
    )


def solve(
    candidates: list[ShadowBlockCandidate],
    grid: SolverTimeGrid,
    *,
    horizon_end: datetime | None = None,
    passengers: list[TrainMovement] | tuple[TrainMovement, ...] = (),
    freight_records: list[FreightForecast] | tuple[FreightForecast, ...] = (),
) -> BasicScheduleResult:
    return solve_traffic_protected_schedule(
        candidates,
        grid,
        horizon_end or horizon(),
        train_movements=passengers,
        freight_forecasts=freight_records,
    )


def selected_ids(result: BasicScheduleResult) -> set[str]:
    return {candidate.candidate_id for candidate in result.selected_candidates}


def assert_avoids(
    result: BasicScheduleResult,
    movements: list[TrainMovement | FreightForecast],
    grid: SolverTimeGrid,
    horizon_slots: int = 24,
) -> None:
    for selected in result.selected_candidates:
        for movement in movements:
            if selected.section_id != movement.section_id:
                continue
            raw = grid.occupancy_interval_to_slots(
                movement.entry_time,
                movement.exit_time,
            )
            traffic_start = max(raw.start_slot, 0)
            traffic_end = min(raw.end_slot, horizon_slots)
            if traffic_start < traffic_end:
                assert (
                    selected.end_slot <= traffic_start
                    or selected.start_slot >= traffic_end
                )


def test_passenger_on_same_section_blocks_conflicting_maintenance(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=6)
    movement = passenger("P1", end=timedelta(minutes=30))

    result = solve([candidate], grid, passengers=[movement])

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_passenger_on_different_section_does_not_block_maintenance(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6)
    movement = passenger(
        "P1",
        section_id="SEC_B",
        end=timedelta(minutes=30),
    )

    result = solve([candidate], grid, passengers=[movement])

    assert selected_ids(result) == {"C_A"}


def test_maintenance_moves_later_to_avoid_passenger(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=6)
    movement = passenger("P1", end=timedelta(minutes=30))

    selected = solve([candidate], grid, passengers=[movement]).selected_candidates[0]

    assert selected.start_slot >= 6


def test_maintenance_schedules_before_passenger_when_feasible(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=12, reserved_slots=6)
    movement = passenger(
        "P1",
        start=timedelta(minutes=30),
        end=timedelta(minutes=60),
    )

    selected = solve([candidate], grid, passengers=[movement]).selected_candidates[0]

    assert selected.end_slot <= 6


def test_maintenance_can_exactly_end_at_passenger_start(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=6, reserved_slots=6)
    movement = passenger(
        "P1",
        start=timedelta(minutes=30),
        end=timedelta(minutes=60),
    )

    selected = solve([candidate], grid, passengers=[movement]).selected_candidates[0]

    assert (selected.start_slot, selected.end_slot) == (0, 6)


def test_maintenance_can_exactly_start_at_passenger_end(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A",
        ("A",),
        start_slot=6,
        end_slot=12,
        reserved_slots=6,
    )
    movement = passenger("P1", end=timedelta(minutes=30))

    selected = solve([candidate], grid, passengers=[movement]).selected_candidates[0]

    assert (selected.start_slot, selected.end_slot) == (6, 12)


def test_one_slot_passenger_overlap_is_forbidden(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=7, reserved_slots=7)
    movement = passenger(
        "P1",
        start=timedelta(minutes=30),
        end=timedelta(minutes=60),
    )

    result = solve([candidate], grid, passengers=[movement])

    assert result.selected_candidates == ()


def test_freight_on_same_section_blocks_maintenance(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=6)
    movement = freight("F1", end=timedelta(minutes=30))

    result = solve([candidate], grid, freight_records=[movement])

    assert result.selected_candidates == ()


def test_freight_on_different_section_does_not_block_maintenance(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6)
    movement = freight(
        "F1",
        section_id="SEC_B",
        end=timedelta(minutes=30),
    )

    result = solve([candidate], grid, freight_records=[movement])

    assert selected_ids(result) == {"C_A"}


def test_maintenance_moves_around_freight(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=6)
    movement = freight(
        "F1",
        start=timedelta(minutes=30),
        end=timedelta(minutes=60),
    )

    result = solve([candidate], grid, freight_records=[movement])
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 6 or selected.start_slot >= 12


@pytest.mark.parametrize("source_type", ["passenger", "freight"])
def test_passenger_and_freight_are_equivalent_hard_occupancy(
    grid: SolverTimeGrid,
    source_type: str,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=6)
    traffic = passenger("T1") if source_type == "passenger" else freight("T1")

    result = solve(
        [candidate],
        grid,
        passengers=[traffic] if isinstance(traffic, TrainMovement) else [],
        freight_records=[traffic] if isinstance(traffic, FreightForecast) else [],
    )

    assert result.selected_candidates == ()


def test_candidate_finds_gap_between_multiple_movements(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=4)
    movements = [
        passenger("P1", end=timedelta(minutes=20)),
        passenger(
            "P2",
            start=timedelta(minutes=40),
            end=timedelta(minutes=60),
        ),
    ]

    result = solve([candidate], grid, passengers=movements)

    assert selected_ids(result) == {"C_A"}
    assert_avoids(result, movements, grid)


def test_no_sufficient_gap_leaves_candidate_unselected(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=12, reserved_slots=6)
    movements = [
        passenger("P1", end=timedelta(minutes=20)),
        passenger(
            "P2",
            start=timedelta(minutes=20),
            end=timedelta(minutes=40),
        ),
        passenger(
            "P3",
            start=timedelta(minutes=40),
            end=timedelta(minutes=60),
        ),
    ]

    result = solve([candidate], grid, passengers=movements)

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_movements_across_sections_only_affect_matching_section(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_B", end_slot=6),
        make_candidate("C_C", ("C",), section_id="SEC_C", end_slot=6),
    ]
    movements = [
        passenger("P1", section_id="SEC_A"),
        freight("F1", section_id="SEC_C"),
    ]

    result = solve(
        candidates,
        grid,
        passengers=[movements[0]],
        freight_records=[movements[1]],
    )

    assert selected_ids(result) == {"C_B"}


def test_overlapping_passenger_movements_do_not_make_model_infeasible(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=6)
    movements = [
        passenger(
            "P1",
            start=timedelta(minutes=10),
            end=timedelta(minutes=40),
        ),
        passenger(
            "P2",
            start=timedelta(minutes=20),
            end=timedelta(minutes=50),
        ),
    ]

    result = solve([candidate], grid, passengers=movements)

    assert result.solver_status is SolverStatus.OPTIMAL
    assert selected_ids(result) == {"C_A"}
    assert_avoids(result, movements, grid)


def test_overlapping_passenger_and_freight_do_not_make_model_infeasible(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=6)
    passenger_record = passenger(
        "P1",
        start=timedelta(minutes=10),
        end=timedelta(minutes=40),
    )
    freight_record = freight(
        "F1",
        start=timedelta(minutes=20),
        end=timedelta(minutes=50),
    )

    result = solve(
        [candidate],
        grid,
        passengers=[passenger_record],
        freight_records=[freight_record],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert selected_ids(result) == {"C_A"}


def test_maintenance_avoids_union_of_overlapping_occupancies(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=16, reserved_slots=6)
    passenger_record = passenger(
        "P1",
        start=timedelta(minutes=10),
        end=timedelta(minutes=40),
    )
    freight_record = freight(
        "F1",
        start=timedelta(minutes=20),
        end=timedelta(minutes=50),
    )

    result = solve(
        [candidate],
        grid,
        passengers=[passenger_record],
        freight_records=[freight_record],
    )
    selected = result.selected_candidates[0]

    assert selected.start_slot >= 10


def test_passenger_0102_to_0158_rounds_outward_to_0100_to_0200(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A",
        ("A",),
        start_slot=12,
        end_slot=24,
        reserved_slots=12,
    )
    movement = passenger(
        "P1",
        start=timedelta(hours=1, minutes=2),
        end=timedelta(hours=1, minutes=58),
    )

    interval = grid.occupancy_interval_to_slots(
        movement.entry_time,
        movement.exit_time,
    )
    result = solve([candidate], grid, passengers=[movement])

    assert (interval.start_slot, interval.end_slot) == (12, 24)
    assert result.selected_candidates == ()


def test_freight_seconds_and_microseconds_round_outward(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A",
        ("A",),
        start_slot=1,
        end_slot=2,
        reserved_slots=1,
    )
    movement = freight(
        "F1",
        start=timedelta(minutes=5, microseconds=1),
        end=timedelta(minutes=9, seconds=59, microseconds=999999),
    )

    interval = grid.occupancy_interval_to_slots(
        movement.entry_time,
        movement.exit_time,
    )
    result = solve([candidate], grid, freight_records=[movement])

    assert (interval.start_slot, interval.end_slot) == (1, 2)
    assert result.selected_candidates == ()


def test_outward_rounding_can_remove_marginal_maintenance_slot(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A",
        ("A",),
        start_slot=1,
        end_slot=2,
        reserved_slots=1,
    )
    movement = passenger(
        "P1",
        start=timedelta(minutes=6),
        end=timedelta(minutes=9),
    )

    result = solve([candidate], grid, passengers=[movement])

    assert result.selected_candidates == ()


@pytest.mark.parametrize("maintenance_side", ["before", "after"])
def test_traffic_touching_maintenance_boundary_is_allowed(
    grid: SolverTimeGrid,
    maintenance_side: str,
) -> None:
    if maintenance_side == "before":
        candidate = make_candidate("C_A", ("A",), end_slot=6, reserved_slots=6)
        movement = freight(
            "F1",
            start=timedelta(minutes=30),
            end=timedelta(minutes=60),
        )
    else:
        candidate = make_candidate(
            "C_A",
            ("A",),
            start_slot=6,
            end_slot=12,
            reserved_slots=6,
        )
        movement = freight("F1", end=timedelta(minutes=30))

    result = solve([candidate], grid, freight_records=[movement])

    assert selected_ids(result) == {"C_A"}


def test_traffic_completely_before_horizon_is_ignored(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=6)
    movement = passenger(
        "P1",
        start=-timedelta(minutes=60),
        end=-timedelta(minutes=30),
    )

    result = solve([candidate], grid, passengers=[movement])

    assert selected_ids(result) == {"C_A"}


def test_traffic_completely_after_horizon_is_ignored(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=6)
    movement = passenger(
        "P1",
        start=timedelta(minutes=120),
        end=timedelta(minutes=150),
    )

    result = solve([candidate], grid, passengers=[movement])

    assert selected_ids(result) == {"C_A"}


def test_traffic_crossing_horizon_start_is_clipped_to_zero(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=1, reserved_slots=1)
    movement = passenger(
        "P1",
        start=-timedelta(minutes=30),
        end=timedelta(minutes=5),
    )

    result = solve([candidate], grid, passengers=[movement])

    assert result.selected_candidates == ()


def test_traffic_crossing_horizon_end_is_clipped_to_horizon(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A",
        ("A",),
        start_slot=23,
        end_slot=24,
        reserved_slots=1,
    )
    movement = freight(
        "F1",
        start=timedelta(minutes=115),
        end=timedelta(minutes=150),
    )

    result = solve([candidate], grid, freight_records=[movement])

    assert result.selected_candidates == ()


def test_235959_horizon_uses_only_complete_slots(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate(
            "C_IN",
            ("A",),
            start_slot=2014,
            end_slot=2015,
            reserved_slots=1,
        ),
        make_candidate(
            "C_FRAGMENT",
            ("B",),
            start_slot=2015,
            end_slot=2016,
            reserved_slots=1,
        ),
    ]
    horizon_end = ORIGIN + timedelta(days=7) - timedelta(seconds=1)

    result = solve(candidates, grid, horizon_end=horizon_end)

    assert selected_ids(result) == {"C_IN"}


def test_traffic_in_incomplete_final_fragment_is_ignored(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A",
        ("A",),
        start_slot=2014,
        end_slot=2015,
        reserved_slots=1,
    )
    horizon_end = ORIGIN + timedelta(days=7) - timedelta(seconds=1)
    movement = passenger(
        "P1",
        start=timedelta(minutes=5 * 2015),
        end=timedelta(minutes=5 * 2016),
    )

    result = solve(
        [candidate],
        grid,
        horizon_end=horizon_end,
        passengers=[movement],
    )

    assert selected_ids(result) == {"C_A"}


def test_one_blocked_candidate_does_not_prevent_another_scheduling(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_B", ("B",), start_slot=6, end_slot=12),
    ]
    movement = passenger("P1", end=timedelta(minutes=30))

    result = solve(candidates, grid, passengers=[movement])

    assert selected_ids(result) == {"C_B"}


def test_basic_coverage_maximizes_remaining_schedulable_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6),
        make_candidate("C_BC", ("B", "C"), section_id="SEC_B", end_slot=6),
    ]
    movement = passenger("P1", section_id="SEC_A")

    result = solve(candidates, grid, passengers=[movement])

    assert selected_ids(result) == {"C_BC"}
    assert result.scheduled_task_count == 2


def test_grouped_candidate_can_become_impossible_while_singletons_fit(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=3, reserved_slots=3),
        make_candidate("C_B", ("B",), start_slot=9, end_slot=12, reserved_slots=3),
        make_candidate("C_AB", ("A", "B"), start_slot=0, end_slot=12, reserved_slots=6),
    ]
    movement = passenger(
        "P1",
        start=timedelta(minutes=15),
        end=timedelta(minutes=45),
    )

    result = solve(candidates, grid, passengers=[movement])

    assert "C_AB" not in selected_ids(result)
    assert result.scheduled_task_count == 2


def test_solver_selects_singleton_alternatives_when_group_has_no_gap(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=3, reserved_slots=3),
        make_candidate("C_B", ("B",), start_slot=9, end_slot=12, reserved_slots=3),
        make_candidate("C_AB", ("A", "B"), start_slot=0, end_slot=12, reserved_slots=6),
    ]
    movement = freight(
        "F1",
        start=timedelta(minutes=15),
        end=timedelta(minutes=45),
    )

    result = solve(candidates, grid, freight_records=[movement])

    assert selected_ids(result) == {"C_A", "C_B"}
    assert result.selected_block_count == 2


def test_maintenance_same_section_no_overlap_still_applies(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12, reserved_slots=6),
        make_candidate("C_B", ("B",), end_slot=12, reserved_slots=6),
    ]

    result = solve(candidates, grid)
    intervals = sorted(
        (selected.start_slot, selected.end_slot)
        for selected in result.selected_candidates
    )

    assert result.selected_block_count == 2
    assert intervals[0][1] <= intervals[1][0]


def test_different_section_maintenance_can_remain_simultaneous(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_B", end_slot=6),
    ]

    result = solve(candidates, grid)

    assert {
        (selected.start_slot, selected.end_slot)
        for selected in result.selected_candidates
    } == {(0, 6)}


def test_maintenance_task_exclusivity_still_applies(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_AB", ("A", "B"), section_id="SEC_B"),
    ]

    result = solve(candidates, grid)

    assert sum("A" in item.task_ids for item in result.selected_candidates) == 1


def test_non_train_movement_passenger_input_is_rejected(
    grid: SolverTimeGrid,
) -> None:
    with pytest.raises(TypeError, match=r"train_movements\[0\]"):
        solve_traffic_protected_schedule(
            [],
            grid,
            horizon(),
            train_movements=[object()],  # type: ignore[list-item]
        )


def test_non_freight_forecast_input_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"freight_forecasts\[0\]"):
        solve_traffic_protected_schedule(
            [],
            grid,
            horizon(),
            freight_forecasts=[object()],  # type: ignore[list-item]
        )


@pytest.mark.parametrize("collection_name", ["train_movements", "freight_forecasts"])
def test_invalid_traffic_collection_is_rejected(
    grid: SolverTimeGrid,
    collection_name: str,
) -> None:
    arguments = {collection_name: object()}

    with pytest.raises(TypeError, match="must be a sequence"):
        solve_traffic_protected_schedule(
            [],
            grid,
            horizon(),
            **arguments,  # type: ignore[arg-type]
        )


def test_invalid_time_grid_is_rejected() -> None:
    with pytest.raises(TypeError, match="SolverTimeGrid"):
        solve_traffic_protected_schedule(
            [],
            object(),  # type: ignore[arg-type]
            horizon(),
        )


def test_naive_horizon_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(ValueError, match="timezone-aware"):
        solve_traffic_protected_schedule([], grid, datetime(2026, 9, 2))


@pytest.mark.parametrize(
    "horizon_end",
    [ORIGIN, ORIGIN - timedelta(seconds=1)],
)
def test_horizon_not_after_origin_is_rejected(
    grid: SolverTimeGrid,
    horizon_end: datetime,
) -> None:
    with pytest.raises(ValueError, match="strictly after"):
        solve_traffic_protected_schedule([], grid, horizon_end)


def test_reversing_passenger_order_preserves_result(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=4)
    movements = [
        passenger("P2", start=timedelta(minutes=50), end=timedelta(minutes=70)),
        passenger("P1", start=timedelta(minutes=10), end=timedelta(minutes=30)),
    ]

    forward = solve([candidate], grid, passengers=movements)
    reverse = solve([candidate], grid, passengers=list(reversed(movements)))

    assert forward.solver_status is reverse.solver_status
    assert forward.scheduled_task_count == reverse.scheduled_task_count
    assert forward.selected_block_count == reverse.selected_block_count
    assert selected_ids(forward) == selected_ids(reverse)
    assert_avoids(forward, movements, grid)
    assert_avoids(reverse, movements, grid)


def test_reversing_freight_order_preserves_result(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), end_slot=24, reserved_slots=4)
    movements = [
        freight("F2", start=timedelta(minutes=50), end=timedelta(minutes=70)),
        freight("F1", start=timedelta(minutes=10), end=timedelta(minutes=30)),
    ]

    forward = solve([candidate], grid, freight_records=movements)
    reverse = solve([candidate], grid, freight_records=list(reversed(movements)))

    assert forward.solver_status is reverse.solver_status
    assert forward.scheduled_task_count == reverse.scheduled_task_count
    assert forward.selected_block_count == reverse.selected_block_count
    assert selected_ids(forward) == selected_ids(reverse)
    assert_avoids(forward, movements, grid)
    assert_avoids(reverse, movements, grid)


def test_mixed_traffic_order_does_not_change_optimum_counts(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_B", ("B",), section_id="SEC_B"),
    ]
    passengers = [
        passenger("P2", section_id="SEC_A", start=timedelta(minutes=60), end=timedelta(minutes=70)),
        passenger("P1", section_id="SEC_A", start=timedelta(minutes=10), end=timedelta(minutes=20)),
    ]
    freight_records = [
        freight("F2", section_id="SEC_B", start=timedelta(minutes=60), end=timedelta(minutes=70)),
        freight("F1", section_id="SEC_B", start=timedelta(minutes=10), end=timedelta(minutes=20)),
    ]

    forward = solve(
        candidates,
        grid,
        passengers=passengers,
        freight_records=freight_records,
    )
    reverse = solve(
        candidates,
        grid,
        passengers=list(reversed(passengers)),
        freight_records=list(reversed(freight_records)),
    )

    assert forward.scheduled_task_count == reverse.scheduled_task_count
    assert forward.selected_block_count == reverse.selected_block_count


def test_result_remains_basic_schedule_result(grid: SolverTimeGrid) -> None:
    result = solve([make_candidate("C_A", ("A",))], grid)

    assert isinstance(result, BasicScheduleResult)


def test_scheduled_task_count_is_correct(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_ABC", ("A", "B", "C"))

    result = solve([candidate], grid)

    assert result.scheduled_task_count == 3


def test_selected_block_count_is_correct(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_B", ("B",), section_id="SEC_B"),
    ]

    result = solve(candidates, grid)

    assert result.selected_block_count == len(result.selected_candidates) == 2


def test_selected_result_ordering_remains_deterministic(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_B", ("B",), section_id="SEC_B", end_slot=6),
        make_candidate("C_Z", ("Z",), section_id="SEC_A", start_slot=6, end_slot=12),
        make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6),
    ]
    movements = [passenger("P1", section_id="SEC_C")]

    forward = solve(candidates, grid, passengers=movements)
    reverse = solve(list(reversed(candidates)), grid, passengers=movements)

    assert forward == reverse
    assert [item.candidate_id for item in forward.selected_candidates] == [
        "C_A",
        "C_Z",
        "C_B",
    ]


def test_no_selected_maintenance_overlaps_same_section_passenger(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_B", ("B",), section_id="SEC_B"),
    ]
    movements = [
        passenger("P1", section_id="SEC_A", start=timedelta(minutes=20), end=timedelta(minutes=50)),
        passenger("P2", section_id="SEC_B", start=timedelta(minutes=60), end=timedelta(minutes=80)),
    ]

    result = solve(candidates, grid, passengers=movements)

    assert_avoids(result, movements, grid)


def test_no_selected_maintenance_overlaps_same_section_freight(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_B", ("B",), section_id="SEC_B"),
    ]
    movements = [
        freight("F1", section_id="SEC_A", start=timedelta(minutes=20), end=timedelta(minutes=50)),
        freight("F2", section_id="SEC_B", start=timedelta(minutes=60), end=timedelta(minutes=80)),
    ]

    result = solve(candidates, grid, freight_records=movements)

    assert_avoids(result, movements, grid)


def test_other_section_traffic_never_creates_false_conflict(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6)
    movements = [
        passenger("P1", section_id="SEC_B"),
        freight("F1", section_id="SEC_C"),
    ]

    result = solve(
        [candidate],
        grid,
        passengers=[movements[0]],
        freight_records=[movements[1]],
    )

    assert selected_ids(result) == {"C_A"}


def test_repeated_train_id_across_sections_is_allowed(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), section_id="SEC_C", end_slot=6)
    movements = [
        passenger("P1", section_id="SEC_A"),
        passenger("P1", section_id="SEC_B"),
    ]

    result = solve([candidate], grid, passengers=movements)

    assert selected_ids(result) == {"C_A"}
