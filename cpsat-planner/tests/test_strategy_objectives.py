from datetime import datetime, timedelta, timezone

import pytest

import optimizer.cp_sat_solver as solver_module
from optimizer.cp_sat_solver import ReplanScheduleResult, solve_strategy_schedule
from optimizer.grouping import ShadowBlockCandidate
from optimizer.objectives import (
    OBJECTIVE_SCORE_SCALE,
    balanced_task_score_units,
    candidate_balanced_score_units,
    candidate_critical_score_units,
    critical_task_score_units,
)
from optimizer.schemas import (
    AvailableResource,
    FixedBlock,
    FreightForecast,
    PlanningStrategy,
    PlanningTask,
    SolverStatus,
    TrainMovement,
)
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)
STRATEGIES = tuple(PlanningStrategy)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def at(slot: int) -> datetime:
    return ORIGIN + timedelta(minutes=5 * slot)


def make_task(
    task_id: str,
    *,
    section_id: str = "SEC_X",
    priority: float = 50,
    risk: float = 0.2,
    start_slot: int = 0,
    end_slot: int = 24,
    requested_duration_min: int = 30,
    predicted_duration_min: int = 30,
    tower_wagon_required: bool = False,
) -> PlanningTask:
    return PlanningTask(
        task_id=task_id,
        section_id=section_id,
        department="ENGG",
        work_type="maintenance",
        priority_score=priority,
        failure_risk=risk,
        requested_duration_min=requested_duration_min,
        predicted_duration_min=predicted_duration_min,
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
        reserved_duration_min=reserved_slots * 5,
        block_types=("TRAFFIC",),
        window_feasible=True,
    )


def make_fixed(
    block_id: str = "BLOCK_1",
    *,
    section_id: str = "SEC_X",
    start_slot: int = 6,
    end_slot: int = 12,
    task_ids: tuple[str, ...] = (),
    resource_ids: tuple[str, ...] = (),
) -> FixedBlock:
    return FixedBlock(
        block_id=block_id,
        section_id=section_id,
        start_time=at(start_slot),
        end_time=at(end_slot),
        task_ids=list(task_ids),
        resource_ids=list(resource_ids),
        block_types=["TRAFFIC"],
    )


def wagon(resource_id: str) -> AvailableResource:
    return AvailableResource(
        resource_id=resource_id,
        resource_type="TOWER_WAGON",
        availability_probability=1,
    )


def passenger(
    train_id: str = "P1",
    *,
    section_id: str = "SEC_X",
    start_slot: int = 6,
    end_slot: int = 12,
) -> TrainMovement:
    return TrainMovement(
        train_id=train_id,
        section_id=section_id,
        entry_time=at(start_slot),
        exit_time=at(end_slot),
    )


def freight(
    train_id: str = "F1",
    *,
    section_id: str = "SEC_X",
    start_slot: int = 6,
    end_slot: int = 12,
) -> FreightForecast:
    return FreightForecast(
        train_id=train_id,
        section_id=section_id,
        entry_time=at(start_slot),
        exit_time=at(end_slot),
    )


def solve(
    strategy: PlanningStrategy,
    candidates: list[ShadowBlockCandidate] | tuple[ShadowBlockCandidate, ...],
    tasks: list[PlanningTask] | tuple[PlanningTask, ...],
    grid: SolverTimeGrid,
    *,
    fixed_blocks: list[FixedBlock] | tuple[FixedBlock, ...] = (),
    resources: list[AvailableResource] | tuple[AvailableResource, ...] = (),
    passengers: list[TrainMovement] | tuple[TrainMovement, ...] = (),
    freight_records: list[FreightForecast] | tuple[FreightForecast, ...] = (),
    horizon_slot: int = 24,
) -> ReplanScheduleResult:
    return solve_strategy_schedule(
        candidates,
        tasks,
        grid,
        at(horizon_slot),
        strategy,
        fixed_blocks=fixed_blocks,
        available_resources=resources,
        train_movements=passengers,
        freight_forecasts=freight_records,
    )


def selected_task_ids(result: ReplanScheduleResult) -> set[str]:
    return {
        task_id
        for candidate in result.selected_candidates
        for task_id in candidate.task_ids
    }


