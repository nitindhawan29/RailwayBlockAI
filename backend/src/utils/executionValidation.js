import { DEPARTMENTS } from "./assetValidation.js";
import createHttpError from "./httpError.js";
import { parsePlanningReadId } from "./planningReadValidation.js";
import { parseTrafficPathOrQueryId, parseTrafficTimestamp } from "./trafficValidation.js";

const hasOwn = (value, key) => Object.hasOwn(value, key);

const assertBody = (body, allowed) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }
  const unsupported = Object.keys(body).find((field) => !allowed.has(field));
  if (unsupported) throw createHttpError(400, `${unsupported} is not a supported field`);
};

const optionalText = (value, field, maxLength) => {
  if (value === null) return null;
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw createHttpError(400, `${field} must be non-empty text up to ${maxLength} characters`);
  }
  return value.trim();
};

const timestamp = (value, field) => parseTrafficTimestamp(value, field);

export const parseExecutionId = (value, field) => parsePlanningReadId(value, field);

export const parseStartExecutionBody = (body) => {
  const value = body === undefined ? {} : body;
  assertBody(value, new Set(["actualStart", "notes"]));
  return {
    actualStart: hasOwn(value, "actualStart") ? timestamp(value.actualStart, "actualStart") : new Date(),
    notes: hasOwn(value, "notes") ? optionalText(value.notes, "notes", 2000) : null,
  };
};

export const parseCompleteExecutionBody = (body) => {
  const value = body === undefined ? {} : body;
  assertBody(value, new Set(["actualEnd", "notes"]));
  return {
    actualEnd: hasOwn(value, "actualEnd") ? timestamp(value.actualEnd, "actualEnd") : new Date(),
    notes: hasOwn(value, "notes") ? optionalText(value.notes, "notes", 2000) : null,
  };
};

export const parseTaskExecutionBody = (body) => {
  assertBody(body, new Set(["status", "actualEnd", "outputAchievedPct", "issueCode", "notes"]));
  if (body.status !== "COMPLETED") {
    throw createHttpError(400, "status must be COMPLETED");
  }
  if (typeof body.outputAchievedPct !== "number" || !Number.isFinite(body.outputAchievedPct) || body.outputAchievedPct < 0 || body.outputAchievedPct > 100) {
    throw createHttpError(400, "outputAchievedPct must be between 0 and 100");
  }
  if (body.outputAchievedPct !== 100) {
    throw createHttpError(400, "outputAchievedPct must be 100 when completing a task");
  }
  return {
    status: "COMPLETED",
    actualEnd: hasOwn(body, "actualEnd") ? timestamp(body.actualEnd, "actualEnd") : new Date(),
    outputAchievedPct: body.outputAchievedPct,
    issueCode: hasOwn(body, "issueCode") ? optionalText(body.issueCode, "issueCode", 128) : null,
    notes: hasOwn(body, "notes") ? optionalText(body.notes, "notes", 2000) : null,
  };
};

export const parseFeedbackQuery = (query) => {
  const allowed = new Set(["planId", "sectionId", "department", "from", "to", "overrun", "page", "limit"]);
  const unsupported = Object.keys(query).find((field) => !allowed.has(field));
  if (unsupported) throw createHttpError(400, `${unsupported} is not a supported filter`);
  const parsed = {
    page: query.page === undefined ? 1 : parseTrafficPathOrQueryId(query.page, "page"),
    limit: query.limit === undefined ? 20 : parseTrafficPathOrQueryId(query.limit, "limit"),
  };
  if (parsed.limit > 100) throw createHttpError(400, "limit cannot exceed 100");
  if (query.planId !== undefined) parsed.planId = parseExecutionId(query.planId, "planId");
  if (query.sectionId !== undefined) parsed.sectionId = parseTrafficPathOrQueryId(query.sectionId, "sectionId");
  if (query.department !== undefined) {
    const department = typeof query.department === "string" ? query.department.trim().toUpperCase() : "";
    if (!DEPARTMENTS.includes(department)) throw createHttpError(400, "Invalid department");
    parsed.department = department;
  }
  if (query.from !== undefined) parsed.from = timestamp(query.from, "from");
  if (query.to !== undefined) parsed.to = timestamp(query.to, "to");
  if (parsed.from && parsed.to && parsed.from >= parsed.to) throw createHttpError(400, "from must be before to");
  if (query.overrun !== undefined) {
    if (query.overrun !== "true" && query.overrun !== "false") throw createHttpError(400, "overrun must be true or false");
    parsed.overrun = query.overrun === "true";
  }
  return parsed;
};
