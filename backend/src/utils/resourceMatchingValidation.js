import createHttpError from "./httpError.js";
import { parseTrafficPathOrQueryId } from "./trafficValidation.js";

const REQUEST_FIELDS = ["taskIds", "corridorCandidateWindowId"];

export const parseResourceMatchingBody = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  const unsupported = Object.keys(body).find(
    (field) => !REQUEST_FIELDS.includes(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported field`);
  }
  for (const field of REQUEST_FIELDS) {
    if (!Object.hasOwn(body, field)) {
      throw createHttpError(400, `${field} is required`);
    }
  }

  if (
    !Array.isArray(body.taskIds) ||
    body.taskIds.length === 0 ||
    body.taskIds.length > 100
  ) {
    throw createHttpError(400, "taskIds must be a non-empty array");
  }
  const taskIds = body.taskIds.map((value) => {
    if (typeof value !== "string" || !value.trim() || value.length > 128) {
      throw createHttpError(400, "Each taskId must be a non-empty string");
    }
    return value.trim();
  });
  if (new Set(taskIds).size !== taskIds.length) {
    throw createHttpError(400, "taskIds must not contain duplicates");
  }

  if (
    !Number.isSafeInteger(body.corridorCandidateWindowId) ||
    body.corridorCandidateWindowId <= 0
  ) {
    throw createHttpError(
      400,
      "corridorCandidateWindowId must be a positive integer",
    );
  }

  return {
    taskIds,
    corridorCandidateWindowId: body.corridorCandidateWindowId,
  };
};

export const parseResourceMatchAnalysisId = (value) =>
  parseTrafficPathOrQueryId(value, "resource match analysis ID");
