from dataclasses import FrozenInstanceError
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from optimizer.buffer import DurationReservation, calculate_duration_reservation
from optimizer.time_utils import SolverTimeGrid


ORIGIN = datetime(2026, 9, 1, tzinfo=timezone.utc)


@pytest.fixture
def grid() -> SolverTimeGrid:
    return SolverTimeGrid(origin=ORIGIN)


def test_zero_probability_adds_no_buffer(grid: SolverTimeGrid) -> None:
    reservation = calculate_duration_reservation(120, 0, grid)

    assert reservation == DurationReservation(
        predicted_duration_min=120,
        overrun_probability=0.0,
        risk_buffer_min=0,
        effective_duration_min=120,
        reserved_slots=24,
        reserved_duration_min=120,
    )


def test_maximum_probability_adds_half_predicted_duration(
    grid: SolverTimeGrid,
) -> None:
    reservation = calculate_duration_reservation(120, 1, grid)

    assert reservation.risk_buffer_min == 60
    assert reservation.effective_duration_min == 180
    assert reservation.reserved_slots == 36
    assert reservation.reserved_duration_min == 180


def test_explicit_cp_sat_formula_overrides_inconsistent_132_example(
    grid: SolverTimeGrid,
) -> None:
    reservation = calculate_duration_reservation(132, 0.18, grid)

    assert reservation.risk_buffer_min == 12
    assert reservation.effective_duration_min == 144
    assert reservation.reserved_slots == 29
    assert reservation.reserved_duration_min == 145


def test_grid_rounding_is_separate_from_zero_risk_buffer(
    grid: SolverTimeGrid,
) -> None:
    reservation = calculate_duration_reservation(132, 0, grid)

    assert reservation.risk_buffer_min == 0
    assert reservation.effective_duration_min == 132
    assert reservation.reserved_slots == 27
    assert reservation.reserved_duration_min == 135


def test_one_minute_prediction_with_maximum_probability(
    grid: SolverTimeGrid,
) -> None:
    reservation = calculate_duration_reservation(1, 1, grid)

    assert reservation.risk_buffer_min == 1
    assert reservation.effective_duration_min == 2
    assert reservation.reserved_slots == 1
    assert reservation.reserved_duration_min == 5


def test_fractional_risk_buffer_rounds_up(grid: SolverTimeGrid) -> None:
    reservation = calculate_duration_reservation(10, 0.1, grid)

    assert reservation.risk_buffer_min == 1


def test_exact_integer_risk_buffer_does_not_gain_extra_minute(
    grid: SolverTimeGrid,
) -> None:
    reservation = calculate_duration_reservation(100, 0.2, grid)

    assert reservation.risk_buffer_min == 10


@pytest.mark.parametrize(
    ("predicted_duration_min", "overrun_probability", "expected_buffer"),
    [
        (80, 0.3, 12),
        (100, 0.58, 29),
        (200, 0.1, 10),
        (250, 0.24, 30),
    ],
)
def test_decimal_precision_does_not_add_an_erroneous_minute(
    grid: SolverTimeGrid,
    predicted_duration_min: int,
    overrun_probability: float,
    expected_buffer: int,
) -> None:
    reservation = calculate_duration_reservation(
        predicted_duration_min,
        overrun_probability,
        grid,
    )

    assert reservation.risk_buffer_min == expected_buffer


@pytest.mark.parametrize(
    ("step_minutes", "expected_slots", "expected_reserved_minutes"),
    [(1, 144, 144), (5, 29, 145), (15, 10, 150)],
)
def test_reservation_uses_provided_solver_grid(
    step_minutes: int,
    expected_slots: int,
    expected_reserved_minutes: int,
) -> None:
    time_grid = SolverTimeGrid(origin=ORIGIN, step_minutes=step_minutes)

    reservation = calculate_duration_reservation(132, 0.18, time_grid)

    assert reservation.effective_duration_min == 144
    assert reservation.reserved_slots == expected_slots
    assert reservation.reserved_duration_min == expected_reserved_minutes


