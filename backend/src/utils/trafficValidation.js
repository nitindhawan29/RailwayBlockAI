import createHttpError from "./httpError.js";

export const TRAIN_DIRECTIONS = ["UP", "DN"];
export const TRAIN_MOVEMENT_SOURCES = [
  "TIMETABLE",
  "COA",
  "MANUAL",
  "SYNTHETIC",
];
export const FREIGHT_FORECAST_SOURCES = [
  "GOODS_FORECAST",
  "COA",
  "MANUAL",
  "SYNTHETIC",
];

const COMMON_FILTERS = [
  "sectionId",
  "trainId",
  "direction",
  "source",
  "from",
  "to",
  "page",
  "limit",
  "sortBy",
  "sortOrder",
];
const TRAIN_FILTERS = new Set([
  ...COMMON_FILTERS,
  "trainClass",
  "priorityCategory",
]);
const FREIGHT_FILTERS = new Set([...COMMON_FILTERS, "minConfidence"]);
const SORT_FIELDS = ["entryTime", "exitTime", "trainId", "createdAt"];

const TRAIN_CREATE_FIELDS = [
  "movementId",
  "trainId",
  "trainClass",
  "priorityCategory",
  "sectionId",
  "direction",
  "entryTime",
  "exitTime",
  "delayMinutes",
  "source",
];
const TRAIN_PATCH_FIELDS = TRAIN_CREATE_FIELDS.filter(
  (field) => field !== "movementId",
);
const FREIGHT_CREATE_FIELDS = [
  "forecastId",
  "trainId",
  "sectionId",
  "direction",
  "entryTime",
  "exitTime",
  "confidence",
  "delayMinutes",
  "forecastGeneratedAt",
  "source",
];
const FREIGHT_PATCH_FIELDS = FREIGHT_CREATE_FIELDS.filter(
  (field) => field !== "forecastId",
);

const requiredCreateFields = {
  train: ["trainId", "trainClass", "sectionId", "entryTime", "exitTime"],
  freight: ["trainId", "sectionId", "entryTime", "exitTime"],
};

const hasOwn = (object, field) => Object.hasOwn(object, field);

export const normalizeRequiredTrafficText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a non-empty string`);
  }

  return value.trim();
};

export const normalizeOptionalTrafficText = (value, fieldName) => {
  if (value === null) return null;
  return normalizeRequiredTrafficText(value, fieldName);
};

export const parseTrafficEnum = (value, allowedValues, fieldName) => {
  if (typeof value !== "string") {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }

  const normalized = value.trim().toUpperCase();

  if (!allowedValues.includes(normalized)) {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }

  return normalized;
};

export const parseNullableDirection = (value) => {
  if (value === null) return null;
  return parseTrafficEnum(value, TRAIN_DIRECTIONS, "direction");
};

export const parseTrafficTimestamp = (value, fieldName) => {
  if (typeof value !== "string") {
    throw createHttpError(
      400,
      `${fieldName} must be a full ISO timestamp with timezone`,
    );
  }

  const normalized = value.trim();
  const match = normalized.match(
    /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/,
  );

  if (!match) {
    throw createHttpError(
      400,
      `${fieldName} must be a full ISO timestamp with timezone`,
    );
  }

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  const date = new Date(normalized);

  if (
    Number.isNaN(date.getTime()) ||
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    throw createHttpError(
      400,
      `${fieldName} must be a full ISO timestamp with timezone`,
    );
  }

  return date;
};

export const parseTrafficBodySectionId = (value) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw createHttpError(400, "sectionId must be a positive integer");
  }

  return value;
};

export const parseTrafficPathOrQueryId = (value, fieldName) => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }

  return parsed;
};

export const parseDelayMinutes = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw createHttpError(400, "delayMinutes must be a non-negative integer");
  }

  return value;
};

export const parseConfidence = (value, { query = false } = {}) => {
  if (value === null && !query) return null;

  let parsed = value;

  if (query) {
    if (
      typeof value !== "string" ||
      !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)
    ) {
      throw createHttpError(400, "minConfidence must be between 0 and 1");
    }
    parsed = Number(value);
  }

  if (
    typeof parsed !== "number" ||
    !Number.isFinite(parsed) ||
    parsed < 0 ||
    parsed > 1
  ) {
    throw createHttpError(
      400,
      `${query ? "minConfidence" : "confidence"} must be between 0 and 1`,
    );
  }

  return parsed;
};

export const validateTrafficInterval = (entryTime, exitTime) => {
  if (!(entryTime instanceof Date) || !(exitTime instanceof Date)) {
    throw createHttpError(400, "entryTime and exitTime are required");
  }

  if (exitTime.getTime() <= entryTime.getTime()) {
    throw createHttpError(400, "exitTime must be after entryTime");
  }
};

export const validateTrafficBodyFields = (
  body,
  { entity, patch = false },
) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  const allowed =
    entity === "train"
      ? patch
        ? TRAIN_PATCH_FIELDS
        : TRAIN_CREATE_FIELDS
      : patch
        ? FREIGHT_PATCH_FIELDS
        : FREIGHT_CREATE_FIELDS;

  for (const field of Object.keys(body)) {
    if (!allowed.includes(field)) {
      throw createHttpError(400, `${field} is not a supported field`);
    }
  }

  if (patch) {
    if (!Object.keys(body).length) {
      throw createHttpError(400, "At least one editable field is required");
    }
    return;
  }

  for (const field of requiredCreateFields[entity]) {
    if (!hasOwn(body, field)) {
      throw createHttpError(400, `${field} is required`);
    }
  }
};

export const parseTrainMovementBody = (body) => {
  const data = {};

  for (const field of ["movementId", "trainId", "trainClass"]) {
    if (hasOwn(body, field)) {
      data[field] = normalizeRequiredTrafficText(body[field], field);
    }
  }

  if (hasOwn(body, "priorityCategory")) {
    data.priorityCategory = normalizeOptionalTrafficText(
      body.priorityCategory,
      "priorityCategory",
    );
  }

  if (hasOwn(body, "sectionId")) {
    data.sectionId = parseTrafficBodySectionId(body.sectionId);
  }

  if (hasOwn(body, "direction")) {
    data.direction = parseNullableDirection(body.direction);
  }

  for (const field of ["entryTime", "exitTime"]) {
    if (hasOwn(body, field)) {
      data[field] = parseTrafficTimestamp(body[field], field);
    }
  }

  if (hasOwn(body, "delayMinutes")) {
    data.delayMinutes = parseDelayMinutes(body.delayMinutes);
  }

  if (hasOwn(body, "source")) {
    data.source = parseTrafficEnum(
      body.source,
      TRAIN_MOVEMENT_SOURCES,
      "source",
    );
  }

  return data;
};

export const parseFreightForecastBody = (body) => {
  const data = {};

  for (const field of ["forecastId", "trainId"]) {
    if (hasOwn(body, field)) {
      data[field] = normalizeRequiredTrafficText(body[field], field);
    }
  }

  if (hasOwn(body, "sectionId")) {
    data.sectionId = parseTrafficBodySectionId(body.sectionId);
  }

  if (hasOwn(body, "direction")) {
    data.direction = parseNullableDirection(body.direction);
  }

  for (const field of ["entryTime", "exitTime", "forecastGeneratedAt"]) {
    if (hasOwn(body, field)) {
      data[field] = parseTrafficTimestamp(body[field], field);
    }
  }

  if (hasOwn(body, "confidence")) {
    data.confidence = parseConfidence(body.confidence);
  }

  if (hasOwn(body, "delayMinutes")) {
    data.delayMinutes = parseDelayMinutes(body.delayMinutes);
  }

  if (hasOwn(body, "source")) {
    data.source = parseTrafficEnum(
      body.source,
      FREIGHT_FORECAST_SOURCES,
      "source",
    );
  }

  return data;
};

const parseQueryText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a non-empty string`);
  }
  return value.trim();
};

