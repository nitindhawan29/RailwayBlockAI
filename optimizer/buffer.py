from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal
from numbers import Real

from optimizer.time_utils import SolverTimeGrid


_RISK_FACTOR = Decimal("0.5")


@dataclass(frozen=True)
class DurationReservation:
    """Internal duration values prepared for later solver construction."""

    predicted_duration_min: int
    overrun_probability: float
    risk_buffer_min: int
    effective_duration_min: int
    reserved_slots: int
    reserved_duration_min: int


def _validate_predicted_duration(predicted_duration_min: int) -> None:
    if isinstance(predicted_duration_min, bool) or not isinstance(
        predicted_duration_min, int
    ):
        raise TypeError("predicted_duration_min must be an integer")
    if predicted_duration_min <= 0:
        raise ValueError("predicted_duration_min must be positive")


def _validated_probability(overrun_probability: Real | Decimal) -> Decimal:
    if isinstance(overrun_probability, bool) or not isinstance(
        overrun_probability,
        (Real, Decimal),
    ):
        raise TypeError("overrun_probability must be numeric")

    probability = Decimal(str(overrun_probability))
    if not probability.is_finite():
        raise ValueError("overrun_probability must be finite")
    if probability < 0 or probability > 1:
        raise ValueError("overrun_probability must be between 0 and 1")
    return probability


def calculate_duration_reservation(
    predicted_duration_min: int,
    overrun_probability: Real | Decimal,
    time_grid: SolverTimeGrid,
) -> DurationReservation:
    """Calculate buffer, effective duration, and grid-rounded reservation."""

    _validate_predicted_duration(predicted_duration_min)
    probability = _validated_probability(overrun_probability)
    if not isinstance(time_grid, SolverTimeGrid):
        raise TypeError("time_grid must be a SolverTimeGrid")

    buffer_value = (
        Decimal(predicted_duration_min) * probability * _RISK_FACTOR
    )
    risk_buffer_min = int(
        buffer_value.to_integral_value(rounding=ROUND_CEILING)
    )
    effective_duration_min = predicted_duration_min + risk_buffer_min
    reserved_slots = time_grid.duration_to_slots(effective_duration_min)
    reserved_duration_min = time_grid.slots_to_duration_minutes(reserved_slots)

    return DurationReservation(
        predicted_duration_min=predicted_duration_min,
        overrun_probability=float(probability),
        risk_buffer_min=risk_buffer_min,
        effective_duration_min=effective_duration_min,
        reserved_slots=reserved_slots,
        reserved_duration_min=reserved_duration_min,
    )
