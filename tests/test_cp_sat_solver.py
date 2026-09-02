from dataclasses import FrozenInstanceError, replace
from datetime import datetime, timedelta, timezone

import pytest
from ortools.sat.python import cp_model

from optimizer.cp_sat_solver import (
    BasicScheduleResult,
    BasicScheduledCandidate,
    map_cp_sat_status,
    solve_basic_schedule,
)
from optimizer.grouping import (
    ShadowBlockCandidate,
    generate_shadow_block_candidates,
)
from optimizer.schemas import PlanningTask, SolverStatus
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
    reserved_slots: int = 12,
    window_feasible: bool = True,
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
        window_feasible=window_feasible,
    )


def make_task(
    task_id: str,
    *,
    priority_score: float = 50,
    failure_risk: float = 0.5,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id="SEC_X",
        department="ENGG",
        work_type="maintenance",
        priority_score=priority_score,
        failure_risk=failure_risk,
        requested_duration_min=60,
        predicted_duration_min=60,
        overrun_probability=0,
        earliest_start=ORIGIN,
        latest_finish=ORIGIN + timedelta(minutes=60),
    )


def selected_ids(result: BasicScheduleResult) -> set[str]:
    return {candidate.candidate_id for candidate in result.selected_candidates}


def selected_task_ids(result: BasicScheduleResult) -> list[str]:
    return [
        task_id
        for candidate in result.selected_candidates
        for task_id in candidate.task_ids
    ]


def assert_no_same_section_overlap(result: BasicScheduleResult) -> None:
    for index, left in enumerate(result.selected_candidates):
        for right in result.selected_candidates[index + 1 :]:
            if left.section_id == right.section_id:
                assert left.end_slot <= right.start_slot or right.end_slot <= left.start_slot


def test_empty_candidate_list_returns_optimal_empty_result(
    grid: SolverTimeGrid,
) -> None:
    result = solve_basic_schedule([], grid, horizon())

    assert result == BasicScheduleResult(SolverStatus.OPTIMAL, (), 0, 0)


def test_single_feasible_candidate_is_selected(grid: SolverTimeGrid) -> None:
    result = solve_basic_schedule(
        [make_candidate("C_A", ("A",))], grid, horizon()
    )

    assert selected_ids(result) == {"C_A"}


def test_single_candidate_stays_inside_its_window(grid: SolverTimeGrid) -> None:
    result = solve_basic_schedule(
        [make_candidate("C_A", ("A",), start_slot=3, end_slot=20)],
        grid,
        horizon(),
    )
    selected = result.selected_candidates[0]

    assert selected.start_slot >= 3
    assert selected.end_slot <= 20


def test_selected_duration_matches_reserved_slots(grid: SolverTimeGrid) -> None:
    result = solve_basic_schedule(
        [make_candidate("C_A", ("A",), reserved_slots=7)], grid, horizon()
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot - selected.start_slot == 7


def test_selected_result_preserves_candidate_fields(grid: SolverTimeGrid) -> None:
    candidate = make_candidate(
        "C_AB",
        ("A", "B"),
        section_id="SEC_A",
        reserved_slots=6,
        block_types=("TRAFFIC", "POWER"),
    )

    selected = solve_basic_schedule([candidate], grid, horizon()).selected_candidates[0]

    assert selected.candidate_id == candidate.candidate_id
    assert selected.section_id == candidate.section_id
    assert selected.task_ids == candidate.task_ids
    assert selected.reserved_slots == candidate.reserved_slots
    assert selected.reserved_duration_min == candidate.reserved_duration_min
    assert selected.block_types == candidate.block_types


def test_window_infeasible_candidate_is_not_selectable(grid: SolverTimeGrid) -> None:
    candidate = make_candidate("C_A", ("A",), window_feasible=False)

    result = solve_basic_schedule([candidate], grid, horizon())

    assert result == BasicScheduleResult(SolverStatus.OPTIMAL, (), 0, 0)


def test_candidate_too_small_after_horizon_clipping_is_not_selectable(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=20, end_slot=40, reserved_slots=8
    )

    result = solve_basic_schedule([candidate], grid, horizon(24))

    assert result.selected_candidates == ()


def test_all_unselectable_candidates_return_optimal_empty_result(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), window_feasible=False),
        make_candidate("C_B", ("B",), start_slot=23, end_slot=40, reserved_slots=2),
    ]

    result = solve_basic_schedule(candidates, grid, horizon(24))

    assert result == BasicScheduleResult(SolverStatus.OPTIMAL, (), 0, 0)


