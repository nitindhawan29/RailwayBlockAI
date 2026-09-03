import createHttpError from "./httpError.js";
import {
  parseTrafficPathOrQueryId,
  parseTrafficTimestamp,
} from "./trafficValidation.js";

const REQUEST_FIELDS = [
  "sectionId",
  "blockDurationMin",
  "planningStart",
  "planningEnd",
];

const required = (body, field) => {
  if (!Object.hasOwn(body, field)) {
    throw createHttpError(400, `${field} is required`);
  }
};

export const parseCorridorWindowBody = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  const unsupported = Object.keys(body).find(
    (field) => !REQUEST_FIELDS.includes(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported field`);
  }
  REQUEST_FIELDS.forEach((field) => required(body, field));

  if (!Number.isSafeInteger(body.sectionId) || body.sectionId <= 0) {
    throw createHttpError(400, "sectionId must be a positive integer");
  }
  if (
    !Number.isSafeInteger(body.blockDurationMin) ||
    body.blockDurationMin <= 0
  ) {
    throw createHttpError(
      400,
      "blockDurationMin must be a positive integer",
    );
  }

  const planningStart = parseTrafficTimestamp(
    body.planningStart,
    "planningStart",
  );
  const planningEnd = parseTrafficTimestamp(body.planningEnd, "planningEnd");
  if (planningStart >= planningEnd) {
    throw createHttpError(400, "planningStart must be before planningEnd");
  }

  const horizonDurationMin =
    (planningEnd.getTime() - planningStart.getTime()) / 60000;
  if (body.blockDurationMin > horizonDurationMin) {
    throw createHttpError(
      400,
      "blockDurationMin cannot exceed the planning horizon",
    );
  }

  return {
    sectionId: body.sectionId,
    blockDurationMin: body.blockDurationMin,
    planningStart,
    planningEnd,
  };
};

export const parseCorridorAnalysisId = (value) =>
  parseTrafficPathOrQueryId(value, "corridor analysis ID");
