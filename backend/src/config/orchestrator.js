import createHttpError from "../utils/httpError.js";

export const ORCHESTRATOR_CONFIG_DEFAULTS = {
  baseUrl: "http://127.0.0.1:8000",
  connectTimeoutMs: 3_000,
  timeoutMs: 120_000,
};

const configurationError = (message) => {
  const error = createHttpError(500, `Invalid ML orchestrator configuration: ${message}`);
  error.code = "ORCHESTRATOR_CONFIGURATION_ERROR";
  error.expose = true;
  return error;
};

const parseUrl = (value) => {
  let url;
  try {
    url = new URL(value || ORCHESTRATOR_CONFIG_DEFAULTS.baseUrl);
  } catch {
    throw configurationError("ML_ORCHESTRATOR_BASE_URL must be a valid URL");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw configurationError("ML_ORCHESTRATOR_BASE_URL must use HTTP or HTTPS");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw configurationError("ML_ORCHESTRATOR_BASE_URL must not contain credentials, a query, or a fragment");
  }
  return url.toString().replace(/\/$/, "");
};

const parsePositiveInteger = (value, name, fallback) => {
  const raw = value ?? String(fallback);
  if (!/^\d+$/.test(String(raw).trim())) {
    throw configurationError(`${name} must be a positive integer`);
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw configurationError(`${name} must be a positive integer`);
  }
  return parsed;
};

export const getOrchestratorConfig = (
  environment = process.env,
  { requireApiKey = true } = {},
) => {
  const apiKey = environment.ML_ORCHESTRATOR_API_KEY?.trim() || "";
  if (requireApiKey && (!apiKey || apiKey === "replace_me")) {
    throw configurationError("ML_ORCHESTRATOR_API_KEY is required");
  }

  const connectTimeoutMs = parsePositiveInteger(
    environment.ML_ORCHESTRATOR_CONNECT_TIMEOUT_MS,
    "ML_ORCHESTRATOR_CONNECT_TIMEOUT_MS",
    ORCHESTRATOR_CONFIG_DEFAULTS.connectTimeoutMs,
  );
  const timeoutMs = parsePositiveInteger(
    environment.ML_ORCHESTRATOR_TIMEOUT_MS,
    "ML_ORCHESTRATOR_TIMEOUT_MS",
    ORCHESTRATOR_CONFIG_DEFAULTS.timeoutMs,
  );
  if (connectTimeoutMs > timeoutMs) {
    throw configurationError("connect timeout cannot exceed total timeout");
  }

  return {
    baseUrl: parseUrl(
      environment.ML_ORCHESTRATOR_BASE_URL || environment.AI_SERVICE_URL,
    ),
    connectTimeoutMs,
    timeoutMs,
    apiKey,
  };
};