def test_singleton_and_group_sharing_a_task_cannot_both_be_selected(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12),
        make_candidate("C_AB", ("A", "B"), end_slot=12),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert len(selected_ids(result) & {"C_A", "C_AB"}) == 1


def test_no_task_occurs_in_multiple_selected_candidates(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=6, reserved_slots=6),
        make_candidate("C_B", ("B",), start_slot=6, end_slot=12, reserved_slots=6),
        make_candidate("C_AB", ("A", "B"), start_slot=0, end_slot=12),
    ]

    tasks = selected_task_ids(solve_basic_schedule(candidates, grid, horizon()))

    assert len(tasks) == len(set(tasks))


def test_task_exclusivity_spans_many_candidate_alternatives(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",)),
        make_candidate("C_AB", ("A", "B")),
        make_candidate("C_AC", ("A", "C")),
        make_candidate("C_ABC", ("A", "B", "C")),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert sum("A" in item.task_ids for item in result.selected_candidates) <= 1


def test_pair_is_preferred_over_two_singletons_for_equal_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=1, reserved_slots=1),
        make_candidate("C_B", ("B",), start_slot=1, end_slot=2, reserved_slots=1),
        make_candidate("C_AB", ("A", "B"), start_slot=0, end_slot=2, reserved_slots=2),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert selected_ids(result) == {"C_AB"}


def test_triple_is_preferred_over_three_singletons_for_equal_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=1, reserved_slots=1),
        make_candidate("C_B", ("B",), start_slot=1, end_slot=2, reserved_slots=1),
        make_candidate("C_C", ("C",), start_slot=2, end_slot=3, reserved_slots=1),
        make_candidate("C_ABC", ("A", "B", "C"), start_slot=0, end_slot=3, reserved_slots=3),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert selected_ids(result) == {"C_ABC"}


def test_group_is_not_forced_when_it_reduces_total_task_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=1, reserved_slots=1),
        make_candidate("C_B", ("B",), start_slot=1, end_slot=2, reserved_slots=1),
        make_candidate("C_C", ("C",), start_slot=2, end_slot=3, reserved_slots=1),
        make_candidate("C_AB", ("A", "B"), start_slot=1, end_slot=3, reserved_slots=2),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert selected_ids(result) == {"C_A", "C_B", "C_C"}


def test_same_section_selected_intervals_do_not_overlap(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=18),
        make_candidate("C_B", ("B",), start_slot=6, end_slot=24),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 2
    assert_no_same_section_overlap(result)


def test_touching_half_open_intervals_are_allowed(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=12),
        make_candidate("C_B", ("B",), start_slot=12, end_slot=24),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    intervals = sorted(
        (candidate.start_slot, candidate.end_slot)
        for candidate in result.selected_candidates
    )
    assert intervals == [(0, 12), (12, 24)]


def test_different_sections_can_overlap(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=12),
        make_candidate("C_B", ("B",), section_id="SEC_B", end_slot=12),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 2
    assert {(item.start_slot, item.end_slot) for item in result.selected_candidates} == {
        (0, 12)
    }


def test_same_section_tasks_schedule_sequentially_when_capacity_allows(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=18),
        make_candidate("C_B", ("B",), start_slot=6, end_slot=24),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.selected_block_count == 2
    assert_no_same_section_overlap(result)


def test_insufficient_same_section_capacity_leaves_one_task_unscheduled(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12),
        make_candidate("C_B", ("B",), end_slot=12),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 1


def test_candidate_beginning_before_origin_is_clipped_to_zero(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=-6, end_slot=6, reserved_slots=6
    )

    selected = solve_basic_schedule([candidate], grid, horizon()).selected_candidates[0]

    assert (selected.start_slot, selected.end_slot) == (0, 6)


def test_candidate_ending_after_horizon_is_clipped_to_horizon(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=12, end_slot=40, reserved_slots=12
    )

    selected = solve_basic_schedule([candidate], grid, horizon(24)).selected_candidates[0]

    assert (selected.start_slot, selected.end_slot) == (12, 24)


def test_candidate_remaining_large_enough_after_clipping_is_selected(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=-6, end_slot=8, reserved_slots=8
    )

    result = solve_basic_schedule([candidate], grid, horizon())

    assert selected_ids(result) == {"C_A"}


def test_candidate_becoming_too_short_after_clipping_is_not_selected(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=20, end_slot=40, reserved_slots=5
    )

    result = solve_basic_schedule([candidate], grid, horizon(24))

    assert result.selected_candidates == ()


def test_exact_seven_day_horizon_allows_slot_2015(grid: SolverTimeGrid) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=2015, end_slot=2016, reserved_slots=1
    )

    result = solve_basic_schedule([candidate], grid, ORIGIN + timedelta(days=7))

    assert result.selected_candidates[0].end_slot == 2016