@pytest.mark.parametrize("predicted_duration_min", [0, -1])
def test_non_positive_predicted_duration_is_rejected(
    grid: SolverTimeGrid,
    predicted_duration_min: int,
) -> None:
    with pytest.raises(ValueError):
        calculate_duration_reservation(predicted_duration_min, 0.5, grid)


@pytest.mark.parametrize("predicted_duration_min", [1.5, "120"])
def test_non_integer_predicted_duration_is_rejected(
    grid: SolverTimeGrid,
    predicted_duration_min: object,
) -> None:
    with pytest.raises(TypeError):
        calculate_duration_reservation(  # type: ignore[arg-type]
            predicted_duration_min,
            0.5,
            grid,
        )


def test_boolean_predicted_duration_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError):
        calculate_duration_reservation(True, 0.5, grid)


@pytest.mark.parametrize("overrun_probability", [-0.01, 1.01])
def test_out_of_range_probability_is_rejected(
    grid: SolverTimeGrid,
    overrun_probability: float,
) -> None:
    with pytest.raises(ValueError):
        calculate_duration_reservation(120, overrun_probability, grid)


@pytest.mark.parametrize(
    "overrun_probability",
    [float("nan"), float("inf"), float("-inf")],
)
def test_non_finite_probability_is_rejected(
    grid: SolverTimeGrid,
    overrun_probability: float,
) -> None:
    with pytest.raises(ValueError):
        calculate_duration_reservation(120, overrun_probability, grid)


def test_boolean_probability_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError):
        calculate_duration_reservation(120, True, grid)


def test_non_numeric_probability_is_rejected(grid: SolverTimeGrid) -> None:
    with pytest.raises(TypeError):
        calculate_duration_reservation(120, "0.5", grid)  # type: ignore[arg-type]


def test_decimal_probability_is_supported(grid: SolverTimeGrid) -> None:
    reservation = calculate_duration_reservation(100, Decimal("0.2"), grid)

    assert reservation.risk_buffer_min == 10
    assert reservation.overrun_probability == 0.2


def test_invalid_time_grid_is_rejected() -> None:
    with pytest.raises(TypeError):
        calculate_duration_reservation(120, 0.5, None)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("predicted_duration_min", "overrun_probability", "step_minutes"),
    [
        (1, 0, 5),
        (1, 1, 5),
        (120, 0, 5),
        (120, 0.25, 5),
        (131, 0.18, 5),
        (132, 0.18, 5),
        (132, 0.18, 15),
        (1440, 1, 30),
    ],
)
def test_duration_reservation_invariants(
    predicted_duration_min: int,
    overrun_probability: float,
    step_minutes: int,
) -> None:
    time_grid = SolverTimeGrid(origin=ORIGIN, step_minutes=step_minutes)

    reservation = calculate_duration_reservation(
        predicted_duration_min,
        overrun_probability,
        time_grid,
    )

    assert reservation.risk_buffer_min >= 0
    assert reservation.effective_duration_min >= predicted_duration_min
    assert reservation.reserved_duration_min >= reservation.effective_duration_min
    assert reservation.reserved_duration_min % step_minutes == 0
    assert (
        reservation.reserved_slots * step_minutes
        == reservation.reserved_duration_min
    )
    if overrun_probability == 0:
        assert reservation.risk_buffer_min == 0


def test_probability_increase_never_decreases_buffer(
    grid: SolverTimeGrid,
) -> None:
    probabilities = [0, 0.01, 0.1, 0.18, 0.5, 0.75, 1]
    buffers = [
        calculate_duration_reservation(132, probability, grid).risk_buffer_min
        for probability in probabilities
    ]

    assert buffers == sorted(buffers)


def test_duration_reservation_is_immutable(grid: SolverTimeGrid) -> None:
    reservation = calculate_duration_reservation(120, 0.2, grid)

    with pytest.raises(FrozenInstanceError):
        reservation.risk_buffer_min = 0  # type: ignore[misc]
