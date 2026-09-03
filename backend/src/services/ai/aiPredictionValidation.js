import { createAiError } from "./aiErrors.js";

export const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const badResponse = () => {
  throw createAiError("AI_BAD_RESPONSE");
};

export const validateReasons = (value) => {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > 50) return badResponse();

  return value.map((reason) => {
    if (
      !isObject(reason) ||
      Object.keys(reason).some(
        (key) => !["feature", "contribution"].includes(key),
      ) ||
      typeof reason.feature !== "string" ||
      !reason.feature.trim() ||
      reason.feature.trim().length > 128 ||
      typeof reason.contribution !== "number" ||
      !Number.isFinite(reason.contribution)
    ) {
      return badResponse();
    }

    return {
      feature: reason.feature.trim(),
      contribution: reason.contribution,
    };
  });
};

export const validateModelVersion = (body) => {
  const value = body.model_version ?? body.modelVersion;
  if (typeof value !== "string" || !value.trim() || value.length > 128) {
    return badResponse();
  }
  return value.trim();
};

export const validateFiniteRange = (value, minimum, maximum) => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    return badResponse();
  }
  return value;
};

export const validateClass = (value, allowedValues) => {
  if (typeof value !== "string") return badResponse();
  const normalized = value.trim().toUpperCase();
  if (!allowedValues.includes(normalized)) return badResponse();
  return normalized;
};

export const validatePredictionEnvelope = (body, modelName) => {
  if (
    !isObject(body) ||
    body.status !== "success" ||
    body.model_name !== modelName
  ) {
    return badResponse();
  }
};
