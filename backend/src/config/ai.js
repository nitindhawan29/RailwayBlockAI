import createHttpError from "../utils/httpError.js";

const DEFAULT_AI_SERVICE_URL = "http://127.0.0.1:8000";
const DEFAULT_AI_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_AI_BATCH_CONCURRENCY = 5;
const MAX_AI_BATCH_CONCURRENCY = 100;

const AI_ENDPOINTS = {
  failureRisk: "/predict/model-2",
  priority: "/predict/model-1",
  corridor: "/predict/model-3",
  resourceMatching: "/resources/match",
  duration: "/predict/model-5",
  overrun: "/predict/model-6",
};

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

const parseBatchConcurrency = (value) => {
  const raw = value ?? String(DEFAULT_AI_BATCH_CONCURRENCY);
  if (!/^\d+$/.test(String(raw).trim())) {
    throw configurationError("AI_BATCH_CONCURRENCY must be a positive integer");
  }

  const concurrency = Number(raw);
  if (
    !Number.isSafeInteger(concurrency) ||
    concurrency <= 0 ||
    concurrency > MAX_AI_BATCH_CONCURRENCY
  ) {
    throw configurationError(
      `AI_BATCH_CONCURRENCY must be between 1 and ${MAX_AI_BATCH_CONCURRENCY}`,
    );
  }

  return concurrency;
};

export const getAiConfig = (environment = process.env) => ({
  serviceUrl: parseServiceUrl(environment.AI_SERVICE_URL),
  timeoutMs: parseTimeout(environment.AI_REQUEST_TIMEOUT_MS),
  batchConcurrency: parseBatchConcurrency(environment.AI_BATCH_CONCURRENCY),
  endpoints: AI_ENDPOINTS,
});

export const AI_CONFIG_DEFAULTS = {
  serviceUrl: DEFAULT_AI_SERVICE_URL,
  timeoutMs: DEFAULT_AI_REQUEST_TIMEOUT_MS,
  batchConcurrency: DEFAULT_AI_BATCH_CONCURRENCY,
  endpoints: AI_ENDPOINTS,
};