def selected_candidate_ids(result: ReplanScheduleResult) -> set[str]:
    return {candidate.candidate_id for candidate in result.selected_candidates}


def intervals_overlap(left: object, right: object) -> bool:
    return (
        left.start_slot < right.end_slot  # type: ignore[attr-defined]
        and right.start_slot < left.end_slot  # type: ignore[attr-defined]
    )


def exclusive_strategy_fixture() -> tuple[list[ShadowBlockCandidate], list[PlanningTask]]:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_B", ("B",), end_slot=6),
    ]
    tasks = [
        make_task("A", priority=90, risk=0, end_slot=6),
        make_task("B", priority=40, risk=0.9, end_slot=6),
    ]
    return candidates, tasks


def test_objective_score_scale_is_fixed() -> None:
    assert OBJECTIVE_SCORE_SCALE == 1000


def test_balanced_priority_ninety_has_correct_units() -> None:
    assert balanced_task_score_units(make_task("A", priority=90)) == 900_000


def test_balanced_uses_ten_times_priority() -> None:
    assert balanced_task_score_units(make_task("A", priority=12.5)) == 125_000


def test_critical_priority_forty_risk_point_nine_has_score_130() -> None:
    assert critical_task_score_units(make_task("B", priority=40, risk=0.9)) == 130_000


def test_decimal_priority_is_deterministic() -> None:
    task = make_task("A", priority=96.4)

    assert balanced_task_score_units(task) == 964_000
    assert len({balanced_task_score_units(task) for _ in range(20)}) == 1


def test_decimal_risk_is_deterministic() -> None:
    task = make_task("A", priority=0, risk=0.84)

    assert critical_task_score_units(task) == 84_000
    assert len({critical_task_score_units(task) for _ in range(20)}) == 1


def test_decimal_half_unit_uses_round_half_up_for_balanced() -> None:
    assert balanced_task_score_units(make_task("A", priority=0.00005)) == 1


def test_decimal_half_unit_uses_round_half_up_for_critical() -> None:
    assert critical_task_score_units(make_task("A", priority=0, risk=0.000005)) == 1


def test_candidate_balanced_score_sums_all_tasks() -> None:
    candidate = make_candidate("C_AB", ("A", "B"))
    tasks = {
        "A": make_task("A", priority=10),
        "B": make_task("B", priority=20),
    }

    assert candidate_balanced_score_units(candidate, tasks) == 300_000


def test_candidate_critical_score_sums_all_tasks() -> None:
    candidate = make_candidate("C_AB", ("A", "B"))
    tasks = {
        "A": make_task("A", priority=10, risk=0.2),
        "B": make_task("B", priority=20, risk=0.3),
    }

    assert candidate_critical_score_units(candidate, tasks) == 80_000


def test_score_helpers_do_not_use_requested_duration() -> None:
    short = make_task("A", priority=25, risk=0.5, requested_duration_min=5)
    long = make_task("B", priority=25, risk=0.5, requested_duration_min=500)

    assert balanced_task_score_units(short) == balanced_task_score_units(long)
    assert critical_task_score_units(short) == critical_task_score_units(long)


def test_balanced_does_not_use_failure_risk() -> None:
    low = make_task("A", priority=50, risk=0)
    high = make_task("B", priority=50, risk=1)

    assert balanced_task_score_units(low) == balanced_task_score_units(high)


def test_critical_first_uses_priority_and_failure_risk() -> None:
    baseline = critical_task_score_units(make_task("A", priority=20, risk=0.1))

    assert critical_task_score_units(make_task("B", priority=21, risk=0.1)) > baseline
    assert critical_task_score_units(make_task("C", priority=20, risk=0.2)) > baseline


def test_balanced_prefers_high_priority_a_over_high_risk_b(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = exclusive_strategy_fixture()

    result = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)

    assert selected_task_ids(result) == {"A"}


def test_critical_first_prefers_high_risk_b_over_a(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = exclusive_strategy_fixture()

    result = solve(PlanningStrategy.CRITICAL_FIRST, candidates, tasks, grid)

    assert selected_task_ids(result) == {"B"}


def high_priority_vs_more_tasks_fixture() -> tuple[
    list[ShadowBlockCandidate],
    list[PlanningTask],
]:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_BC", ("B", "C"), end_slot=6),
    ]
    tasks = [
        make_task("A", priority=100, risk=1, end_slot=6),
        make_task("B", priority=10, risk=0, end_slot=6),
        make_task("C", priority=10, risk=0, end_slot=6),
    ]
    return candidates, tasks