def test_235959_horizon_excludes_incomplete_final_slot(grid: SolverTimeGrid) -> None:
    candidate = make_candidate(
        "C_A", ("A",), start_slot=2015, end_slot=2016, reserved_slots=1
    )

    result = solve_basic_schedule(
        [candidate], grid, ORIGIN + timedelta(days=7) - timedelta(seconds=1)
    )

    assert result.selected_candidates == ()


def test_one_extra_task_beats_saving_three_blocks(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=1, reserved_slots=1),
        make_candidate("C_B", ("B",), start_slot=1, end_slot=2, reserved_slots=1),
        make_candidate("C_C", ("C",), start_slot=2, end_slot=3, reserved_slots=1),
        make_candidate("C_D", ("D",), start_slot=3, end_slot=4, reserved_slots=1),
        make_candidate("C_ABC", ("A", "B", "C"), start_slot=0, end_slot=4, reserved_slots=4),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 4
    assert selected_ids(result) == {"C_A", "C_B", "C_C", "C_D"}


def test_equal_task_coverage_prefers_fewer_blocks(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=1, reserved_slots=1),
        make_candidate("C_B", ("B",), start_slot=1, end_slot=2, reserved_slots=1),
        make_candidate("C_AB", ("A", "B"), start_slot=0, end_slot=2, reserved_slots=2),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 2
    assert result.selected_block_count == 1


def test_priority_score_does_not_affect_selection(grid: SolverTimeGrid) -> None:
    low_a = generate_shadow_block_candidates(
        [make_task("A", priority_score=1), make_task("B", priority_score=99)], grid
    )
    high_a = generate_shadow_block_candidates(
        [make_task("A", priority_score=99), make_task("B", priority_score=1)], grid
    )

    low_a_result = solve_basic_schedule(low_a, grid, horizon(12))
    high_a_result = solve_basic_schedule(high_a, grid, horizon(12))

    assert selected_ids(low_a_result) == selected_ids(high_a_result)


def test_failure_risk_does_not_affect_selection(grid: SolverTimeGrid) -> None:
    low_a = generate_shadow_block_candidates(
        [make_task("A", failure_risk=0), make_task("B", failure_risk=1)], grid
    )
    high_a = generate_shadow_block_candidates(
        [make_task("A", failure_risk=1), make_task("B", failure_risk=0)], grid
    )

    low_a_result = solve_basic_schedule(low_a, grid, horizon(12))
    high_a_result = solve_basic_schedule(high_a, grid, horizon(12))

    assert selected_ids(low_a_result) == selected_ids(high_a_result)


def test_duplicate_candidate_id_is_rejected(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("DUP", ("A",)),
        make_candidate("DUP", ("B",)),
    ]

    with pytest.raises(ValueError, match="candidate IDs must be unique"):
        solve_basic_schedule(candidates, grid, horizon())


def test_non_candidate_input_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"candidates\[0\]"):
        solve_basic_schedule([object()], grid, horizon())  # type: ignore[list-item]


def test_invalid_time_grid_is_rejected() -> None:
    with pytest.raises(TypeError, match="SolverTimeGrid"):
        solve_basic_schedule([], object(), horizon())  # type: ignore[arg-type]


def test_naive_horizon_end_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(ValueError, match="timezone-aware"):
        solve_basic_schedule([], grid, datetime(2026, 9, 2))


def test_horizon_end_equal_to_origin_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(ValueError, match="strictly after"):
        solve_basic_schedule([], grid, ORIGIN)


def test_horizon_end_before_origin_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(ValueError, match="strictly after"):
        solve_basic_schedule([], grid, ORIGIN - timedelta(seconds=1))


def test_zero_reserved_slots_candidate_is_rejected(grid: SolverTimeGrid) -> None:
    candidate = replace(
        make_candidate("C_A", ("A",)),
        reserved_slots=0,
        reserved_duration_min=0,
    )

    with pytest.raises(ValueError, match="reserved_slots must be positive"):
        solve_basic_schedule([candidate], grid, horizon())


def test_basic_scheduled_candidate_is_immutable() -> None:
    selected = BasicScheduledCandidate(
        "C_A", "SEC_X", ("A",), 0, 1, 1, 5, ("TRAFFIC",)
    )

    with pytest.raises(FrozenInstanceError):
        selected.start_slot = 1  # type: ignore[misc]


def test_basic_schedule_result_is_immutable() -> None:
    result = BasicScheduleResult(SolverStatus.OPTIMAL, (), 0, 0)

    with pytest.raises(FrozenInstanceError):
        result.selected_block_count = 1  # type: ignore[misc]


