from dataclasses import FrozenInstanceError
from datetime import datetime, timedelta, timezone

import pytest

from optimizer.grouping import (
    ShadowBlockCandidate,
    generate_shadow_block_candidates,
)
from optimizer.schemas import PlanningTask
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    department: str = "ENGG",
    start_minute: int = 60,
    end_minute: int = 300,
    predicted_duration_min: int = 60,
    overrun_probability: float = 0,
    requested_duration_min: int = 60,
    power_block_required: bool = False,
    tower_wagon_required: bool = False,
    disconnection_required: bool = False,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department=department,
        work_type="maintenance",
        priority_score=50,
        failure_risk=0.2,
        requested_duration_min=requested_duration_min,
        predicted_duration_min=predicted_duration_min,
        overrun_probability=overrun_probability,
        earliest_start=ORIGIN + timedelta(minutes=start_minute),
        latest_finish=ORIGIN + timedelta(minutes=end_minute),
        power_block_required=power_block_required,
        tower_wagon_required=tower_wagon_required,
        disconnection_required=disconnection_required,
    )


def candidate_for_tasks(
    candidates: tuple[ShadowBlockCandidate, ...],
    *task_ids: str,
) -> ShadowBlockCandidate:
    canonical_ids = tuple(sorted(task_ids))
    return next(
        candidate for candidate in candidates if candidate.task_ids == canonical_ids
    )


def grouped_candidates(
    candidates: tuple[ShadowBlockCandidate, ...],
) -> tuple[ShadowBlockCandidate, ...]:
    return tuple(candidate for candidate in candidates if len(candidate.task_ids) > 1)


def singleton_candidates(
    candidates: tuple[ShadowBlockCandidate, ...],
) -> tuple[ShadowBlockCandidate, ...]:
    return tuple(candidate for candidate in candidates if len(candidate.task_ids) == 1)


def test_empty_task_list_returns_empty_tuple(grid: SolverTimeGrid) -> None:
    assert generate_shadow_block_candidates([], grid) == ()


def test_one_task_creates_exactly_one_singleton(grid: SolverTimeGrid) -> None:
    candidates = generate_shadow_block_candidates([make_task("TASK_A")], grid)

    assert len(candidates) == 1
    assert candidates[0].task_ids == ("TASK_A",)


def test_candidate_and_collections_are_immutable(grid: SolverTimeGrid) -> None:
    candidate = generate_shadow_block_candidates([make_task("TASK_A")], grid)[0]

    assert isinstance(candidate.task_ids, tuple)
    assert isinstance(candidate.departments, tuple)
    assert isinstance(candidate.block_types, tuple)
    with pytest.raises(FrozenInstanceError):
        candidate.window_feasible = False  # type: ignore[misc]