def test_max_clearance_prefers_more_low_priority_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = high_priority_vs_more_tasks_fixture()

    result = solve(
        PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
        candidates,
        tasks,
        grid,
    )

    assert selected_task_ids(result) == {"B", "C"}


def test_balanced_may_prefer_fewer_high_priority_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = high_priority_vs_more_tasks_fixture()

    result = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)

    assert selected_task_ids(result) == {"A"}


def test_max_clearance_ignores_priority_and_risk(grid: SolverTimeGrid) -> None:
    candidates, tasks = high_priority_vs_more_tasks_fixture()

    result = solve(
        PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
        candidates,
        tasks,
        grid,
    )

    assert result.scheduled_task_count == 2


def test_train_availability_prefers_shorter_equal_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("LONG", ("A",), end_slot=18, reserved_slots=18),
        make_candidate("SHORT", ("B",), end_slot=18, reserved_slots=8),
    ]
    tasks = [make_task("A", priority=100), make_task("B", priority=1)]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
        horizon_slot=18,
    )

    assert selected_candidate_ids(result) == {"SHORT"}


def test_train_availability_prefers_task_coverage_before_closure(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("TWO_LONG", ("A", "B"), end_slot=20, reserved_slots=20),
        make_candidate("ONE_SHORT", ("C",), end_slot=20, reserved_slots=5),
    ]
    tasks = [make_task("A"), make_task("B"), make_task("C")]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
        horizon_slot=20,
    )

    assert selected_task_ids(result) == {"A", "B"}


def test_train_availability_ignores_priority(grid: SolverTimeGrid) -> None:
    candidates = [
        make_candidate("LONG_HIGH", ("A",), end_slot=18, reserved_slots=18),
        make_candidate("SHORT_LOW", ("B",), end_slot=18, reserved_slots=6),
    ]
    tasks = [make_task("A", priority=100), make_task("B", priority=0)]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
        horizon_slot=18,
    )

    assert selected_candidate_ids(result) == {"SHORT_LOW"}


def test_balanced_equal_primary_score_prefers_more_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_BC", ("B", "C"), end_slot=6),
    ]
    tasks = [
        make_task("A", priority=100, end_slot=6),
        make_task("B", priority=50, end_slot=6),
        make_task("C", priority=50, end_slot=6),
    ]

    result = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)

    assert selected_task_ids(result) == {"B", "C"}


def test_critical_equal_primary_score_prefers_more_tasks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6),
        make_candidate("C_BC", ("B", "C"), end_slot=6),
    ]
    tasks = [
        make_task("A", priority=100, risk=0, end_slot=6),
        make_task("B", priority=40, risk=0.1, end_slot=6),
        make_task("C", priority=40, risk=0.1, end_slot=6),
    ]

    result = solve(PlanningStrategy.CRITICAL_FIRST, candidates, tasks, grid)

    assert selected_task_ids(result) == {"B", "C"}


@pytest.mark.parametrize(
    "strategy",
    [PlanningStrategy.BALANCED, PlanningStrategy.CRITICAL_FIRST],
)
def test_score_strategy_equal_score_and_coverage_prefers_group(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12),
        make_candidate("C_B", ("B",), end_slot=12),
        make_candidate("C_AB", ("A", "B"), end_slot=12),
    ]
    tasks = [make_task("A"), make_task("B")]

    result = solve(strategy, candidates, tasks, grid)

    assert selected_candidate_ids(result) == {"C_AB"}


def test_clearance_equal_coverage_prefers_fewer_blocks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12),
        make_candidate("C_B", ("B",), end_slot=12),
        make_candidate("C_AB", ("A", "B"), end_slot=12),
    ]
    tasks = [make_task("A"), make_task("B")]

    result = solve(
        PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
        candidates,
        tasks,
        grid,
    )

    assert selected_candidate_ids(result) == {"C_AB"}


