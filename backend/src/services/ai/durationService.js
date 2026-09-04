import { getAiConfig } from "../../config/ai.js";
import { getAiClient } from "./aiClient.js";
import { createAiError } from "./aiErrors.js";
import {
  validateModelVersion,
  validatePredictionEnvelope,
  validateReasons,
} from "./aiPredictionValidation.js";

const badResponse = () => {
  throw createAiError("AI_BAD_RESPONSE");
};

export const validateDurationResponse = (body) => {
  validatePredictionEnvelope(body, "duration_model");
  if (
    typeof body.predictedDurationMin !== "number" ||
    !Number.isFinite(body.predictedDurationMin) ||
    body.predictedDurationMin <= 0
  ) {
    return badResponse();
  }
  // CandidateBlockAnalysis persists whole minutes; future fractional model
  // outputs are normalized once using nearest-minute rounding.
  const predictedDurationMin = Math.round(body.predictedDurationMin);
  if (predictedDurationMin <= 0) return badResponse();

  return {
    predictedDurationMin,
    durationDrivers: validateReasons(body.durationDrivers ?? body.drivers),
    durationModelVersion: validateModelVersion(body),
  };
};

export const predictDuration = async (
  features,
  { client = getAiClient(), logContext = {} } = {},
) => {
  const result = await client.post(getAiConfig().endpoints.duration, features, {
    validateResponse: validateDurationResponse,
    logContext,
  });
  return result.data;
};