def test_selected_candidates_use_deterministic_canonical_order(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_B", ("B",), section_id="SEC_B", end_slot=6, reserved_slots=6),
        make_candidate("C_Z", ("Z",), section_id="SEC_A", start_slot=6, end_slot=12, reserved_slots=6),
        make_candidate("C_A", ("A",), section_id="SEC_A", end_slot=6, reserved_slots=6),
    ]

    forward = solve_basic_schedule(candidates, grid, horizon())
    reverse = solve_basic_schedule(list(reversed(candidates)), grid, horizon())

    assert forward.selected_candidates == reverse.selected_candidates
    assert [item.candidate_id for item in forward.selected_candidates] == [
        "C_A",
        "C_Z",
        "C_B",
    ]


def test_scheduled_task_count_matches_unique_selected_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidate = make_candidate("C_ABC", ("A", "B", "C"))

    result = solve_basic_schedule([candidate], grid, horizon())

    assert result.scheduled_task_count == 3


def test_selected_block_count_matches_selected_candidates(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_B", ("B",), section_id="SEC_B"),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.selected_block_count == len(result.selected_candidates) == 2


def test_actual_solver_optimal_status_maps_to_contract(grid: SolverTimeGrid) -> None:
    result = solve_basic_schedule(
        [make_candidate("C_A", ("A",))], grid, horizon()
    )

    assert result.solver_status is SolverStatus.OPTIMAL


@pytest.mark.parametrize(
    ("cp_status", "expected"),
    [
        (cp_model.OPTIMAL, SolverStatus.OPTIMAL),
        (cp_model.FEASIBLE, SolverStatus.FEASIBLE),
        (cp_model.INFEASIBLE, SolverStatus.INFEASIBLE),
        (cp_model.MODEL_INVALID, SolverStatus.MODEL_INVALID),
        (cp_model.UNKNOWN, SolverStatus.UNKNOWN),
    ],
)
def test_status_mapping_helper_handles_supported_statuses(
    cp_status: cp_model.CpSolverStatus,
    expected: SolverStatus,
) -> None:
    assert map_cp_sat_status(cp_status) is expected


def test_every_selected_candidate_fits_its_clipped_window(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A", start_slot=-4, end_slot=10, reserved_slots=6),
        make_candidate("C_B", ("B",), section_id="SEC_B", start_slot=16, end_slot=30, reserved_slots=6),
    ]

    result = solve_basic_schedule(candidates, grid, horizon(24))
    source = {candidate.candidate_id: candidate for candidate in candidates}

    for selected in result.selected_candidates:
        candidate = source[selected.candidate_id]
        assert selected.start_slot >= max(candidate.window_start_slot, 0)
        assert selected.end_slot <= min(candidate.window_end_slot, 24)


def test_every_selected_candidate_has_duration_equality(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A", reserved_slots=3),
        make_candidate("C_B", ("B",), section_id="SEC_B", reserved_slots=7),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert all(
        item.end_slot == item.start_slot + item.reserved_slots
        for item in result.selected_candidates
    )


def test_global_selected_task_exclusivity_invariant(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_A"),
        make_candidate("C_AB", ("A", "B"), section_id="SEC_A"),
        make_candidate("C_BC", ("B", "C"), section_id="SEC_B"),
        make_candidate("C_D", ("D",), section_id="SEC_B"),
    ]

    tasks = selected_task_ids(solve_basic_schedule(candidates, grid, horizon()))

    assert len(tasks) == len(set(tasks))


def test_global_same_section_no_overlap_invariant(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("C_A", ("A",), start_slot=0, end_slot=18, reserved_slots=6),
        make_candidate("C_B", ("B",), start_slot=3, end_slot=21, reserved_slots=6),
        make_candidate("C_C", ("C",), start_slot=6, end_slot=24, reserved_slots=6),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 3
    assert_no_same_section_overlap(result)


def test_selected_task_coverage_is_never_negative(grid: SolverTimeGrid) -> None:
    results = [
        solve_basic_schedule([], grid, horizon()),
        solve_basic_schedule([make_candidate("C_A", ("A",))], grid, horizon()),
    ]

    assert all(result.scheduled_task_count >= 0 for result in results)


def test_result_counts_are_consistent_for_group_and_singleton_mix(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_AB", ("A", "B"), section_id="SEC_A"),
        make_candidate("C_C", ("C",), section_id="SEC_B"),
    ]

    result = solve_basic_schedule(candidates, grid, horizon())

    assert result.scheduled_task_count == 3
    assert result.selected_block_count == 2
    assert len(result.selected_candidates) == 2
