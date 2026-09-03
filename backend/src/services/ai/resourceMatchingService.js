import { getAiConfig } from "../../config/ai.js";
import { getAiClient } from "./aiClient.js";
import { createAiError } from "./aiErrors.js";
import { isObject } from "./aiPredictionValidation.js";

const badResponse = () => {
  throw createAiError("AI_BAD_RESPONSE", {
    message: "Resource matching service returned an invalid response",
  });
};

const validateIndexAndResource = (
  item,
  { submittedResourceIds, requirementCount },
) => {
  if (
    !isObject(item) ||
    !Number.isSafeInteger(item.requirementIndex) ||
    typeof item.resourceId !== "string" ||
    !item.resourceId.trim()
  ) {
    return badResponse();
  }
  if (
    item.requirementIndex < 0 ||
    item.requirementIndex >= requirementCount ||
    !submittedResourceIds.has(item.resourceId.trim())
  ) {
    return badResponse();
  }
  const key = `${item.requirementIndex}:${item.resourceId.trim()}`;
  return { key, requirementIndex: item.requirementIndex, resourceId: item.resourceId.trim() };
};

export const validateResourceMatchingResponse = (body, validationContext) => {
  if (
    !isObject(body) ||
    body.success !== true ||
    !Array.isArray(body.matches) ||
    (body.unscoredResources !== undefined &&
      !Array.isArray(body.unscoredResources)) ||
    typeof body.modelVersion !== "string" ||
    !body.modelVersion.trim() ||
    body.modelVersion.length > 128
  ) {
    return badResponse();
  }

  const seen = new Set();
  const matches = body.matches.map((match) => {
    const identity = validateIndexAndResource(match, validationContext);
    if (
      seen.has(identity.key) ||
      typeof match.availabilityProbability !== "number" ||
      !Number.isFinite(match.availabilityProbability) ||
      match.availabilityProbability < 0 ||
      match.availabilityProbability > 1 ||
      !["AVAILABLE", "NOT_AVAILABLE"].includes(match.predictionClass)
    ) {
      return badResponse();
    }
    seen.add(identity.key);
    return {
      ...identity,
      availabilityProbability: match.availabilityProbability,
      predictionClass: match.predictionClass,
    };
  });

  const unscoredResources = (body.unscoredResources || []).map((item) => {
    const identity = validateIndexAndResource(item, validationContext);
    if (
      seen.has(identity.key) ||
      item.reasonCode !== "MODEL_INPUT_UNSUPPORTED"
    ) {
      return badResponse();
    }
    seen.add(identity.key);
    return { ...identity, reasonCode: "MODEL_INPUT_UNSUPPORTED" };
  });

  return {
    matches,
    unscoredResources,
    modelVersion: body.modelVersion.trim(),
  };
};

const matchingError = (error) => {
  const messages = {
    AI_SERVICE_UNAVAILABLE: "Resource matching service is currently unavailable",
    AI_TIMEOUT: "Resource matching service request timed out",
    AI_BAD_RESPONSE: "Resource matching service returned an invalid response",
    AI_MODEL_UNAVAILABLE: "Resource matching model is currently unavailable",
    AI_REQUEST_FAILED: "Resource matching service request failed",
  };
  const code = error?.expose === true && messages[error.code]
    ? error.code
    : "AI_REQUEST_FAILED";
  return createAiError(code, { message: messages[code] });
};

export const matchResources = async (
  payload,
  validationContext,
  { client = getAiClient(), logContext = {} } = {},
) => {
  try {
    const result = await client.post(
      getAiConfig().endpoints.resourceMatching,
      payload,
      {
        validateResponse: (body) =>
          validateResourceMatchingResponse(body, validationContext),
        logContext,
      },
    );
    return result.data;
  } catch (error) {
    throw matchingError(error);
  }
};
