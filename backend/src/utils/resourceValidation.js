import {
  DEPARTMENTS,
  normalizeOptionalName,
  parseBoolean,
  parseBooleanFilter,
  parseEnum,
  parseNullableEnum,
  parsePositiveInteger,
} from "./assetValidation.js";
import createHttpError from "./httpError.js";
import { parseTrafficTimestamp } from "./trafficValidation.js";

export const RESOURCE_TYPES = [
  "MAINTENANCE_CREW",
  "TAMPING_MACHINE",
  "BCM",
  "TOWER_WAGON",
];
export const RESOURCE_STATUSES = [
  "AVAILABLE",
  "IN_USE",
  "UNDER_MAINTENANCE",
  "OUT_OF_SERVICE",
];
export const RESOURCE_SOURCES = ["MANUAL", "SYNTHETIC", "IMPORTED"];

const RESOURCE_CREATE_FIELDS = [
  "resourceId",
  "name",
  "resourceType",
  "department",
  "baseStationId",
  "currentStationId",
  "skills",
  "capacity",
  "status",
  "isActive",
  "source",
];
const RESOURCE_LIST_FIELDS = new Set([
  "resourceType",
  "department",
  "baseStationId",
  "currentStationId",
  "status",
  "isActive",
  "search",
  "page",
  "limit",
  "sortBy",
  "sortOrder",
]);
const RESOURCE_SORT_FIELDS = [
  "resourceId",
  "name",
  "resourceType",
  "department",
  "status",
  "capacity",
  "createdAt",
];
const AVAILABILITY_FIELDS = ["availableFrom", "availableTo", "note"];
const AVAILABILITY_FILTERS = new Set(["from", "to"]);
const hasOwn = (object, field) => Object.hasOwn(object, field);

const validateObjectAndFields = (body, allowedFields) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  const unsupported = Object.keys(body).find(
    (field) => !allowedFields.includes(field),
  );

  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported field`);
  }
};

export const normalizeResourceId = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, "resourceId must be a non-empty string");
  }
  return value.trim().toUpperCase();
};

export const normalizeSkills = (value) => {
  if (!Array.isArray(value)) {
    throw createHttpError(400, "skills must be an array of non-empty strings");
  }

  const normalized = value.map((skill) => {
    if (typeof skill !== "string" || !skill.trim()) {
      throw createHttpError(400, "skills must contain only non-empty strings");
    }
    return skill.trim().toUpperCase();
  });

  return [...new Set(normalized)];
};

export const parseCapacity = (value) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw createHttpError(400, "capacity must be a positive integer");
  }
  return value;
};

export const validateResourceTypeDepartment = (resourceType, department) => {
  const requiredDepartment = {
    TAMPING_MACHINE: "ENGINEERING",
    BCM: "ENGINEERING",
    TOWER_WAGON: "TRD",
  }[resourceType];

  if (requiredDepartment && department !== requiredDepartment) {
    throw createHttpError(
      400,
      `${resourceType} requires ${requiredDepartment} department`,
    );
  }
};

export const validateResourceBodyFields = (body, { patch = false } = {}) => {
  validateObjectAndFields(body, RESOURCE_CREATE_FIELDS);

  if (patch) {
    if (!Object.keys(body).length) {
      throw createHttpError(400, "At least one editable field is required");
    }
    return;
  }

  for (const field of ["resourceId", "resourceType", "baseStationId"]) {
    if (!hasOwn(body, field)) {
      throw createHttpError(400, `${field} is required`);
    }
  }
};

export const parseResourceBody = (body, { create = false } = {}) => {
  const data = {};

  if (hasOwn(body, "resourceId")) {
    data.resourceId = normalizeResourceId(body.resourceId);
  }
  if (hasOwn(body, "name")) {
    data.name = normalizeOptionalName(body.name);
  }
  if (hasOwn(body, "resourceType")) {
    data.resourceType = parseEnum(
      body.resourceType,
      RESOURCE_TYPES,
      "resourceType",
    );
  }
  if (hasOwn(body, "department")) {
    data.department = parseNullableEnum(
      body.department,
      DEPARTMENTS,
      "department",
    );
  }
  if (hasOwn(body, "baseStationId")) {
    data.baseStationId = parsePositiveInteger(
      body.baseStationId,
      "baseStationId",
    );
  }
  if (hasOwn(body, "currentStationId")) {
    data.currentStationId =
      body.currentStationId === null
        ? null
        : parsePositiveInteger(body.currentStationId, "currentStationId");
  }
  if (hasOwn(body, "skills")) {
    data.skills = normalizeSkills(body.skills);
  } else if (create) {
    data.skills = [];
  }
  if (hasOwn(body, "capacity")) {
    data.capacity = parseCapacity(body.capacity);
  }
  if (hasOwn(body, "status")) {
    data.status = parseEnum(body.status, RESOURCE_STATUSES, "status");
  }
  if (hasOwn(body, "isActive")) {
    data.isActive = parseBoolean(body.isActive, "isActive");
  }
  if (hasOwn(body, "source")) {
    data.source = parseEnum(body.source, RESOURCE_SOURCES, "source");
  }

  return data;
};

const parseQueryText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a non-empty string`);
  }
  return value.trim();
};

