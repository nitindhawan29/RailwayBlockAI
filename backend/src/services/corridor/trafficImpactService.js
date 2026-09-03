const MINUTE_MS = 60000;
const DEFAULT_CANDIDATE_LIMIT = 5;

const toMilliseconds = (value) => new Date(value).getTime();
const roundMinutes = (value) =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export const intervalsOverlap = (startA, endA, startB, endB) =>
  toMilliseconds(startA) < toMilliseconds(endB) &&
  toMilliseconds(endA) > toMilliseconds(startB);

export const calculateOverlapMinutes = (startA, endA, startB, endB) => {
  const overlapStart = Math.max(toMilliseconds(startA), toMilliseconds(startB));
  const overlapEnd = Math.min(toMilliseconds(endA), toMilliseconds(endB));
  return overlapEnd > overlapStart
    ? roundMinutes((overlapEnd - overlapStart) / MINUTE_MS)
    : 0;
};

const affectedTraffic = (movements, window) => {
  let affected = 0;
  let minutes = 0;

  for (const movement of movements) {
    const overlapMinutes = calculateOverlapMinutes(
      movement.entryTime,
      movement.exitTime,
      window.startTime,
      window.endTime,
    );
    if (overlapMinutes > 0) {
      affected += 1;
      minutes += overlapMinutes;
    }
  }

  return { affected, minutes };
};

export const calculateWindowImpact = (
  window,
  passengerMovements,
  freightMovements,
) => {
  const passenger = affectedTraffic(passengerMovements, window);
  const freight = affectedTraffic(freightMovements, window);

  return {
    passengerTrainsAffected: passenger.affected,
    freightTrainsAffected: freight.affected,
    totalTrainsAffected: passenger.affected + freight.affected,
    affectedTrainMinutes: roundMinutes(passenger.minutes + freight.minutes),
  };
};

export const compareWindowImpact = (left, right) =>
  left.totalTrainsAffected - right.totalTrainsAffected ||
  left.affectedTrainMinutes - right.affectedTrainMinutes ||
  toMilliseconds(left.startTime) - toMilliseconds(right.startTime) ||
  toMilliseconds(left.endTime) - toMilliseconds(right.endTime);

export const addTrafficImpact = (
  candidate,
  passengerMovements,
  freightMovements,
) => ({
  ...candidate,
  ...calculateWindowImpact(
    candidate,
    passengerMovements,
    freightMovements,
  ),
});

export const generateLowestImpactWindows = ({
  planningStart,
  planningEnd,
  blockDurationMin,
  passengerMovements,
  freightMovements,
  limit = DEFAULT_CANDIDATE_LIMIT,
}) => {
  const planningStartMs = planningStart.getTime();
  const planningEndMs = planningEnd.getTime();
  const durationMs = blockDurationMin * MINUTE_MS;
  const latestStartMs = planningEndMs - durationMs;
  const starts = new Set([planningStartMs, latestStartMs]);

  for (const movement of [
    ...passengerMovements,
    ...freightMovements,
  ]) {
    const entryMs = new Date(movement.entryTime).getTime();
    const exitMs = new Date(movement.exitTime).getTime();
    starts.add(entryMs - durationMs);
    starts.add(entryMs);
    starts.add(exitMs - durationMs);
    starts.add(exitMs);
  }

  return [...starts]
    .filter((startMs) => startMs >= planningStartMs && startMs <= latestStartMs)
    .map((startMs) => ({
      startTime: new Date(startMs),
      endTime: new Date(startMs + durationMs),
      availabilityScore: null,
      trafficLoadScore: null,
    }))
    .map((candidate) =>
      addTrafficImpact(candidate, passengerMovements, freightMovements),
    )
    .sort(compareWindowImpact)
    .slice(0, limit);
};
