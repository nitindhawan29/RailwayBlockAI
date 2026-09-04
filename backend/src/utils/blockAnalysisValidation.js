import createHttpError from "./httpError.js";
import { parseTrafficPathOrQueryId } from "./trafficValidation.js";

const REQUEST_FIELDS = [
  "taskIds",
  "corridorCandidateWindowId",
  "resourceMatchAnalysisId",
];

const positiveId = (value, fieldName) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw createHttpError(400, `${fieldName} must be a positive integer`);
  }
  return value;
};

export const parseBlockAnalysisBody = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }
  const unsupported = Object.keys(body).find(
    (field) => !REQUEST_FIELDS.includes(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported field`);
  }
  for (const field of ["taskIds", "corridorCandidateWindowId"]) {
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
  const taskIds = body.taskIds.map((taskId) => {
    if (typeof taskId !== "string" || !taskId.trim() || taskId.length > 128) {
      throw createHttpError(400, "Each taskId must be a non-empty string");
    }
    return taskId.trim();
  });
  if (new Set(taskIds).size !== taskIds.length) {
    throw createHttpError(400, "taskIds must not contain duplicates");
  }

  return {
    taskIds,
    corridorCandidateWindowId: positiveId(
      body.corridorCandidateWindowId,
      "corridorCandidateWindowId",
    ),
    ...(body.resourceMatchAnalysisId !== undefined && {
      resourceMatchAnalysisId: positiveId(
        body.resourceMatchAnalysisId,
        "resourceMatchAnalysisId",
      ),
    }),
  };
};

export const parseBlockAnalysisId = (value) =>
  parseTrafficPathOrQueryId(value, "block analysis ID");

export const parseRefreshBody = (body) => {
  if (body === undefined || body === null) return;
  if (
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length
  ) {
    throw createHttpError(400, "Refresh request body must be empty");
  }
};
