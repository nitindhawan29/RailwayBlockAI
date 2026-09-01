from datetime import datetime, timedelta, timezone

import pytest

from optimizer.time_utils import SlotInterval, SolverTimeGrid


UTC = timezone.utc
ORIGIN = datetime(2026, 9, 1, tzinfo=UTC)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def test_default_step_is_five_minutes(grid: SolverTimeGrid) -> None:
    assert grid.step_minutes == 5


def test_custom_positive_step_works() -> None:
    grid = SolverTimeGrid(origin=ORIGIN, step_minutes=15)

    assert grid.floor_slot(ORIGIN + timedelta(minutes=31)) == 2
    assert grid.ceil_slot(ORIGIN + timedelta(minutes=31)) == 3


@pytest.mark.parametrize("step_minutes", [0, -5])
def test_non_positive_step_is_rejected(step_minutes: int) -> None:
    with pytest.raises(ValueError):
        SolverTimeGrid(origin=ORIGIN, step_minutes=step_minutes)


def test_naive_origin_is_rejected() -> None:
    with pytest.raises(ValueError):
        SolverTimeGrid(origin=datetime(2026, 9, 1))


@pytest.mark.parametrize("method_name", ["floor_slot", "ceil_slot"])
def test_naive_input_timestamp_is_rejected(
    grid: SolverTimeGrid,
    method_name: str,
) -> None:
    method = getattr(grid, method_name)

    with pytest.raises(ValueError):
        method(datetime(2026, 9, 1, 1))


def test_exact_origin_maps_to_slot_zero(grid: SolverTimeGrid) -> None:
    assert grid.floor_slot(ORIGIN) == 0
    assert grid.ceil_slot(ORIGIN) == 0


def test_exact_five_minute_boundary_maps_to_slot_one(
    grid: SolverTimeGrid,
) -> None:
    timestamp = ORIGIN + timedelta(minutes=5)

    assert grid.floor_slot(timestamp) == 1
    assert grid.ceil_slot(timestamp) == 1


def test_floor_seven_minutes_maps_to_slot_one(grid: SolverTimeGrid) -> None:
    assert grid.floor_slot(ORIGIN + timedelta(minutes=7)) == 1


def test_ceil_seven_minutes_maps_to_slot_two(grid: SolverTimeGrid) -> None:
    assert grid.ceil_slot(ORIGIN + timedelta(minutes=7)) == 2


def test_exact_boundary_has_same_floor_and_ceil(grid: SolverTimeGrid) -> None:
    timestamp = ORIGIN + timedelta(hours=1)

    assert grid.floor_slot(timestamp) == grid.ceil_slot(timestamp) == 12


def test_positive_timestamp_with_seconds_rounds_correctly(
    grid: SolverTimeGrid,
) -> None:
    timestamp = ORIGIN + timedelta(minutes=5, seconds=1)

    assert grid.floor_slot(timestamp) == 1
    assert grid.ceil_slot(timestamp) == 2


def test_timestamp_with_microseconds_rounds_correctly(
    grid: SolverTimeGrid,
) -> None:
    timestamp = ORIGIN + timedelta(minutes=5, microseconds=1)

    assert grid.floor_slot(timestamp) == 1
    assert grid.ceil_slot(timestamp) == 2


def test_negative_two_minute_offset_rounds_mathematically(
    grid: SolverTimeGrid,
) -> None:
    timestamp = ORIGIN - timedelta(minutes=2)

    assert grid.floor_slot(timestamp) == -1
    assert grid.ceil_slot(timestamp) == 0


def test_negative_exact_boundary_rounds_to_same_slot(grid: SolverTimeGrid) -> None:
    timestamp = ORIGIN - timedelta(minutes=5)

    assert grid.floor_slot(timestamp) == -1
    assert grid.ceil_slot(timestamp) == -1


def test_equivalent_timezone_instants_produce_same_slot(
    grid: SolverTimeGrid,
) -> None:
    utc_timestamp = datetime(2026, 9, 1, 1, tzinfo=UTC)
    india_timezone = timezone(timedelta(hours=5, minutes=30))
    offset_timestamp = datetime(2026, 9, 1, 6, 30, tzinfo=india_timezone)

    assert grid.floor_slot(utc_timestamp) == 12
    assert grid.floor_slot(offset_timestamp) == 12


@pytest.mark.parametrize(
    ("slot", "expected"),
    [
        (0, ORIGIN),
        (1, ORIGIN + timedelta(minutes=5)),
        (12, ORIGIN + timedelta(hours=1)),
    ],
)
def test_slot_to_datetime(
    grid: SolverTimeGrid,
    slot: int,
    expected: datetime,
) -> None:
    assert grid.slot_to_datetime(slot) == expected


def test_negative_slot_converts_before_origin(grid: SolverTimeGrid) -> None:
    assert grid.slot_to_datetime(-1) == ORIGIN - timedelta(minutes=5)


@pytest.mark.parametrize("slot", [-12, -1, 0, 1, 12, 2016])
def test_aligned_datetime_round_trip(grid: SolverTimeGrid, slot: int) -> None:
    timestamp = grid.slot_to_datetime(slot)

    assert grid.floor_slot(timestamp) == slot
    assert grid.ceil_slot(timestamp) == slot


@pytest.mark.parametrize(
    ("duration_minutes", "expected_slots"),
    [(1, 1), (5, 1), (6, 2), (120, 24), (131, 27)],
)
def test_duration_rounds_up_to_slots(
    grid: SolverTimeGrid,
    duration_minutes: int,
    expected_slots: int,
) -> None:
    assert grid.duration_to_slots(duration_minutes) == expected_slots