export const parseResourceListQuery = (query) => {
  const unsupported = Object.keys(query).find(
    (field) => !RESOURCE_LIST_FIELDS.has(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported filter`);
  }

  const parsed = {
    page:
      query.page === undefined
        ? 1
        : parsePositiveInteger(query.page, "page"),
    limit:
      query.limit === undefined
        ? 20
        : parsePositiveInteger(query.limit, "limit"),
    sortBy: query.sortBy === undefined ? "resourceId" : query.sortBy,
    sortOrder: query.sortOrder === undefined ? "asc" : query.sortOrder,
  };

  if (parsed.limit > 100) {
    throw createHttpError(400, "limit cannot exceed 100");
  }
  if (!RESOURCE_SORT_FIELDS.includes(parsed.sortBy)) {
    throw createHttpError(400, "Invalid sortBy");
  }
  if (!["asc", "desc"].includes(parsed.sortOrder)) {
    throw createHttpError(400, "sortOrder must be asc or desc");
  }

  if (query.resourceType !== undefined) {
    parsed.resourceType = parseEnum(
      query.resourceType,
      RESOURCE_TYPES,
      "resourceType",
    );
  }
  if (query.department !== undefined) {
    parsed.department = parseEnum(
      query.department,
      DEPARTMENTS,
      "department",
    );
  }
  for (const field of ["baseStationId", "currentStationId"]) {
    if (query[field] !== undefined) {
      parsed[field] = parsePositiveInteger(query[field], field);
    }
  }
  if (query.status !== undefined) {
    parsed.status = parseEnum(query.status, RESOURCE_STATUSES, "status");
  }
  if (query.isActive !== undefined) {
    parsed.isActive = parseBooleanFilter(query.isActive, "isActive");
  }
  if (query.search !== undefined) {
    parsed.search = parseQueryText(query.search, "search");
  }

  return parsed;
};

export const getResourceOrderBy = ({ sortBy, sortOrder }) => [
  { [sortBy]: sortOrder },
  { id: "asc" },
];

export const validateAvailabilityBodyFields = (
  body,
  { patch = false } = {},
) => {
  validateObjectAndFields(body, AVAILABILITY_FIELDS);

  if (patch) {
    if (!Object.keys(body).length) {
      throw createHttpError(400, "At least one editable field is required");
    }
    return;
  }

  for (const field of ["availableFrom", "availableTo"]) {
    if (!hasOwn(body, field)) {
      throw createHttpError(400, `${field} is required`);
    }
  }
};

const normalizeAvailabilityNote = (value) => {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw createHttpError(400, "note must be a string or null");
  }
  return value.trim() || null;
};

export const parseAvailabilityBody = (body) => {
  const data = {};
  for (const field of ["availableFrom", "availableTo"]) {
    if (hasOwn(body, field)) {
      data[field] = parseTrafficTimestamp(body[field], field);
    }
  }
  if (hasOwn(body, "note")) {
    data.note = normalizeAvailabilityNote(body.note);
  }
  return data;
};

export const validateAvailabilityInterval = (availableFrom, availableTo) => {
  if (!(availableFrom instanceof Date) || !(availableTo instanceof Date)) {
    throw createHttpError(400, "availableFrom and availableTo are required");
  }
  if (availableTo.getTime() <= availableFrom.getTime()) {
    throw createHttpError(400, "availableTo must be after availableFrom");
  }
};

export const parseAvailabilityQuery = (query) => {
  const unsupported = Object.keys(query).find(
    (field) => !AVAILABILITY_FILTERS.has(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported filter`);
  }

  const parsed = {};
  if (query.from !== undefined) {
    parsed.from = parseTrafficTimestamp(query.from, "from");
  }
  if (query.to !== undefined) {
    parsed.to = parseTrafficTimestamp(query.to, "to");
  }
  if (parsed.from && parsed.to && parsed.from >= parsed.to) {
    throw createHttpError(400, "from must be before to");
  }
  return parsed;
};

export const getAvailabilityWindowWhere = ({ from, to }) => {
  if (from && to) {
    return {
      AND: [{ availableFrom: { lt: to } }, { availableTo: { gt: from } }],
    };
  }
  if (from) return { availableTo: { gt: from } };
  if (to) return { availableFrom: { lt: to } };
  return {};
};

export const getAvailabilityDurationMin = (availableFrom, availableTo) =>
  (new Date(availableTo).getTime() - new Date(availableFrom).getTime()) / 60000;

export const getNextAvailableAt = (
  availability,
  referenceTime = new Date(),
) => {
  const reference = new Date(referenceTime).getTime();
  const next = availability
    .filter(({ availableFrom }) => new Date(availableFrom).getTime() >= reference)
    .sort(
      (left, right) =>
        new Date(left.availableFrom).getTime() -
        new Date(right.availableFrom).getTime(),
    )[0];
  return next?.availableFrom || null;
};
