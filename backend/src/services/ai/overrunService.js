import { getAiConfig } from "../../config/ai.js";
import { getAiClient } from "./aiClient.js";
import {
  validateClass,
  validateFiniteRange,
  validateModelVersion,
  validatePredictionEnvelope,
  validateReasons,
} from "./aiPredictionValidation.js";

const OVERRUN_RISK_CLASSES = ["LOW", "MEDIUM", "HIGH"];

export const validateOverrunResponse = (body) => {
  validatePredictionEnvelope(body, "overrun_model");
  return {
    overrunProbability: validateFiniteRange(body.overrunProbability, 0, 1),
    overrunRiskClass: validateClass(body.riskClass, OVERRUN_RISK_CLASSES),
    overrunReasons: validateReasons(body.overrunReasons ?? body.reasons),
    overrunModelVersion: validateModelVersion(body),
  };
};

export const predictOverrun = async (
  features,
  { client = getAiClient(), logContext = {} } = {},
) => {
  const result = await client.post(getAiConfig().endpoints.overrun, features, {
    validateResponse: validateOverrunResponse,
    logContext,
  });
  return result.data;
};
