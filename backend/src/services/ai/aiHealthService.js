import { getAiClient } from "./aiClient.js";
import { createAiError } from "./aiErrors.js";

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const validateHealthResponse = (body) => {
  if (
    !isObject(body) ||
    body.success !== true ||
    typeof body.service !== "string" ||
    body.service.trim().toLowerCase() !== "railway-block-ai" ||
    typeof body.status !== "string" ||
    body.status.trim().toLowerCase() !== "healthy" ||
    (body.modelsLoaded !== undefined && typeof body.modelsLoaded !== "boolean")
  ) {
    throw createAiError("AI_BAD_RESPONSE");
  }

  return {
    service: body.service.trim(),
    status: "healthy",
    ...(body.modelsLoaded !== undefined && { modelsLoaded: body.modelsLoaded }),
  };
};

export const validateModelsStatusResponse = (body) => {
  if (!isObject(body) || body.success !== true || !isObject(body.models)) {
    throw createAiError("AI_BAD_RESPONSE");
  }

  const models = {};
  for (const [name, status] of Object.entries(body.models)) {
    if (
      !name.trim() ||
      !isObject(status) ||
      typeof status.loaded !== "boolean" ||
      (status.version !== undefined &&
        (typeof status.version !== "string" || !status.version.trim()))
    ) {
      throw createAiError("AI_BAD_RESPONSE");
    }
    models[name] = {
      loaded: status.loaded,
      ...(status.version !== undefined && { version: status.version.trim() }),
    };
  }
  return { models };
};

export const checkHealth = async ({ client = getAiClient() } = {}) =>
  client.get("/health", { validateResponse: validateHealthResponse });

export const getModelsStatus = async ({ client = getAiClient() } = {}) =>
  client.get("/models/status", {
    validateResponse: validateModelsStatusResponse,
  });
