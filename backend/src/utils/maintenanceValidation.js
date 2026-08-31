import createHttpError from "./httpError.js";

export const DEFECT_SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
export const MAINTENANCE_STATUSES = [
  "PENDING",
  "VALIDATED",
  "PLANNED",
  "APPROVED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];
export const MAINTENANCE_SOURCES = [
  "USER_REQUEST",
  "TMS",
  "SMMS",
  "TDMS",
  "SYNTHETIC",
];

const editableFields = [
  "assetId",
  "workType",
  "defectSeverity",
  "dueDate",
  "earliestStart",
  "latestFinish",
  "requestedDurationMin",
  "requestedCrewSize",
  "trafficBlockRequired",
  "machineRequired",
  "disconnectionRequired",
  "powerBlockRequired",
  "towerWagonRequired",
  "remarks",
];

const protectedFields = new Set([
  "taskId",
  "department",
  "division",
  "zone",
  "sectionId",
  "status",
  "sourceSystem",
  "requestedByUserId",
  "validatedAt",
  "validatedByUserId",
  "validatedBy",
  "cancelledAt",
  "cancelledByUserId",
  "cancelledBy",
  "cancellationReason",
  "createdAt",
  "updatedAt",
  "overdueDays",
  "isOverdue",
  "allowedActions",
  "section",
  "asset",
  "requestedBy",
  "assetDbId",
  "assetName",
  "assetType",
  "assetDepartment",
  "assetSectionId",
  "isActive",
  "condition",
  "inspectionScore",
  "kmFrom",
  "kmTo",
  "fromStation",
  "toStation",
  "priorityScore",
  "failureRisk",
  "predictedDuration",
  "overrunProbability",
]);

const requiredCreateFields = [
  "assetId",
  "workType",
  "defectSeverity",
  "dueDate",
  "earliestStart",
  "latestFinish",
  "requestedDurationMin",
];

const hasOwn = (object, field) => Object.hasOwn(object, field);

export const validateMaintenanceBodyFields = (body, { patch = false } = {}) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  for (const field of Object.keys(body)) {
    if (protectedFields.has(field)) {
      throw createHttpError(400, `${field} is a protected field`);
    }

    if (!editableFields.includes(field)) {
      throw createHttpError(400, `${field} is not a supported field`);
    }
  }

  if (patch) {
    if (!editableFields.some((field) => hasOwn(body, field))) {
      throw createHttpError(400, "At least one editable field is required");
    }

    return;
  }

  for (const field of requiredCreateFields) {
    if (!hasOwn(body, field)) {
      throw createHttpError(400, `${field} is required`);
    }
  }
};

export const normalizeRequiredText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a non-empty string`);
  }

  return value.trim();
};

export const normalizeOptionalText = (value, fieldName) => {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw createHttpError(400, `${fieldName} must be a string or null`);
  }

  return value.trim() || null;
};

export const parseMaintenanceEnum = (value, allowedValues, fieldName) => {
  if (typeof value !== "string") {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }

  const normalized = value.trim().toUpperCase();

  if (!allowedValues.includes(normalized)) {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }

  return normalized;
};

export const parseRequiredDate = (value, fieldName) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(
      value.trim(),
    )
  ) {
    throw createHttpError(400, `${fieldName} must be a valid date`);
  }

  const normalized = value.trim();
  const [year, month, day] = normalized
    .slice(0, 10)
    .split("-")
    .map(Number);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  const date = new Date(normalized);

  if (
    Number.isNaN(date.getTime()) ||
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    throw createHttpError(400, `${fieldName} must be a valid date`);
  }

  return date;
};

export const parsePositiveInteger = (value, fieldName) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }

  return value;
};

export const parseOptionalPositiveInteger = (value, fieldName) => {
  if (value === null) {
    return null;
  }

  return parsePositiveInteger(value, fieldName);
};

export const parseBoolean = (value, fieldName) => {
  if (typeof value !== "boolean") {
    throw createHttpError(400, `${fieldName} must be a boolean`);
  }

  return value;
};

export const validateMaintenanceDates = ({
  earliestStart,
  latestFinish,
  dueDate,
}) => {
  if (earliestStart.getTime() >= latestFinish.getTime()) {
    throw createHttpError(400, "earliestStart must be before latestFinish");
  }

  if (latestFinish.getTime() > dueDate.getTime()) {
    throw createHttpError(400, "latestFinish cannot be after dueDate");
  }
};

export const validateDepartmentRequirements = (department, fields) => {
  const meaningfulMachine =
    typeof fields.machineRequired === "string" &&
    Boolean(fields.machineRequired.trim());

  if (department === "ENGINEERING") {
    if (
      fields.disconnectionRequired === true ||
      fields.powerBlockRequired === true ||
      fields.towerWagonRequired === true
    ) {
      throw createHttpError(
        400,
        "Engineering requests contain contradictory department fields",
      );
    }

    return;
  }

  if (department === "ST") {
    if (
      meaningfulMachine ||
      fields.powerBlockRequired === true ||
      fields.towerWagonRequired === true
    ) {
      throw createHttpError(
        400,
        "S&T requests contain contradictory department fields",
      );
    }

    return;
  }

  if (department === "TRD") {
    if (meaningfulMachine || fields.disconnectionRequired === true) {
      throw createHttpError(
        400,
        "TRD requests contain contradictory department fields",
      );
    }
  }
};

export const parseMaintenanceBusinessFields = (body) => {
  const data = {};

  if (hasOwn(body, "workType")) {
    data.workType = normalizeRequiredText(body.workType, "workType");
  }

  if (hasOwn(body, "defectSeverity")) {
    data.defectSeverity = parseMaintenanceEnum(
      body.defectSeverity,
      DEFECT_SEVERITIES,
      "defectSeverity",
    );
  }

  for (const field of ["dueDate", "earliestStart", "latestFinish"]) {
    if (hasOwn(body, field)) {
      data[field] = parseRequiredDate(body[field], field);
    }
  }

  if (hasOwn(body, "requestedDurationMin")) {
    data.requestedDurationMin = parsePositiveInteger(
      body.requestedDurationMin,
      "requestedDurationMin",
    );
  }

  if (hasOwn(body, "requestedCrewSize")) {
    data.requestedCrewSize = parseOptionalPositiveInteger(
      body.requestedCrewSize,
      "requestedCrewSize",
    );
  }

  for (const field of [
    "trafficBlockRequired",
    "disconnectionRequired",
    "powerBlockRequired",
    "towerWagonRequired",
  ]) {
    if (hasOwn(body, field)) {
      data[field] = parseBoolean(body[field], field);
    }
  }

  if (hasOwn(body, "machineRequired")) {
    data.machineRequired = normalizeOptionalText(
      body.machineRequired,
      "machineRequired",
    );
  }

  if (hasOwn(body, "remarks")) {
    data.remarks = normalizeOptionalText(body.remarks, "remarks");
  }

  return data;
};
