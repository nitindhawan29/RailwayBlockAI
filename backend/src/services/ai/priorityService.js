import { getAiConfig } from "../../config/ai.js";
import { getAiClient } from "./aiClient.js";
import {
  validateClass,
  validateFiniteRange,
  validateModelVersion,
  validatePredictionEnvelope,
  validateReasons,
} from "./aiPredictionValidation.js";

const PRIORITY_CLASSES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export const validatePriorityResponse = (body) => {
  validatePredictionEnvelope(body, "priority_model");

  return {
    priorityScore: validateFiniteRange(body.priorityScore, 0, 100),
    priorityClass: validateClass(body.priorityClass, PRIORITY_CLASSES),
    priorityModelVersion: validateModelVersion(body),
    priorityReasons: validateReasons(body.priorityReasons ?? body.reasons),
  };
};

export const predictPriority = async (
  features,
  { client = getAiClient() } = {},
) => {
  const result = await client.post(getAiConfig().endpoints.priority, features, {
    validateResponse: validatePriorityResponse,
  });
  return result.data;
};
