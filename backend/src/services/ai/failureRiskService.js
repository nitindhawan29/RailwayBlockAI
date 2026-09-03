import { getAiConfig } from "../../config/ai.js";
import { getAiClient } from "./aiClient.js";
import {
  validateClass,
  validateFiniteRange,
  validateModelVersion,
  validatePredictionEnvelope,
  validateReasons,
} from "./aiPredictionValidation.js";

const RISK_CLASSES = ["LOW", "MEDIUM", "HIGH"];

export const validateFailureRiskResponse = (body) => {
  validatePredictionEnvelope(body, "failure_risk_model");

  return {
    failureProbability30d: validateFiniteRange(
      body.failureProbability30d,
      0,
      1,
    ),
    failureRiskClass: validateClass(body.riskClass, RISK_CLASSES),
    failureModelVersion: validateModelVersion(body),
    failureReasons: validateReasons(body.failureReasons ?? body.reasons),
  };
};

export const predictFailureRisk = async (
  features,
  { client = getAiClient() } = {},
) => {
  const result = await client.post(
    getAiConfig().endpoints.failureRisk,
    features,
    { validateResponse: validateFailureRiskResponse },
  );
  return result.data;
};
