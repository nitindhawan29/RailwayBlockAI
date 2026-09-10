from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


_MICROSECONDS_PER_SECOND = 1_000_000
_SECONDS_PER_DAY = 86_400
_SECONDS_PER_MINUTE = 60


def _require_aware(timestamp: datetime, name: str) -> None:
    if timestamp.tzinfo is None or timestamp.utcoffset() is None:
        raise ValueError(f"{name} must be timezone-aware")


def _timedelta_to_microseconds(value: timedelta) -> int:
    return (
        (value.days * _SECONDS_PER_DAY + value.seconds) * _MICROSECONDS_PER_SECOND
        + value.microseconds
    )


def _ceil_div(numerator: int, denominator: int) -> int:
    return -(-numerator // denominator)


@dataclass(frozen=True)
class SlotInterval:
    """A half-open solver interval: [start_slot, end_slot)."""

    start_slot: int
    end_slot: int

    @property
    def duration_slots(self) -> int:
        return self.end_slot - self.start_slot


@dataclass(frozen=True)
class SolverTimeGrid:
    """Convert aware datetimes to integer slots relative to a planning origin."""

    origin: datetime
    step_minutes: int = 5

    def __post_init__(self) -> None:
        _require_aware(self.origin, "origin")
        if isinstance(self.step_minutes, bool) or not isinstance(
            self.step_minutes, int
        ):
            raise TypeError("step_minutes must be an integer")
        if self.step_minutes <= 0:
            raise ValueError("step_minutes must be positive")

    @property
    def _step_microseconds(self) -> int:
        return (
            self.step_minutes
            * _SECONDS_PER_MINUTE
            * _MICROSECONDS_PER_SECOND
        )

    def _offset_microseconds(self, timestamp: datetime) -> int:
        _require_aware(timestamp, "timestamp")
        origin_utc = self.origin.astimezone(timezone.utc)
        timestamp_utc = timestamp.astimezone(timezone.utc)
        return _timedelta_to_microseconds(timestamp_utc - origin_utc)

    def floor_slot(self, timestamp: datetime) -> int:
        """Return the greatest slot boundary not later than timestamp."""

        return self._offset_microseconds(timestamp) // self._step_microseconds

    def ceil_slot(self, timestamp: datetime) -> int:
        """Return the smallest slot boundary not earlier than timestamp."""

        return _ceil_div(
            self._offset_microseconds(timestamp),
            self._step_microseconds,
        )

    def slot_to_datetime(self, slot: int) -> datetime:
        """Return a slot boundary represented in the origin's timezone."""

        if isinstance(slot, bool) or not isinstance(slot, int):
            raise TypeError("slot must be an integer")
        instant_utc = self.origin.astimezone(timezone.utc) + timedelta(
            minutes=slot * self.step_minutes
        )
        return instant_utc.astimezone(self.origin.tzinfo)

    def duration_to_slots(self, duration_minutes: int) -> int:
        """Round a positive whole-minute duration upward to solver slots."""

        if isinstance(duration_minutes, bool) or not isinstance(duration_minutes, int):
            raise TypeError("duration_minutes must be an integer")
        if duration_minutes <= 0:
            raise ValueError("duration_minutes must be positive")
        return _ceil_div(duration_minutes, self.step_minutes)

    def slots_to_duration_minutes(self, slots: int) -> int:
        """Convert a non-negative elapsed slot count to whole minutes."""

        if isinstance(slots, bool) or not isinstance(slots, int):
            raise TypeError("slots must be an integer")
        if slots < 0:
            raise ValueError("duration slot count must not be negative")
        return slots * self.step_minutes

    def _validate_interval(self, start: datetime, end: datetime) -> None:
        _require_aware(start, "start")
        _require_aware(end, "end")
        start_utc = start.astimezone(timezone.utc)
        end_utc = end.astimezone(timezone.utc)
        if end_utc <= start_utc:
            raise ValueError("end must be strictly after start")

    def feasible_window_to_slots(
        self,
        start: datetime,
        end: datetime,
    ) -> SlotInterval:
        """Round an allowed window inward without widening a sub-grid window."""

        self._validate_interval(start, end)
        return SlotInterval(
            start_slot=self.ceil_slot(start),
            end_slot=self.floor_slot(end),
        )

    def occupancy_interval_to_slots(
        self,
        start: datetime,
        end: datetime,
    ) -> SlotInterval:
        """Round a blocked interval outward so actual occupancy stays covered."""

        self._validate_interval(start, end)
        return SlotInterval(
            start_slot=self.floor_slot(start),
            end_slot=self.ceil_slot(end),
        )

    def complete_horizon_slots(self, horizon_end: datetime) -> int:
        """Return complete slots ending no later than the exact horizon end."""

        _require_aware(horizon_end, "horizon_end")
        if horizon_end.astimezone(timezone.utc) <= self.origin.astimezone(timezone.utc):
            raise ValueError("horizon_end must be strictly after origin")
        return self.floor_slot(horizon_end)
