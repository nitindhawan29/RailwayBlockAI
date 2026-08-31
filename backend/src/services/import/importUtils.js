export class ImportRowError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ImportRowError";
    this.code = code;
  }
}

const nullTokens = new Set(["", "NULL", "N/A", "NA", "NONE"]);

export const isNullishValue = (value) =>
  value === null ||
  value === undefined ||
  nullTokens.has(String(value).trim().toUpperCase());

export const requiredString = (value, fieldName) => {
  if (isNullishValue(value)) {
    throw new ImportRowError("REQUIRED_VALUE_MISSING", `${fieldName} is required`);
  }
  return String(value).trim();
};

export const optionalString = (value) =>
  isNullishValue(value) ? null : String(value).trim();

export const parseInteger = (value, fieldName, { nullable = false } = {}) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError("INVALID_INTEGER", `${fieldName} must be an integer`);
  }
  const text = String(value).trim();
  if (!/^-?\d+$/.test(text)) {
    throw new ImportRowError("INVALID_INTEGER", `${fieldName} must be an integer`);
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) {
    throw new ImportRowError("INVALID_INTEGER", `${fieldName} must be an integer`);
  }
  return parsed;
};

export const parseFloatValue = (
  value,
  fieldName,
  { nullable = false } = {},
) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError("INVALID_FLOAT", `${fieldName} must be a number`);
  }
  const parsed = Number(String(value).trim());
  if (!Number.isFinite(parsed)) {
    throw new ImportRowError("INVALID_FLOAT", `${fieldName} must be a number`);
  }
  return parsed;
};

const trueValues = new Set(["TRUE", "1", "YES", "Y"]);
const falseValues = new Set(["FALSE", "0", "NO", "N"]);

export const parseBooleanValue = (
  value,
  fieldName,
  { nullable = false } = {},
) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError("INVALID_BOOLEAN", `${fieldName} must be a boolean`);
  }
  const normalized = String(value).trim().toUpperCase();
  if (trueValues.has(normalized)) return true;
  if (falseValues.has(normalized)) return false;
  throw new ImportRowError("INVALID_BOOLEAN", `${fieldName} must be a boolean`);
};

export const parseDateValue = (value, fieldName, { nullable = false } = {}) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError("INVALID_DATE", `${fieldName} must be YYYY-MM-DD`);
  }
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new ImportRowError("INVALID_DATE", `${fieldName} must be YYYY-MM-DD`);
  }
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new ImportRowError("INVALID_DATE", `${fieldName} must be a valid date`);
  }
  return text;
};

export const parseDateTimeValue = (
  value,
  fieldName,
  { nullable = false } = {},
) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError(
      "INVALID_DATETIME",
      `${fieldName} must be an ISO 8601 DateTime`,
    );
  }
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    throw new ImportRowError(
      "INVALID_DATETIME",
      `${fieldName} must be an ISO 8601 DateTime`,
    );
  }
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    throw new ImportRowError(
      "INVALID_DATETIME",
      `${fieldName} must be a valid ISO 8601 DateTime`,
    );
  }
  return date;
};

export const parseTimeValue = (value, fieldName, { nullable = false } = {}) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError("INVALID_TIME", `${fieldName} must be HH:mm`);
  }
  const text = String(value).trim();
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)) {
    throw new ImportRowError("INVALID_TIME", `${fieldName} must be HH:mm`);
  }
  return text;
};

export const parseTimeRangeValue = (
  value,
  fieldName,
  { nullable = false } = {},
) => {
  if (isNullishValue(value)) {
    if (nullable) return null;
    throw new ImportRowError(
      "INVALID_TIME_RANGE",
      `${fieldName} must be HH:mm-HH:mm`,
    );
  }
  const parts = String(value).trim().split("-");
  if (parts.length !== 2) {
    throw new ImportRowError(
      "INVALID_TIME_RANGE",
      `${fieldName} must be HH:mm-HH:mm`,
    );
  }
  return {
    from: parseTimeValue(parts[0], fieldName),
    to: parseTimeValue(parts[1], fieldName),
  };
};

export const enumValue = (value, fieldName, aliases) => {
  const normalized = requiredString(value, fieldName).toUpperCase();
  const mapped = aliases[normalized];
  if (!mapped) {
    throw new ImportRowError(
      "UNKNOWN_ENUM_VALUE",
      `Unknown ${fieldName}: ${String(value).trim()}`,
    );
  }
  return mapped;
};

export const DEPARTMENT_ALIASES = {
  ENGINEERING: "ENGINEERING",
  "S&T": "ST",
  ST: "ST",
  TRD: "TRD",
};

export const RESOURCE_TYPE_ALIASES = {
  "MAINTENANCE CREW": "MAINTENANCE_CREW",
  "TAMPING MACHINE": "TAMPING_MACHINE",
  BCM: "BCM",
  "TOWER WAGON": "TOWER_WAGON",
};

export const RESOURCE_STATUS_ALIASES = {
  AVAILABLE: "AVAILABLE",
  "IN USE": "IN_USE",
  "UNDER MAINTENANCE": "UNDER_MAINTENANCE",
  "OUT OF SERVICE": "OUT_OF_SERVICE",
};

export const DEFECT_SEVERITY_ALIASES = {
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  CRITICAL: "CRITICAL",
};

export const DIRECTION_ALIASES = { UP: "UP", DN: "DN" };

export const normalizeSkills = (value) => {
  if (isNullishValue(value)) return [];
  return [
    ...new Set(
      String(value)
        .split(",")
        .map((skill) => skill.trim().toUpperCase().replace(/\s+/g, "_"))
        .filter(Boolean),
    ),
  ];
};
