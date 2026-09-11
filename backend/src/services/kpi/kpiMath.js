const MINUTE_MS = 60_000;

const milliseconds = (value) => new Date(value).getTime();

export const roundNumber = (value, digits = 2) => {
  if (value === null || value === undefined) return null;
  const multiplier = 10 ** digits;
  return Math.round((value + Number.EPSILON) * multiplier) / multiplier;
};

export const safePercentage = (numerator, denominator) =>
  denominator === 0 ? null : roundNumber((numerator / denominator) * 100, 2);

export const durationMinutes = (start, end) =>
  (milliseconds(end) - milliseconds(start)) / MINUTE_MS;

export const mergeIntervals = (intervals, bounds = null) => {
  const boundStart = bounds ? milliseconds(bounds.start) : Number.NEGATIVE_INFINITY;
  const boundEnd = bounds ? milliseconds(bounds.end) : Number.POSITIVE_INFINITY;
  if (bounds && (!Number.isFinite(boundStart) || !Number.isFinite(boundEnd) || boundStart >= boundEnd)) {
    return [];
  }

  const normalized = intervals
    .map((interval) => ({
      start: Math.max(milliseconds(interval.start), boundStart),
      end: Math.min(milliseconds(interval.end), boundEnd),
    }))
    .filter((interval) =>
      Number.isFinite(interval.start) &&
      Number.isFinite(interval.end) &&
      interval.start < interval.end,
    )
    .sort((left, right) => left.start - right.start || left.end - right.end);

  const merged = [];
  for (const interval of normalized) {
    const previous = merged.at(-1);
    if (!previous || interval.start > previous.end) {
      merged.push({ ...interval });
    } else if (interval.end > previous.end) {
      previous.end = interval.end;
    }
  }
  return merged.map((interval) => ({
    start: new Date(interval.start),
    end: new Date(interval.end),
  }));
};

export const unionDurationMinutes = (intervals, bounds = null) =>
  mergeIntervals(intervals, bounds).reduce(
    (total, interval) => total + durationMinutes(interval.start, interval.end),
    0,
  );

export const nullableDifference = (optimized, baseline, digits = 2) =>
  optimized === null || baseline === null
    ? null
    : roundNumber(optimized - baseline, digits);
