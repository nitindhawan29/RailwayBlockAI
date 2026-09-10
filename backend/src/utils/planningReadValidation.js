import { DEPARTMENTS } from "./assetValidation.js";
import createHttpError from "./httpError.js";
import { parseTrafficTimestamp } from "./trafficValidation.js";

const PLANNING_TYPES = new Set(["WEEKLY", "MONTHLY"]);
const PLANNING_STRATEGIES = new Set([
  "BALANCED",
  "MAX_TRAIN_AVAILABILITY",
  "MAX_MAINTENANCE_CLEARANCE",
  "CRITICAL_FIRST",
]);
const PLANNING_STATUSES = new Set([
  "CREATED",
  "RUNNING",
  "SUCCEEDED",
  "PARTIAL",
  "FAILED",
]);
const RUN_SORT_FIELDS = new Set([
  "createdAt",
  "horizonStart",
  "horizonEnd",
  "planningType",
  "strategy",
  "status",
]);
const RUN_FILTERS = new Set([
  "planningType",
  "strategy",
  "status",
  "from",
  "to",
  "page",
  "limit",
  "sortBy",
  "sortOrder",
]);
const TIMELINE_FILTERS = new Set(["from", "to", "sectionId", "department"]);
const TRAFFIC_FILTERS = new Set(["from", "to", "sectionId"]);

const parseEnum = (value, allowed, fieldName) => {
  if (typeof value !== "string") {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }
  const normalized = value.trim().toUpperCase();
  if (!allowed.has(normalized)) {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }
  return normalized;
};

const parsePositiveInteger = (value, fieldName) => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }
  return parsed;
};

const parseDate = (value, fieldName) => {
  try {
    return parseTrafficTimestamp(value, fieldName);
  } catch {
    throw createHttpError(400, `${fieldName} must be a full ISO-8601 timestamp with timezone`);
  }
};

const assertSupported = (query, allowed) => {
  const unsupported = Object.keys(query).find((field) => !allowed.has(field));
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported filter`);
  }
};

const parseOptionalRange = (query) => {
  const range = {};
  if (query.from !== undefined) range.from = parseDate(query.from, "from");
  if (query.to !== undefined) range.to = parseDate(query.to, "to");
  if (range.from && range.to && range.from >= range.to) {
    throw createHttpError(400, "from must be before to");
  }
  return range;
};

export const parsePlanningReadId = (value, label) => {
  if (typeof value !== "string" || !value.trim() || value.length > 128) {
    throw createHttpError(400, `${label} must be a non-empty string`);
  }
  return value.trim();
};

export const parsePlanningRunListQuery = (query) => {
  assertSupported(query, RUN_FILTERS);
  const parsed = {
    page: query.page === undefined ? 1 : parsePositiveInteger(query.page, "page"),
    limit: query.limit === undefined ? 20 : parsePositiveInteger(query.limit, "limit"),
    sortBy: query.sortBy === undefined ? "createdAt" : query.sortBy,
    sortOrder: query.sortOrder === undefined ? "desc" : query.sortOrder,
    ...parseOptionalRange(query),
  };
  if (parsed.limit > 100) throw createHttpError(400, "limit cannot exceed 100");
  if (!RUN_SORT_FIELDS.has(parsed.sortBy)) throw createHttpError(400, "Invalid sortBy");
  if (!["asc", "desc"].includes(parsed.sortOrder)) {
    throw createHttpError(400, "sortOrder must be asc or desc");
  }
  if (query.planningType !== undefined) {
    parsed.planningType = parseEnum(query.planningType, PLANNING_TYPES, "planningType");
  }
  if (query.strategy !== undefined) {
    parsed.strategy = parseEnum(query.strategy, PLANNING_STRATEGIES, "strategy");
  }
  if (query.status !== undefined) {
    parsed.status = parseEnum(query.status, PLANNING_STATUSES, "status");
  }
  return parsed;
};

export const parseTimelineQuery = (query) => {
  assertSupported(query, TIMELINE_FILTERS);
  const parsed = parseOptionalRange(query);
  if (query.sectionId !== undefined) {
    parsed.sectionId = parsePositiveInteger(query.sectionId, "sectionId");
  }
  if (query.department !== undefined) {
    parsed.department = parseEnum(
      query.department,
      new Set(DEPARTMENTS),
      "department",
    );
  }
  return parsed;
};

export const parseTrafficOverlayQuery = (query) => {
  assertSupported(query, TRAFFIC_FILTERS);
  const parsed = parseOptionalRange(query);
  if (query.sectionId !== undefined) {
    parsed.sectionId = parsePositiveInteger(query.sectionId, "sectionId");
  }
  return parsed;
};

export const resolvePlanRange = (filters, planningRun) => {
  const from = new Date(Math.max(
    (filters.from ?? planningRun.horizonStart).getTime(),
    planningRun.horizonStart.getTime(),
  ));
  const to = new Date(Math.min(
    (filters.to ?? planningRun.horizonEnd).getTime(),
    planningRun.horizonEnd.getTime(),
  ));
  if (from >= to) {
    throw createHttpError(400, "Requested range does not overlap the plan horizon");
  }
  return { from, to };
};
