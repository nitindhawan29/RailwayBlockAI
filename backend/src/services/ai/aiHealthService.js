import { getAiClient } from "./aiClient.js";
import { createAiError } from "./aiErrors.js";

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const validateHealthResponse = (body) => {
  if (isObject(body) && body.success === true) {
    if (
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
  }

  if (
    !isObject(body) ||
    body.status !== "healthy" ||
    !Number.isSafeInteger(body.loaded_assets_count) ||
    body.loaded_assets_count <= 0 ||
    !Array.isArray(body.available_assets) ||
    body.available_assets.length !== body.loaded_assets_count ||
    body.available_assets.some(
      (asset) => typeof asset !== "string" || !asset.trim(),
    )
  ) {
    throw createAiError("AI_BAD_RESPONSE");
  }

  const availableAssets = new Set(body.available_assets);
  const requiredModels = ["priority_model", "failure_risk_model"];
  if (requiredModels.some((name) => !availableAssets.has(name))) {
    throw createAiError("AI_MODEL_UNAVAILABLE");
  }

  const models = Object.fromEntries(
    body.available_assets
      .filter((name) => name.endsWith("_model"))
      .map((name) => [name.replace(/_model$/, ""), { loaded: true }]),
  );

  return {
    service: "railway-block-ai",
    status: "healthy",
    modelsLoaded: true,
    models,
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

export const getModelsStatus = async ({ client = getAiClient() } = {}) => {
  try {
    return await client.get("/models/status", {
      validateResponse: validateModelsStatusResponse,
    });
  } catch (error) {
    if (error?.code !== "AI_REQUEST_FAILED" || error.upstreamStatus !== 404) {
      throw error;
    }

    const health = await client.get("/health", {
      validateResponse: validateHealthResponse,
    });
    if (!health.data.models) throw error;

    return {
      ...health,
      data: { models: health.data.models },
    };
  }
};