@pytest.mark.parametrize("duration_minutes", [0, -1])
def test_non_positive_duration_is_rejected(
    grid: SolverTimeGrid,
    duration_minutes: int,
) -> None:
    with pytest.raises(ValueError):
        grid.duration_to_slots(duration_minutes)


@pytest.mark.parametrize(
    ("slots", "expected_minutes"),
    [(0, 0), (1, 5), (24, 120), (27, 135)],
)
def test_slots_to_duration_minutes(
    grid: SolverTimeGrid,
    slots: int,
    expected_minutes: int,
) -> None:
    assert grid.slots_to_duration_minutes(slots) == expected_minutes


def test_negative_duration_slot_count_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(ValueError):
        grid.slots_to_duration_minutes(-1)


def test_feasible_window_rounds_inward(grid: SolverTimeGrid) -> None:
    interval = grid.feasible_window_to_slots(
        ORIGIN + timedelta(minutes=2),
        ORIGIN + timedelta(hours=1, minutes=3),
    )

    assert interval == SlotInterval(start_slot=1, end_slot=12)


def test_occupancy_interval_rounds_outward(grid: SolverTimeGrid) -> None:
    interval = grid.occupancy_interval_to_slots(
        ORIGIN + timedelta(minutes=2),
        ORIGIN + timedelta(hours=1, minutes=3),
    )

    assert interval == SlotInterval(start_slot=0, end_slot=13)


@pytest.mark.parametrize(
    "method_name",
    ["feasible_window_to_slots", "occupancy_interval_to_slots"],
)
@pytest.mark.parametrize(
    ("start", "end"),
    [
        (ORIGIN, ORIGIN),
        (ORIGIN + timedelta(minutes=1), ORIGIN),
    ],
)
def test_invalid_interval_is_rejected(
    grid: SolverTimeGrid,
    method_name: str,
    start: datetime,
    end: datetime,
) -> None:
    method = getattr(grid, method_name)

    with pytest.raises(ValueError):
        method(start, end)


def test_sub_grid_feasible_window_is_not_widened(grid: SolverTimeGrid) -> None:
    interval = grid.feasible_window_to_slots(
        ORIGIN + timedelta(minutes=2),
        ORIGIN + timedelta(minutes=4),
    )

    assert interval == SlotInterval(start_slot=1, end_slot=0)
    assert interval.duration_slots == -1


def test_exact_seven_day_horizon_has_2016_complete_slots(
    grid: SolverTimeGrid,
) -> None:
    assert grid.complete_horizon_slots(ORIGIN + timedelta(days=7)) == 2016


def test_235959_horizon_end_does_not_round_past_end(
    grid: SolverTimeGrid,
) -> None:
    horizon_end = datetime(2026, 9, 7, 23, 59, 59, tzinfo=UTC)

    assert grid.complete_horizon_slots(horizon_end) == 2015
    assert grid.slot_to_datetime(2015) <= horizon_end
    assert grid.slot_to_datetime(2016) > horizon_end


def test_offset_origin_timezone_is_preserved_by_reverse_conversion() -> None:
    india_timezone = timezone(timedelta(hours=5, minutes=30))
    origin = datetime(2026, 9, 1, 5, 30, tzinfo=india_timezone)
    grid = SolverTimeGrid(origin=origin)

    converted = grid.slot_to_datetime(1)

    assert converted == datetime(2026, 9, 1, 5, 35, tzinfo=india_timezone)
    assert converted.tzinfo is india_timezone


@pytest.mark.parametrize(
    "timestamp",
    [
        ORIGIN - timedelta(minutes=7, seconds=1),
        ORIGIN - timedelta(microseconds=1),
        ORIGIN,
        ORIGIN + timedelta(minutes=7, seconds=17),
        ORIGIN + timedelta(days=3, microseconds=1),
    ],
)
def test_floor_and_ceil_boundary_invariants(
    grid: SolverTimeGrid,
    timestamp: datetime,
) -> None:
    floor_slot = grid.floor_slot(timestamp)
    ceil_slot = grid.ceil_slot(timestamp)

    assert grid.slot_to_datetime(floor_slot) <= timestamp
    assert timestamp <= grid.slot_to_datetime(ceil_slot)
    assert ceil_slot - floor_slot in (0, 1)


@pytest.mark.parametrize("duration_minutes", [1, 4, 5, 6, 131, 1441])
def test_duration_rounding_invariant(
    grid: SolverTimeGrid,
    duration_minutes: int,
) -> None:
    slots = grid.duration_to_slots(duration_minutes)

    assert grid.slots_to_duration_minutes(slots) >= duration_minutes


def test_feasible_window_rounding_invariant(grid: SolverTimeGrid) -> None:
    start = ORIGIN + timedelta(minutes=2, seconds=3)
    end = ORIGIN + timedelta(hours=1, minutes=3, microseconds=7)
    interval = grid.feasible_window_to_slots(start, end)

    assert grid.slot_to_datetime(interval.start_slot) >= start
    assert grid.slot_to_datetime(interval.end_slot) <= end


def test_occupancy_interval_rounding_invariant(grid: SolverTimeGrid) -> None:
    start = ORIGIN + timedelta(minutes=2, seconds=3)
    end = ORIGIN + timedelta(hours=1, minutes=3, microseconds=7)
    interval = grid.occupancy_interval_to_slots(start, end)

    assert grid.slot_to_datetime(interval.start_slot) <= start
    assert grid.slot_to_datetime(interval.end_slot) >= end


def test_slot_interval_uses_half_open_duration_semantics() -> None:
    interval = SlotInterval(start_slot=1, end_slot=3)

    assert interval.duration_slots == 2
