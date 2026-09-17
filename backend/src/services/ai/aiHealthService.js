import { getAiClient } from "./aiClient.js";
import { createAiError } from "./aiErrors.js";

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const validateHealthResponse = (body) => {
  if (
    isObject(body) &&
    body.schemaVersion === "1.0" &&
    body.service === "railway-ml-orchestrator" &&
    ["READY", "DEGRADED", "NOT_READY"].includes(body.status) &&
    Array.isArray(body.components)
  ) {
    const expected = new Set([
      "ORCHESTRATOR", "MODEL_1", "MODEL_2", "MODEL_3",
      "MODEL_4", "MODEL_5", "MODEL_6", "CP_SAT",
    ]);
    const components = {};
    for (const component of body.components) {
      if (
        !isObject(component) || !expected.has(component.name) ||
        !["READY", "DEGRADED", "NOT_READY"].includes(component.status) ||
        (component.version !== null && typeof component.version !== "string")
      ) {
        throw createAiError("AI_BAD_RESPONSE");
      }
      components[component.name] = {
        loaded: component.status === "READY",
        status: component.status,
        ...(component.version && { version: component.version }),
      };
    }
    if (Object.keys(components).length !== expected.size) {
      throw createAiError("AI_BAD_RESPONSE");
    }
    return {
      service: body.service,
      status: body.status.toLowerCase().replace("not_ready", "not-ready"),
      modelsLoaded: Object.values(components).every((item) => item.loaded),
      components,
    };
  }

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

export const getModelsStatus = async ({ client = getAiClient() } = {}) => {
  const health = await checkHealth({ client });
  if (health.data.components) {
    const models = Object.fromEntries(
      Object.entries(health.data.components)
        .filter(([name]) => name.startsWith("MODEL_"))
        .map(([name, status]) => [name, status]),
    );
    return { ...health, data: { models } };
  }
  return client.get("/models/status", {
    validateResponse: validateModelsStatusResponse,
  });
};
