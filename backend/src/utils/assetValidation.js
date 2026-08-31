import createHttpError from "./httpError.js";

export const DEPARTMENTS = ["ENGINEERING", "ST", "TRD"];
export const ASSET_CONDITIONS = ["GOOD", "FAIR", "POOR", "CRITICAL"];
export const ASSET_SOURCES = ["TMS", "SMMS", "TDMS", "MANUAL", "SYNTHETIC"];

const sourceDepartments = {
  TMS: "ENGINEERING",
  SMMS: "ST",
  TDMS: "TRD",
};

export const normalizeAssetId = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, "assetId must be a non-empty string");
  }

  return value.trim().toUpperCase();
};

export const normalizeAssetType = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, "assetType must be a non-empty string");
  }

  return value.trim();
};

export const normalizeOptionalName = (value) => {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw createHttpError(400, "name must be a string or null");
  }

  return value.trim() || null;
};

export const parseEnum = (value, allowedValues, fieldName) => {
  if (typeof value !== "string") {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }

  const normalized = value.trim().toUpperCase();

  if (!allowedValues.includes(normalized)) {
    throw createHttpError(400, `Invalid ${fieldName}`);
  }

  return normalized;
};

export const parseNullableEnum = (value, allowedValues, fieldName) => {
  if (value === null) {
    return null;
  }

  return parseEnum(value, allowedValues, fieldName);
};

export const parsePositiveInteger = (value, fieldName) => {
  const normalized =
    typeof value === "string" && /^[1-9]\d*$/.test(value.trim())
      ? Number(value.trim())
      : value;

  if (!Number.isSafeInteger(normalized) || normalized <= 0) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }

  return normalized;
};

export const parseOptionalNumber = (value, fieldName) => {
  if (value === null) {
    return null;
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw createHttpError(400, `${fieldName} must be a finite number or null`);
  }

  return value;
};

export const parseOptionalDate = (value, fieldName) => {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a valid date or null`);
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw createHttpError(400, `${fieldName} must be a valid date or null`);
  }

  return date;
};

export const parseBoolean = (value, fieldName) => {
  if (typeof value !== "boolean") {
    throw createHttpError(400, `${fieldName} must be a boolean`);
  }

  return value;
};

export const parseBooleanFilter = (value, fieldName) => {
  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  throw createHttpError(400, `${fieldName} must be true or false`);
};

export const validateKmRange = (kmFrom, kmTo, sectionLength) => {
  if (kmFrom !== null && kmFrom !== undefined && kmFrom < 0) {
    throw createHttpError(400, "kmFrom must be greater than or equal to 0");
  }

  if (kmTo !== null && kmTo !== undefined && kmTo < 0) {
    throw createHttpError(400, "kmTo must be greater than or equal to 0");
  }

  if (
    kmFrom !== null &&
    kmFrom !== undefined &&
    kmTo !== null &&
    kmTo !== undefined &&
    kmFrom > kmTo
  ) {
    throw createHttpError(400, "kmFrom cannot be greater than kmTo");
  }

  if (
    (kmFrom !== null && kmFrom !== undefined && kmFrom > sectionLength) ||
    (kmTo !== null && kmTo !== undefined && kmTo > sectionLength)
  ) {
    throw createHttpError(400, "Asset KM must be within the Section distance");
  }
};

export const validateInspectionScore = (inspectionScore) => {
  if (
    inspectionScore !== null &&
    inspectionScore !== undefined &&
    (inspectionScore < 0 || inspectionScore > 100)
  ) {
    throw createHttpError(400, "inspectionScore must be between 0 and 100");
  }
};

export const validateSourceDepartment = (department, sourceSystem) => {
  const requiredDepartment = sourceDepartments[sourceSystem];

  if (requiredDepartment && requiredDepartment !== department) {
    throw createHttpError(
      400,
      `${sourceSystem} sourceSystem requires ${requiredDepartment} department`,
    );
  }
};
