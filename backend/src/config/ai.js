import createHttpError from "../utils/httpError.js";

const DEFAULT_AI_SERVICE_URL = "http://127.0.0.1:8000";
const DEFAULT_AI_REQUEST_TIMEOUT_MS = 10_000;

const configurationError = (message) =>
  createHttpError(500, `Invalid AI configuration: ${message}`);

const parseServiceUrl = (value) => {
  let url;
  try {
    url = new URL(value || DEFAULT_AI_SERVICE_URL);
  } catch {
    throw configurationError("AI_SERVICE_URL must be a valid URL");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw configurationError("AI_SERVICE_URL must use HTTP or HTTPS");
  }
  if (url.username || url.password) {
    throw configurationError("AI_SERVICE_URL must not contain credentials");
  }
  if (url.search || url.hash) {
    throw configurationError("AI_SERVICE_URL must not contain a query or fragment");
  }

  return url.toString().replace(/\/$/, "");
};

const parseTimeout = (value) => {
  const raw = value ?? String(DEFAULT_AI_REQUEST_TIMEOUT_MS);
  if (!/^\d+$/.test(String(raw).trim())) {
    throw configurationError("AI_REQUEST_TIMEOUT_MS must be a positive integer");
  }
  const timeoutMs = Number(raw);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw configurationError("AI_REQUEST_TIMEOUT_MS must be a positive integer");
  }
  return timeoutMs;
};

export const getAiConfig = (environment = process.env) => ({
  serviceUrl: parseServiceUrl(
    environment.AI_SERVICE_URL || environment.ML_ORCHESTRATOR_BASE_URL,
  ),
  timeoutMs: parseTimeout(environment.AI_REQUEST_TIMEOUT_MS),
});

export const AI_CONFIG_DEFAULTS = {
  serviceUrl: DEFAULT_AI_SERVICE_URL,
  timeoutMs: DEFAULT_AI_REQUEST_TIMEOUT_MS,
};