def test_different_sections_create_only_singletons(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", section_id="SEC_A", department="ENGG"),
        make_task("TASK_B", section_id="SEC_B", department="SIG"),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert len(candidates) == 2
    assert grouped_candidates(candidates) == ()


def test_compatible_pair_adds_grouped_candidate(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG"),
        make_task("TASK_B", department="SIG", start_minute=120),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert len(singleton_candidates(candidates)) == 2
    assert len(grouped_candidates(candidates)) == 1


def test_non_overlapping_pair_keeps_only_singletons(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG", start_minute=60, end_minute=120),
        make_task("TASK_B", department="SIG", start_minute=300, end_minute=360),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert len(candidates) == 2
    assert grouped_candidates(candidates) == ()


def test_same_department_pair_keeps_only_singletons(grid: SolverTimeGrid) -> None:
    tasks = [make_task("TASK_A"), make_task("TASK_B")]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert len(candidates) == 2
    assert grouped_candidates(candidates) == ()


def test_three_compatible_departments_create_all_pairs_and_triple(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG"),
        make_task("TASK_B", department="SIG"),
        make_task("TASK_C", department="TRD"),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert len(singleton_candidates(candidates)) == 3
    pairs = [candidate for candidate in candidates if len(candidate.task_ids) == 2]
    triples = [candidate for candidate in candidates if len(candidate.task_ids) == 3]
    assert len(pairs) == 3
    assert len(triples) == 1


def test_triple_with_insufficient_common_capacity_is_not_emitted(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task(
            "TASK_A",
            department="ENGG",
            start_minute=0,
            end_minute=60,
            predicted_duration_min=20,
        ),
        make_task(
            "TASK_B",
            department="SIG",
            start_minute=0,
            end_minute=60,
            predicted_duration_min=20,
        ),
        make_task(
            "TASK_C",
            department="TRD",
            start_minute=50,
            end_minute=120,
            predicted_duration_min=20,
        ),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert not any(len(candidate.task_ids) == 3 for candidate in candidates)


def test_valid_pair_remains_when_triple_is_invalid(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task(
            "TASK_A",
            department="ENGG",
            start_minute=0,
            end_minute=60,
            predicted_duration_min=20,
        ),
        make_task(
            "TASK_B",
            department="SIG",
            start_minute=0,
            end_minute=60,
            predicted_duration_min=20,
        ),
        make_task(
            "TASK_C",
            department="TRD",
            start_minute=50,
            end_minute=120,
            predicted_duration_min=20,
        ),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert candidate_for_tasks(candidates, "TASK_A", "TASK_B").window_feasible is True


def test_group_size_never_exceeds_three(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="D1"),
        make_task("TASK_B", department="D2"),
        make_task("TASK_C", department="D3"),
        make_task("TASK_D", department="D4"),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert max(len(candidate.task_ids) for candidate in candidates) == 3
    assert len(candidates) == 14


def test_group_window_uses_latest_start_and_earliest_finish(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG", start_minute=60, end_minute=240),
        make_task("TASK_B", department="SIG", start_minute=120, end_minute=300),
    ]

    candidate = candidate_for_tasks(
        generate_shadow_block_candidates(tasks, grid),
        "TASK_A",
        "TASK_B",
    )

    assert candidate.earliest_start == ORIGIN + timedelta(minutes=120)
    assert candidate.latest_finish == ORIGIN + timedelta(minutes=240)


def test_group_window_uses_inward_grid_rounding(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task(
            "TASK_A",
            department="ENGG",
            start_minute=2,
            end_minute=70,
            predicted_duration_min=5,
        ),
        make_task(
            "TASK_B",
            department="SIG",
            start_minute=4,
            end_minute=63,
            predicted_duration_min=5,
        ),
    ]

    candidate = candidate_for_tasks(
        generate_shadow_block_candidates(tasks, grid),
        "TASK_A",
        "TASK_B",
    )

    assert candidate.window_start_slot == 1
    assert candidate.window_end_slot == 12


def test_group_duration_is_longest_reservation_not_sum(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG", predicted_duration_min=100),
        make_task("TASK_B", department="SIG", predicted_duration_min=132),
    ]

    candidate = candidate_for_tasks(
        generate_shadow_block_candidates(tasks, grid),
        "TASK_A",
        "TASK_B",
    )

    assert candidate.reserved_slots == 27
    assert candidate.reserved_duration_min == 135
    assert candidate.reserved_slots != 20 + 27


def test_custom_grid_changes_group_feasibility() -> None:
    tasks = [
        make_task(
            "TASK_A",
            department="ENGG",
            start_minute=0,
            end_minute=29,
            predicted_duration_min=20,
        ),
        make_task(
            "TASK_B",
            department="SIG",
            start_minute=0,
            end_minute=29,
            predicted_duration_min=20,
        ),
    ]

    five_minute = generate_shadow_block_candidates(
        tasks,
        SolverTimeGrid(origin=ORIGIN, step_minutes=5),
    )
    fifteen_minute = generate_shadow_block_candidates(
        tasks,
        SolverTimeGrid(origin=ORIGIN, step_minutes=15),
    )

    assert len(grouped_candidates(five_minute)) == 1
    assert grouped_candidates(fifteen_minute) == ()


def test_sub_grid_raw_overlap_does_not_emit_group(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task(
            "TASK_A",
            department="ENGG",
            start_minute=0,
            end_minute=9,
            predicted_duration_min=1,
        ),
        make_task(
            "TASK_B",
            department="SIG",
            start_minute=2,
            end_minute=9,
            predicted_duration_min=1,
        ),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert grouped_candidates(candidates) == ()


def test_every_task_gets_exactly_one_singleton(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="D1"),
        make_task("TASK_B", department="D2"),
        make_task("TASK_C", department="D3"),
        make_task("TASK_D", department="D4"),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)
    singletons = singleton_candidates(candidates)

    assert len(singletons) == len(tasks)
    assert {candidate.task_ids[0] for candidate in singletons} == {
        task.task_id for task in tasks
    }


def test_infeasible_singleton_is_retained_and_marked(grid: SolverTimeGrid) -> None:
    task = make_task(
        "TASK_A",
        start_minute=2,
        end_minute=9,
        predicted_duration_min=10,
    )

    candidates = generate_shadow_block_candidates([task], grid)

    assert len(candidates) == 1
    assert candidates[0].window_feasible is False
    assert candidates[0].reserved_slots == 2


def test_normal_singleton_is_window_feasible(grid: SolverTimeGrid) -> None:
    candidate = generate_shadow_block_candidates([make_task("TASK_A")], grid)[0]

    assert candidate.window_feasible is True


@pytest.mark.parametrize(
    ("flags", "expected_block_types"),
    [
        ({}, ("TRAFFIC",)),
        ({"power_block_required": True}, ("TRAFFIC", "POWER")),
        (
            {"disconnection_required": True},
            ("TRAFFIC", "DISCONNECTION"),
        ),
        (
            {"tower_wagon_required": True},
            ("TRAFFIC", "POWER", "DISCONNECTION"),
        ),
    ],
)
def test_singleton_block_type_derivation(
    grid: SolverTimeGrid,
    flags: dict[str, bool],
    expected_block_types: tuple[str, ...],
) -> None:
    candidate = generate_shadow_block_candidates(
        [make_task("TASK_A", **flags)],
        grid,
    )[0]

    assert candidate.block_types == expected_block_types


def test_grouped_block_types_aggregate_in_canonical_order(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG", power_block_required=True),
        make_task("TASK_B", department="SIG", disconnection_required=True),
    ]

    candidate = candidate_for_tasks(
        generate_shadow_block_candidates(tasks, grid),
        "TASK_A",
        "TASK_B",
    )

    assert candidate.block_types == ("TRAFFIC", "POWER", "DISCONNECTION")


def test_reversed_input_order_produces_identical_output(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task("TASK_C", department="TRD"),
        make_task("TASK_A", department="ENGG"),
        make_task("TASK_B", department="SIG"),
    ]

    forward = generate_shadow_block_candidates(tasks, grid)
    reverse = generate_shadow_block_candidates(list(reversed(tasks)), grid)

    assert forward == reverse


def test_task_and_department_order_follow_canonical_task_ids(
    grid: SolverTimeGrid,
) -> None:
    tasks = [
        make_task("TASK_Z", department="ENGG"),
        make_task("TASK_A", department="TRD"),
    ]

    candidate = candidate_for_tasks(
        generate_shadow_block_candidates(tasks, grid),
        "TASK_A",
        "TASK_Z",
    )

    assert candidate.task_ids == ("TASK_A", "TASK_Z")
    assert candidate.departments == ("TRD", "ENGG")


def test_candidate_ids_are_stable_and_collision_safe(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK__B", section_id="SEC", department="ENGG"),
        make_task("TASK_B", section_id="SEC__X", department="SIG"),
    ]

    first = generate_shadow_block_candidates(tasks, grid)
    second = generate_shadow_block_candidates(tuple(reversed(tasks)), grid)

    assert tuple(candidate.candidate_id for candidate in first) == tuple(
        candidate.candidate_id for candidate in second
    )
    assert len({candidate.candidate_id for candidate in first}) == len(first)


def test_candidate_output_order_is_canonical(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_C", section_id="SEC_B", department="TRD"),
        make_task("TASK_B", section_id="SEC_A", department="SIG"),
        make_task("TASK_A", section_id="SEC_A", department="ENGG"),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)
    sort_keys = [
        (candidate.section_id, len(candidate.task_ids), candidate.task_ids)
        for candidate in candidates
    ]

    assert sort_keys == sorted(sort_keys)


def test_duplicate_task_id_is_rejected(grid: SolverTimeGrid) -> None:
    tasks = [make_task("TASK_A"), make_task("TASK_A", department="SIG")]

    with pytest.raises(ValueError):
        generate_shadow_block_candidates(tasks, grid)


def test_invalid_time_grid_is_rejected() -> None:
    with pytest.raises(TypeError):
        generate_shadow_block_candidates([], None)  # type: ignore[arg-type]


def test_non_task_object_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError):
        generate_shadow_block_candidates([object()], grid)  # type: ignore[list-item]


def test_list_and_tuple_inputs_produce_same_output(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG"),
        make_task("TASK_B", department="SIG"),
    ]

    assert generate_shadow_block_candidates(tasks, grid) == (
        generate_shadow_block_candidates(tuple(tasks), grid)
    )


def test_cp3_132_probability_reservation_is_used(grid: SolverTimeGrid) -> None:
    candidate = generate_shadow_block_candidates(
        [
            make_task(
                "TASK_A",
                predicted_duration_min=132,
                overrun_probability=0.18,
            )
        ],
        grid,
    )[0]

    assert candidate.reserved_slots == 29
    assert candidate.reserved_duration_min == 145


def test_group_uses_longest_cp3_reservation(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG", predicted_duration_min=60),
        make_task(
            "TASK_B",
            department="SIG",
            predicted_duration_min=132,
            overrun_probability=0.18,
        ),
    ]

    candidate = candidate_for_tasks(
        generate_shadow_block_candidates(tasks, grid),
        "TASK_A",
        "TASK_B",
    )

    assert candidate.reserved_slots == 29
    assert candidate.reserved_duration_min == 145


def test_zero_overrun_still_rounds_to_grid(grid: SolverTimeGrid) -> None:
    candidate = generate_shadow_block_candidates(
        [make_task("TASK_A", predicted_duration_min=132)],
        grid,
    )[0]

    assert candidate.reserved_slots == 27
    assert candidate.reserved_duration_min == 135


def test_requested_duration_does_not_affect_reservation(grid: SolverTimeGrid) -> None:
    short_request = generate_shadow_block_candidates(
        [make_task("TASK_A", requested_duration_min=1, predicted_duration_min=60)],
        grid,
    )[0]
    long_request = generate_shadow_block_candidates(
        [make_task("TASK_A", requested_duration_min=600, predicted_duration_min=60)],
        grid,
    )[0]

    assert short_request.reserved_slots == long_request.reserved_slots == 12


def test_department_comparison_uses_exact_strings(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG"),
        make_task("TASK_B", department="ENGINEERING"),
    ]

    candidates = generate_shadow_block_candidates(tasks, grid)

    assert len(grouped_candidates(candidates)) == 1


def test_repeated_exact_department_blocks_grouping(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", department="ENGG"),
        make_task("TASK_B", department="ENGG"),
    ]

    assert grouped_candidates(generate_shadow_block_candidates(tasks, grid)) == ()


def test_candidate_invariants(grid: SolverTimeGrid) -> None:
    tasks = [
        make_task("TASK_A", section_id="SEC_A", department="D1"),
        make_task("TASK_B", section_id="SEC_A", department="D2"),
        make_task("TASK_C", section_id="SEC_A", department="D3"),
        make_task("TASK_D", section_id="SEC_B", department="D1"),
    ]
    task_by_id = {task.task_id: task for task in tasks}

    candidates = generate_shadow_block_candidates(tasks, grid)
    singletons = singleton_candidates(candidates)
    groups = grouped_candidates(candidates)

    assert len(singletons) == len(tasks)
    assert {candidate.task_ids[0] for candidate in singletons} == set(task_by_id)
    assert len({candidate.candidate_id for candidate in candidates}) == len(candidates)
    assert all(len(candidate.task_ids) == 1 for candidate in singletons)
    assert all(2 <= len(candidate.task_ids) <= 3 for candidate in groups)
    assert all(candidate.window_feasible for candidate in groups)
    assert all(
        candidate.window_end_slot - candidate.window_start_slot
        >= candidate.reserved_slots
        for candidate in groups
    )
    assert all(
        len(candidate.departments) == len(set(candidate.departments))
        for candidate in groups
    )
    assert all(
        {task_by_id[task_id].section_id for task_id in candidate.task_ids}
        == {candidate.section_id}
        for candidate in groups
    )
