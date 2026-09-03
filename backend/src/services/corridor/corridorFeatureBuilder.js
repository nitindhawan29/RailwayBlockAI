import { createAiError } from "../ai/aiErrors.js";

const MINUTE_MS = 60000;

const round = (value, digits = 4) => {
  const multiplier = 10 ** digits;
  return Math.round((value + Number.EPSILON) * multiplier) / multiplier;
};

const fullOccupancyMinutes = (movement) =>
  (new Date(movement.exitTime).getTime() -
    new Date(movement.entryTime).getTime()) /
  MINUTE_MS;

const averageOccupancy = (movements) => {
  if (!movements.length) return 0;
  return round(
    movements.reduce(
      (sum, movement) => sum + fullOccupancyMinutes(movement),
      0,
    ) / movements.length,
  );
};

export const buildCorridorFeatures = ({
  section,
  passengerMovements,
  freightMovements,
  blockDurationMin,
}) => {
  if (!Number.isFinite(section?.distanceKm) || section.distanceKm < 0) {
    throw createAiError("AI_FEATURE_MISSING", {
      message: "Section distance is unavailable",
    });
  }

  return {
    passCount: passengerMovements.length,
    freightCount: freightMovements.length,
    avgPassOcc: averageOccupancy(passengerMovements),
    avgFreightOcc: averageOccupancy(freightMovements),
    lengthKm: section.distanceKm,
    blockDurationMin,
  };
};

export const buildCorridorInputSnapshot = ({
  section,
  blockDurationMin,
  planningStart,
  planningEnd,
  passengerMovements,
  freightMovements,
  aiPayload,
}) => ({
  sectionId: section.id,
  sectionCode: section.externalId || section.name,
  blockDurationMin,
  planningStart: planningStart.toISOString(),
  planningEnd: planningEnd.toISOString(),
  passengerMovementCount: passengerMovements.length,
  freightMovementCount: freightMovements.length,
  aiPayload,
});