def test_train_equal_coverage_and_closure_prefers_fewer_blocks(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=6, reserved_slots=3),
        make_candidate("C_B", ("B",), end_slot=6, reserved_slots=3),
        make_candidate("C_AB", ("A", "B"), end_slot=6, reserved_slots=6),
    ]
    tasks = [make_task("A"), make_task("B")]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
    )

    assert selected_candidate_ids(result) == {"C_AB"}


def test_train_grouping_reduces_aggregate_closure(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=24, reserved_slots=12),
        make_candidate("C_B", ("B",), end_slot=24, reserved_slots=10),
        make_candidate("C_AB", ("A", "B"), end_slot=24, reserved_slots=12),
    ]
    tasks = [make_task("A"), make_task("B")]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
    )

    assert selected_candidate_ids(result) == {"C_AB"}


@pytest.mark.parametrize(
    "strategy",
    [PlanningStrategy.BALANCED, PlanningStrategy.CRITICAL_FIRST],
)
def test_score_strategies_respect_passenger_traffic(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", priority=100, risk=1, end_slot=18)],
        grid,
        passengers=[passenger(start_slot=6, end_slot=12)],
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 6 or selected.start_slot >= 12


@pytest.mark.parametrize(
    "strategy",
    [
        PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
    ],
)
def test_coverage_strategies_respect_freight_traffic(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", end_slot=18)],
        grid,
        freight_records=[freight(start_slot=6, end_slot=12)],
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 6 or selected.start_slot >= 12


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_same_section_no_overlap(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [
            make_candidate("C_A", ("A",), end_slot=12),
            make_candidate("C_B", ("B",), end_slot=12),
        ],
        [make_task("A", end_slot=12), make_task("B", end_slot=12)],
        grid,
    )

    assert result.selected_block_count == 2
    assert not intervals_overlap(*result.selected_candidates)


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_task_exclusivity(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [
            make_candidate("C_A", ("A",), section_id="SEC_X"),
            make_candidate("C_AB", ("A", "B"), section_id="SEC_Y"),
        ],
        [make_task("A"), make_task("B", section_id="SEC_Y")],
        grid,
    )
    task_ids = [
        task_id
        for candidate in result.selected_candidates
        for task_id in candidate.task_ids
    ]

    assert len(task_ids) == len(set(task_ids))


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_tower_wagon_capacity(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [make_candidate("C_AB", ("A", "B"))],
        [
            make_task("A", tower_wagon_required=True),
            make_task("B", tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_candidates == ()


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_physical_resource_no_overlap(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [
            make_candidate("C_A", ("A",), section_id="SEC_X", end_slot=12),
            make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=12),
        ],
        [
            make_task("A", section_id="SEC_X", end_slot=12, tower_wagon_required=True),
            make_task("B", section_id="SEC_Y", end_slot=12, tower_wagon_required=True),
        ],
        grid,
        resources=[wagon("TW_01")],
    )

    assert result.selected_block_count == 2
    assert not intervals_overlap(*result.selected_candidates)


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_fixed_task_exclusion(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [make_candidate("C_A", ("A",), section_id="SEC_Y")],
        [make_task("A", section_id="SEC_Y", priority=100, risk=1)],
        grid,
        fixed_blocks=[make_fixed(task_ids=("A",))],
    )

    assert result.selected_candidates == ()


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_fixed_section_occupancy(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [make_candidate("C_A", ("A",), start_slot=6, end_slot=12)],
        [make_task("A", priority=100, risk=1, start_slot=6, end_slot=12)],
        grid,
        fixed_blocks=[make_fixed(start_slot=6, end_slot=12)],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_every_strategy_preserves_fixed_resource_occupancy(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [
            make_candidate(
                "C_A",
                ("A",),
                section_id="SEC_Y",
                start_slot=6,
                end_slot=12,
            )
        ],
        [
            make_task(
                "A",
                section_id="SEC_Y",
                priority=100,
                risk=1,
                start_slot=6,
                end_slot=12,
                tower_wagon_required=True,
            )
        ],
        grid,
        fixed_blocks=[make_fixed(resource_ids=("TW_01",))],
        resources=[wagon("TW_01")],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_fixed_passenger_mandatory_conflict_is_infeasible_for_every_strategy(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [],
        [],
        grid,
        fixed_blocks=[make_fixed(start_slot=6, end_slot=12)],
        passengers=[passenger(start_slot=8, end_slot=10)],
    )

    assert result.solver_status is SolverStatus.INFEASIBLE


def test_strategy_solver_preserves_fixed_block_exact_timestamp(
    grid: SolverTimeGrid,
) -> None:
    fixed = make_fixed(start_slot=12, end_slot=18)

    result = solve(
        PlanningStrategy.BALANCED,
        [],
        [],
        grid,
        fixed_blocks=[fixed],
    )

    assert result.fixed_blocks[0].start_time == fixed.start_time
    assert result.fixed_blocks[0].end_time == fixed.end_time


def test_fixed_task_score_does_not_enter_movable_objective(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), section_id="SEC_Z", end_slot=6),
        make_candidate("C_B", ("B",), section_id="SEC_Y", end_slot=6),
        make_candidate("C_C", ("C",), section_id="SEC_Y", end_slot=6),
    ]
    tasks = [
        make_task("A", section_id="SEC_Z", priority=100, end_slot=6),
        make_task("B", section_id="SEC_Y", priority=20, end_slot=6),
        make_task("C", section_id="SEC_Y", priority=30, end_slot=6),
    ]

    result = solve(
        PlanningStrategy.BALANCED,
        candidates,
        tasks,
        grid,
        fixed_blocks=[make_fixed(task_ids=("A",))],
    )

    assert selected_task_ids(result) == {"C"}


def test_strategy_optimizes_movable_remainder_around_fixed_block(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        PlanningStrategy.CRITICAL_FIRST,
        [make_candidate("C_B", ("B",), end_slot=18)],
        [make_task("B", priority=100, risk=1, end_slot=18)],
        grid,
        fixed_blocks=[make_fixed(start_slot=6, end_slot=12, task_ids=("A",))],
    )
    selected = result.selected_candidates[0]

    assert selected.end_slot <= 6 or selected.start_slot >= 12


@pytest.mark.parametrize(
    "strategy",
    [PlanningStrategy.BALANCED, PlanningStrategy.CRITICAL_FIRST],
)
def test_zero_primary_scores_still_maximize_task_coverage(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [
            make_candidate("C_A", ("A",), end_slot=12),
            make_candidate("C_B", ("B",), end_slot=12),
        ],
        [
            make_task("A", priority=0, risk=0, end_slot=12),
            make_task("B", priority=0, risk=0, end_slot=12),
        ],
        grid,
    )

    assert result.scheduled_task_count == 2


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_empty_candidates_are_optimal_for_every_strategy(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [],
        [],
        grid,
        fixed_blocks=[make_fixed()],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()
    assert result.fixed_block_count == 1


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_all_optional_candidates_blocked_is_optimal_empty(
    strategy: PlanningStrategy,
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        strategy,
        [make_candidate("C_A", ("A",), start_slot=6, end_slot=12)],
        [make_task("A", start_slot=6, end_slot=12)],
        grid,
        fixed_blocks=[make_fixed(start_slot=6, end_slot=12)],
    )

    assert result.solver_status is SolverStatus.OPTIMAL
    assert result.selected_candidates == ()


def test_invalid_strategy_object_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match="strategy must be a PlanningStrategy"):
        solve_strategy_schedule(
            [],
            [],
            grid,
            at(24),
            object(),  # type: ignore[arg-type]
        )


def test_raw_strategy_string_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match="strategy must be a PlanningStrategy"):
        solve_strategy_schedule(
            [],
            [],
            grid,
            at(24),
            "BALANCED",  # type: ignore[arg-type]
        )


def test_existing_candidate_validation_is_preserved(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"candidates\[0\]"):
        solve_strategy_schedule(
            [object()],  # type: ignore[list-item]
            [],
            grid,
            at(24),
            PlanningStrategy.BALANCED,
        )


def test_existing_task_validation_is_preserved(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"tasks\[0\]"):
        solve_strategy_schedule(
            [],
            [object()],  # type: ignore[list-item]
            grid,
            at(24),
            PlanningStrategy.BALANCED,
        )


def test_existing_resource_validation_is_preserved(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"available_resources\[0\]"):
        solve_strategy_schedule(
            [],
            [],
            grid,
            at(24),
            PlanningStrategy.BALANCED,
            available_resources=[object()],  # type: ignore[list-item]
        )


def test_existing_traffic_validation_is_preserved(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError, match=r"train_movements\[0\]"):
        solve_strategy_schedule(
            [],
            [],
            grid,
            at(24),
            PlanningStrategy.BALANCED,
            train_movements=[object()],  # type: ignore[list-item]
        )


def test_repeated_balanced_solve_has_same_optimum_counts(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = exclusive_strategy_fixture()

    first = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)
    second = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)

    assert first.scheduled_task_count == second.scheduled_task_count
    assert first.selected_block_count == second.selected_block_count
    assert selected_candidate_ids(first) == selected_candidate_ids(second)


def test_repeated_critical_solve_has_same_optimum_counts(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = exclusive_strategy_fixture()

    first = solve(PlanningStrategy.CRITICAL_FIRST, candidates, tasks, grid)
    second = solve(PlanningStrategy.CRITICAL_FIRST, candidates, tasks, grid)

    assert first.scheduled_task_count == second.scheduled_task_count
    assert first.selected_block_count == second.selected_block_count
    assert selected_candidate_ids(first) == selected_candidate_ids(second)


def test_reversed_task_input_preserves_strategy_result(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = exclusive_strategy_fixture()

    forward = solve(PlanningStrategy.CRITICAL_FIRST, candidates, tasks, grid)
    reverse = solve(
        PlanningStrategy.CRITICAL_FIRST,
        candidates,
        list(reversed(tasks)),
        grid,
    )

    assert selected_candidate_ids(forward) == selected_candidate_ids(reverse)


def test_reversed_candidate_input_preserves_strategy_optimum(
    grid: SolverTimeGrid,
) -> None:
    candidates, tasks = exclusive_strategy_fixture()

    forward = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)
    reverse = solve(
        PlanningStrategy.BALANCED,
        list(reversed(candidates)),
        tasks,
        grid,
    )

    assert selected_candidate_ids(forward) == selected_candidate_ids(reverse)


def test_fixed_input_order_remains_irrelevant(grid: SolverTimeGrid) -> None:
    fixed_blocks = [
        make_fixed("BLOCK_Y", section_id="SEC_Y", start_slot=0, end_slot=6),
        make_fixed("BLOCK_X", section_id="SEC_X", start_slot=6, end_slot=12),
    ]

    forward = solve(
        PlanningStrategy.BALANCED,
        [],
        [],
        grid,
        fixed_blocks=fixed_blocks,
    )
    reverse = solve(
        PlanningStrategy.BALANCED,
        [],
        [],
        grid,
        fixed_blocks=list(reversed(fixed_blocks)),
    )

    assert forward == reverse


def test_strategy_result_type_remains_replan_schedule_result(
    grid: SolverTimeGrid,
) -> None:
    result = solve(PlanningStrategy.BALANCED, [], [], grid)

    assert isinstance(result, ReplanScheduleResult)


def test_strategy_scheduled_task_count_is_correct(grid: SolverTimeGrid) -> None:
    result = solve(
        PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
        [make_candidate("C_AB", ("A", "B"))],
        [make_task("A"), make_task("B")],
        grid,
    )

    assert result.scheduled_task_count == 2


def test_strategy_selected_block_count_is_correct(grid: SolverTimeGrid) -> None:
    result = solve(
        PlanningStrategy.BALANCED,
        [
            make_candidate("C_A", ("A",), section_id="SEC_X"),
            make_candidate("C_B", ("B",), section_id="SEC_Y"),
        ],
        [make_task("A"), make_task("B", section_id="SEC_Y")],
        grid,
    )

    assert result.selected_block_count == 2


def test_strategy_fixed_block_count_is_correct(grid: SolverTimeGrid) -> None:
    result = solve(
        PlanningStrategy.CRITICAL_FIRST,
        [],
        [],
        grid,
        fixed_blocks=[
            make_fixed("BLOCK_X", section_id="SEC_X"),
            make_fixed("BLOCK_Y", section_id="SEC_Y"),
        ],
    )

    assert result.fixed_block_count == 2


def test_selected_candidate_ordering_remains_deterministic(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        PlanningStrategy.MAX_MAINTENANCE_CLEARANCE,
        [
            make_candidate("C_Y", ("Y",), section_id="SEC_Y"),
            make_candidate("C_X", ("X",), section_id="SEC_X"),
        ],
        [make_task("Y", section_id="SEC_Y"), make_task("X", section_id="SEC_X")],
        grid,
    )

    assert tuple(item.section_id for item in result.selected_candidates) == (
        "SEC_X",
        "SEC_Y",
    )


def test_block_minimization_cannot_sacrifice_balanced_primary_score(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("HIGH", ("A",), end_slot=6),
        make_candidate("LOW_GROUP", ("B", "C"), end_slot=6),
    ]
    tasks = [
        make_task("A", priority=100, end_slot=6),
        make_task("B", priority=49.5, end_slot=6),
        make_task("C", priority=49.5, end_slot=6),
    ]

    result = solve(PlanningStrategy.BALANCED, candidates, tasks, grid)

    assert selected_candidate_ids(result) == {"HIGH"}


def test_coverage_cannot_sacrifice_critical_primary_score(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("CRITICAL", ("A",), end_slot=6),
        make_candidate("TWO", ("B", "C"), end_slot=6),
    ]
    tasks = [
        make_task("A", priority=40, risk=0.9, end_slot=6),
        make_task("B", priority=64.5, risk=0, end_slot=6),
        make_task("C", priority=64.5, risk=0, end_slot=6),
    ]

    result = solve(PlanningStrategy.CRITICAL_FIRST, candidates, tasks, grid)

    assert selected_candidate_ids(result) == {"CRITICAL"}


def test_closure_minimization_cannot_sacrifice_task_coverage(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("TWO_LONG", ("A", "B"), end_slot=20, reserved_slots=20),
        make_candidate("ONE_SHORT", ("C",), end_slot=20, reserved_slots=1),
    ]
    tasks = [make_task("A"), make_task("B"), make_task("C")]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
        horizon_slot=20,
    )

    assert selected_candidate_ids(result) == {"TWO_LONG"}


def test_block_minimization_cannot_increase_train_proxy_closure(
    grid: SolverTimeGrid,
) -> None:
    candidates = [
        make_candidate("C_A", ("A",), end_slot=12, reserved_slots=5),
        make_candidate("C_B", ("B",), end_slot=12, reserved_slots=5),
        make_candidate("C_AB", ("A", "B"), end_slot=12, reserved_slots=12),
    ]
    tasks = [make_task("A"), make_task("B")]

    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        candidates,
        tasks,
        grid,
    )

    assert selected_candidate_ids(result) == {"C_A", "C_B"}


def test_updated_traffic_input_remains_supported(grid: SolverTimeGrid) -> None:
    result = solve(
        PlanningStrategy.MAX_TRAIN_AVAILABILITY,
        [make_candidate("C_A", ("A",), end_slot=18)],
        [make_task("A", end_slot=18)],
        grid,
        passengers=[passenger(start_slot=0, end_slot=12)],
    )

    assert result.selected_candidates[0].start_slot == 12


def test_freight_and_passenger_overlap_remains_valid_input(
    grid: SolverTimeGrid,
) -> None:
    result = solve(
        PlanningStrategy.BALANCED,
        [],
        [],
        grid,
        passengers=[passenger(start_slot=4, end_slot=12)],
        freight_records=[freight(start_slot=6, end_slot=14)],
    )

    assert result.solver_status is SolverStatus.OPTIMAL


@pytest.mark.parametrize(
    "raw_status, expected",
    [
        (solver_module.cp_model.FEASIBLE, SolverStatus.FEASIBLE),
        (solver_module.cp_model.UNKNOWN, SolverStatus.UNKNOWN),
    ],
)
def test_unproven_phase_status_stops_lexicographic_refinement(
    raw_status: int,
    expected: SolverStatus,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeSolver:
        def __init__(self) -> None:
            self.solve_count = 0

        def solve(self, model: object) -> int:
            self.solve_count += 1
            return raw_status

        def value(self, expression: object) -> int:
            raise AssertionError("an unproven objective must not be fixed")

    fake_solver = FakeSolver()
    monkeypatch.setattr(solver_module, "_configured_solver", lambda: fake_solver)

    returned_solver, status = solver_module._solve_lexicographically(
        solver_module.cp_model.CpModel(),
        ((True, 0), (False, 0)),
    )

    assert returned_solver is fake_solver
    assert status is expected
    assert fake_solver.solve_count == 1
