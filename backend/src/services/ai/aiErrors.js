import axios from "axios";

const definitions = {
  AI_FEATURE_MISSING: {
    status: 422,
    message: "Required AI feature is unavailable",
  },
  AI_SERVICE_UNAVAILABLE: {
    status: 503,
    message: "AI service is currently unavailable",
  },
  AI_TIMEOUT: {
    status: 504,
    message: "AI service request timed out",
  },
  AI_BAD_RESPONSE: {
    status: 502,
    message: "AI service returned an invalid response",
  },
  AI_MODEL_UNAVAILABLE: {
    status: 503,
    message: "Requested AI model is currently unavailable",
  },
  AI_REQUEST_FAILED: {
    status: 502,
    message: "AI service request failed",
  },
};

export class AiServiceError extends Error {
  constructor(code, overrides = {}) {
    const definition = definitions[code] || definitions.AI_REQUEST_FAILED;
    super(overrides.message || definition.message);
    this.name = "AiServiceError";
    this.code = definitions[code] ? code : "AI_REQUEST_FAILED";
    this.status = overrides.status || definition.status;
    this.expose = true;
  }
}

export const createAiError = (code, overrides) =>
  new AiServiceError(code, overrides);

const isModelUnavailable = (error) => {
  const code = error.response?.data?.code;
  return code === "AI_MODEL_UNAVAILABLE";
};

export const normalizeAiError = (error) => {
  if (error instanceof AiServiceError) return error;

  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return createAiError("AI_TIMEOUT");
    }
    if (!error.response) {
      return createAiError("AI_SERVICE_UNAVAILABLE");
    }
    if (isModelUnavailable(error)) {
      return createAiError("AI_MODEL_UNAVAILABLE");
    }
    const normalized = createAiError("AI_REQUEST_FAILED");
    normalized.upstreamStatus = error.response.status;
    return normalized;
  }

  return createAiError("AI_REQUEST_FAILED");
};
