import createHttpError from "./httpError.js";

const MAX_TEXT_LENGTH = 2000;

const assertBody = (body, allowedFields) => {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be an object");
  }
  const unsupported = Object.keys(body).find((field) => !allowedFields.has(field));
  if (unsupported) throw createHttpError(400, `${unsupported} is not supported`);
  return body;
};

const optionalText = (value, fieldName) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw createHttpError(400, `${fieldName} must be a string`);
  const normalized = value.trim();
  if (!normalized) return null;
  if (normalized.length > MAX_TEXT_LENGTH) {
    throw createHttpError(400, `${fieldName} cannot exceed ${MAX_TEXT_LENGTH} characters`);
  }
  return normalized;
};

export const parsePlanRemarks = (body) => {
  const parsed = assertBody(body, new Set(["remarks"]));
  return optionalText(parsed.remarks, "remarks");
};

export const parsePlanRejection = (body) => {
  const parsed = assertBody(body, new Set(["reason"]));
  const reason = optionalText(parsed.reason, "reason");
  if (!reason) throw createHttpError(400, "reason is required");
  return reason;
};
