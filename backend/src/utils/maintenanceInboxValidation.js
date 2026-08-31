import { DEPARTMENTS, normalizeAssetId } from "./assetValidation.js";
import createHttpError from "./httpError.js";
import {
  DEFECT_SEVERITIES,
  MAINTENANCE_SOURCES,
  MAINTENANCE_STATUSES,
  parseMaintenanceEnum,
  parseRequiredDate,
} from "./maintenanceValidation.js";

const allowedFilters = new Set([
  "status",
  "department",
  "defectSeverity",
  "sectionId",
  "assetId",
  "workType",
  "sourceSystem",
  "overdue",
  "dueFrom",
  "dueTo",
  "mine",
  "search",
  "page",
  "limit",
  "sortBy",
  "sortOrder",
]);

const sortFields = ["dueDate", "createdAt", "updatedAt"];

const parseQueryInteger = (value, fieldName) => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }

  return parsed;
};

const parseQueryBoolean = (value, fieldName) => {
  if (value === "true") return true;
  if (value === "false") return false;
  throw createHttpError(400, `${fieldName} must be true or false`);
};

const parseRequiredQueryText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(400, `${fieldName} must be a non-empty string`);
  }

  return value.trim();
};

export const parseMaintenanceInboxQuery = (query) => {
  const unsupportedFilter = Object.keys(query).find(
    (field) => !allowedFilters.has(field),
  );

  if (unsupportedFilter) {
    throw createHttpError(400, `${unsupportedFilter} is not a supported filter`);
  }

  const parsed = {
    page: query.page === undefined ? 1 : parseQueryInteger(query.page, "page"),
    limit:
      query.limit === undefined ? 20 : parseQueryInteger(query.limit, "limit"),
    sortBy: query.sortBy === undefined ? "dueDate" : query.sortBy,
    sortOrder: query.sortOrder === undefined ? "asc" : query.sortOrder,
  };

  if (parsed.limit > 100) {
    throw createHttpError(400, "limit cannot exceed 100");
  }

  if (!sortFields.includes(parsed.sortBy)) {
    throw createHttpError(400, "Invalid sortBy");
  }

  if (!["asc", "desc"].includes(parsed.sortOrder)) {
    throw createHttpError(400, "sortOrder must be asc or desc");
  }

  if (query.status !== undefined) {
    parsed.status = parseMaintenanceEnum(
      query.status,
      MAINTENANCE_STATUSES,
      "status",
    );
  }

  if (query.department !== undefined) {
    parsed.department = parseMaintenanceEnum(
      query.department,
      DEPARTMENTS,
      "department",
    );
  }

  if (query.defectSeverity !== undefined) {
    parsed.defectSeverity = parseMaintenanceEnum(
      query.defectSeverity,
      DEFECT_SEVERITIES,
      "defectSeverity",
    );
  }

  if (query.sourceSystem !== undefined) {
    parsed.sourceSystem = parseMaintenanceEnum(
      query.sourceSystem,
      MAINTENANCE_SOURCES,
      "sourceSystem",
    );
  }

  if (query.sectionId !== undefined) {
    parsed.sectionId = parseQueryInteger(query.sectionId, "sectionId");
  }

  if (query.assetId !== undefined) {
    parsed.assetId = normalizeAssetId(query.assetId);
  }

  if (query.workType !== undefined) {
    parsed.workType = parseRequiredQueryText(query.workType, "workType");
  }

  if (query.overdue !== undefined) {
    parsed.overdue = parseQueryBoolean(query.overdue, "overdue");
  }

  if (query.mine !== undefined) {
    parsed.mine = parseQueryBoolean(query.mine, "mine");
  }

  if (query.search !== undefined) {
    parsed.search = parseRequiredQueryText(query.search, "search");
  }

  if (query.dueFrom !== undefined) {
    parsed.dueFrom = parseRequiredDate(query.dueFrom, "dueFrom");
  }

  if (query.dueTo !== undefined) {
    parsed.dueTo = parseRequiredDate(query.dueTo, "dueTo");

    if (/^\d{4}-\d{2}-\d{2}$/.test(query.dueTo)) {
      parsed.dueTo = new Date(parsed.dueTo.getTime() + 86400000 - 1);
    }
  }

  if (parsed.dueFrom && parsed.dueTo && parsed.dueFrom > parsed.dueTo) {
    throw createHttpError(400, "dueFrom cannot be after dueTo");
  }

  return parsed;
};

export const getMaintenanceOrderBy = ({ sortBy, sortOrder }) => {
  if (sortBy === "dueDate") {
    return [{ dueDate: sortOrder }, { createdAt: "desc" }, { id: "desc" }];
  }

  return [{ [sortBy]: sortOrder }, { id: "desc" }];
};
