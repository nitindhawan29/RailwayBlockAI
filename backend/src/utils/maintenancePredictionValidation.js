import { DEPARTMENTS, parsePositiveInteger } from "./assetValidation.js";
import createHttpError from "./httpError.js";
import {
  DEFECT_SEVERITIES,
  parseMaintenanceEnum,
} from "./maintenanceValidation.js";

export const PRIORITY_CLASSES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
export const FAILURE_RISK_CLASSES = ["LOW", "MEDIUM", "HIGH"];
export const MAX_PREDICTION_BATCH_SIZE = 100;

const allowedBoardFilters = new Set([
  "department",
  "priorityClass",
  "riskClass",
  "defectSeverity",
  "sectionId",
  "workType",
  "overdue",
  "search",
  "page",
  "limit",
]);

const parseQueryInteger = (value, fieldName) => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }
  return parsePositiveInteger(Number(value), fieldName);
};

const parseQueryText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a non-empty string`);
  }
  const normalized = value.trim();
  if (normalized.length > 200) {
    throw createHttpError(400, `${fieldName} cannot exceed 200 characters`);
  }
  return normalized;
};

const parseQueryBoolean = (value, fieldName) => {
  if (value === "true") return true;
  if (value === "false") return false;
  throw createHttpError(400, `${fieldName} must be true or false`);
};

export const parsePriorityBoardQuery = (query) => {
  const unsupported = Object.keys(query).find(
    (field) => !allowedBoardFilters.has(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported filter`);
  }

  const parsed = {
    page: query.page === undefined ? 1 : parseQueryInteger(query.page, "page"),
    limit:
      query.limit === undefined ? 20 : parseQueryInteger(query.limit, "limit"),
  };
  if (parsed.limit > 100) {
    throw createHttpError(400, "limit cannot exceed 100");
  }

  if (query.department !== undefined) {
    parsed.department = parseMaintenanceEnum(
      query.department,
      DEPARTMENTS,
      "department",
    );
  }
  if (query.priorityClass !== undefined) {
    parsed.priorityClass = parseMaintenanceEnum(
      query.priorityClass,
      PRIORITY_CLASSES,
      "priorityClass",
    );
  }
  if (query.riskClass !== undefined) {
    parsed.riskClass = parseMaintenanceEnum(
      query.riskClass,
      FAILURE_RISK_CLASSES,
      "riskClass",
    );
  }
  if (query.defectSeverity !== undefined) {
    parsed.defectSeverity = parseMaintenanceEnum(
      query.defectSeverity,
      DEFECT_SEVERITIES,
      "defectSeverity",
    );
  }
  if (query.sectionId !== undefined) {
    parsed.sectionId = parseQueryInteger(query.sectionId, "sectionId");
  }
  if (query.workType !== undefined) {
    parsed.workType = parseQueryText(query.workType, "workType");
  }
  if (query.search !== undefined) {
    parsed.search = parseQueryText(query.search, "search");
  }
  if (query.overdue !== undefined) {
    parsed.overdue = parseQueryBoolean(query.overdue, "overdue");
  }

  return parsed;
};

export const parsePredictionBatchBody = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  const unsupported = Object.keys(body).find(
    (field) => !["taskIds", "scope"].includes(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported field`);
  }
  if (Object.hasOwn(body, "taskIds") === Object.hasOwn(body, "scope")) {
    throw createHttpError(400, "Provide exactly one of taskIds or scope");
  }

  if (Object.hasOwn(body, "scope")) {
    if (body.scope !== "VALIDATED") {
      throw createHttpError(400, "scope must be VALIDATED");
    }
    return { scope: "VALIDATED" };
  }

  if (!Array.isArray(body.taskIds) || body.taskIds.length === 0) {
    throw createHttpError(400, "taskIds must be a non-empty array");
  }
  if (body.taskIds.length > MAX_PREDICTION_BATCH_SIZE) {
    throw createHttpError(
      400,
      `taskIds cannot contain more than ${MAX_PREDICTION_BATCH_SIZE} items`,
    );
  }

  const taskIds = body.taskIds.map((id) =>
    parsePositiveInteger(id, "task ID"),
  );
  if (new Set(taskIds).size !== taskIds.length) {
    throw createHttpError(400, "taskIds cannot contain duplicates");
  }

  return { taskIds };
};
