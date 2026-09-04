import createHttpError from "./httpError.js";
import { parseTrafficTimestamp } from "./trafficValidation.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const REQUEST_FIELDS = [
  "planningType",
  "startDate",
  "endDate",
  "strategy",
  "maxSolverTimeSeconds",
];
const PLANNING_TYPES = new Set(["WEEKLY", "MONTHLY"]);
const PLANNING_STRATEGIES = new Set([
  "BALANCED",
  "MAX_TRAIN_AVAILABILITY",
  "MAX_MAINTENANCE_CLEARANCE",
  "CRITICAL_FIRST",
]);
const MAX_HORIZON_DAYS = { WEEKLY: 7, MONTHLY: 31 };

const badRequest = (message, code = "PLANNING_REQUEST_INVALID") => {
  const error = createHttpError(400, message);
  error.code = code;
  error.expose = true;
  return error;
};

const parseDate = (value, fieldName) => {
  try {
    return parseTrafficTimestamp(value, fieldName);
  } catch {
    throw badRequest(`${fieldName} must be a full ISO-8601 timestamp with timezone`);
  }
};

export const parsePlanningRunBody = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be a JSON object");
  }
  const unsupported = Object.keys(body).find(
    (field) => !REQUEST_FIELDS.includes(field),
  );
  if (unsupported) throw badRequest(`${unsupported} is not a supported field`);

  for (const field of ["planningType", "startDate", "endDate", "strategy"]) {
    if (!Object.hasOwn(body, field)) throw badRequest(`${field} is required`);
  }
  if (!PLANNING_TYPES.has(body.planningType)) {
    throw badRequest("planningType must be WEEKLY or MONTHLY");
  }
  if (!PLANNING_STRATEGIES.has(body.strategy)) {
    throw badRequest("strategy is invalid");
  }

  const horizonStart = parseDate(body.startDate, "startDate");
  const horizonEnd = parseDate(body.endDate, "endDate");
  if (horizonStart >= horizonEnd) {
    throw badRequest("startDate must be before endDate");
  }
  const maximumMs = MAX_HORIZON_DAYS[body.planningType] * DAY_MS;
  if (horizonEnd.getTime() - horizonStart.getTime() > maximumMs) {
    throw badRequest(
      `${body.planningType} planning horizon cannot exceed ${MAX_HORIZON_DAYS[body.planningType]} days`,
    );
  }

  let maxSolverTimeSeconds;
  if (body.maxSolverTimeSeconds !== undefined) {
    if (
      !Number.isSafeInteger(body.maxSolverTimeSeconds) ||
      body.maxSolverTimeSeconds <= 0 ||
      body.maxSolverTimeSeconds > 3600
    ) {
      throw badRequest("maxSolverTimeSeconds must be an integer between 1 and 3600");
    }
    maxSolverTimeSeconds = body.maxSolverTimeSeconds;
  }

  return {
    planningType: body.planningType,
    strategy: body.strategy,
    horizonStart,
    horizonEnd,
    ...(maxSolverTimeSeconds !== undefined && { maxSolverTimeSeconds }),
  };
};

export const parsePlanningRunId = (value) => {
  if (typeof value !== "string" || !value.trim() || value.length > 128) {
    throw badRequest("planning run ID must be a non-empty string");
  }
  return value.trim();
};