export const parseTrafficListQuery = (query, { entity }) => {
  const allowed = entity === "train" ? TRAIN_FILTERS : FREIGHT_FILTERS;
  const unsupported = Object.keys(query).find((field) => !allowed.has(field));

  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported filter`);
  }

  const parsed = {
    page:
      query.page === undefined
        ? 1
        : parseTrafficPathOrQueryId(query.page, "page"),
    limit:
      query.limit === undefined
        ? 20
        : parseTrafficPathOrQueryId(query.limit, "limit"),
    sortBy: query.sortBy === undefined ? "entryTime" : query.sortBy,
    sortOrder: query.sortOrder === undefined ? "asc" : query.sortOrder,
  };

  if (parsed.limit > 100) {
    throw createHttpError(400, "limit cannot exceed 100");
  }

  if (!SORT_FIELDS.includes(parsed.sortBy)) {
    throw createHttpError(400, "Invalid sortBy");
  }

  if (!["asc", "desc"].includes(parsed.sortOrder)) {
    throw createHttpError(400, "sortOrder must be asc or desc");
  }

  if (query.sectionId !== undefined) {
    parsed.sectionId = parseTrafficPathOrQueryId(query.sectionId, "sectionId");
  }

  for (const field of ["trainId", "trainClass", "priorityCategory"]) {
    if (query[field] !== undefined) {
      parsed[field] = parseQueryText(query[field], field);
    }
  }

  if (query.direction !== undefined) {
    parsed.direction = parseTrafficEnum(
      query.direction,
      TRAIN_DIRECTIONS,
      "direction",
    );
  }

  if (query.source !== undefined) {
    parsed.source = parseTrafficEnum(
      query.source,
      entity === "train"
        ? TRAIN_MOVEMENT_SOURCES
        : FREIGHT_FORECAST_SOURCES,
      "source",
    );
  }

  if (query.from !== undefined) {
    parsed.from = parseTrafficTimestamp(query.from, "from");
  }

  if (query.to !== undefined) {
    parsed.to = parseTrafficTimestamp(query.to, "to");
  }

  if (parsed.from && parsed.to && parsed.from >= parsed.to) {
    throw createHttpError(400, "from must be before to");
  }

  if (query.minConfidence !== undefined) {
    parsed.minConfidence = parseConfidence(query.minConfidence, { query: true });
  }

  return parsed;
};

export const getTrafficWindowWhere = ({ from, to }) => {
  if (from && to) {
    return {
      AND: [{ entryTime: { lt: to } }, { exitTime: { gt: from } }],
    };
  }

  if (from) return { exitTime: { gt: from } };
  if (to) return { entryTime: { lt: to } };
  return {};
};

export const getTrafficOrderBy = ({ sortBy, sortOrder }) => {
  const primary = {
    entryTime: { entryTime: sortOrder },
    exitTime: { exitTime: sortOrder },
    trainId: { trainId: sortOrder },
    createdAt: { createdAt: sortOrder },
  }[sortBy];

  return [primary, { id: "asc" }];
};

export const getOccupancyDurationMin = (entryTime, exitTime) =>
  (new Date(exitTime).getTime() - new Date(entryTime).getTime()) / 60000;
