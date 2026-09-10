import createHttpError from "../utils/httpError.js";

const DEFAULT_OPTIMIZER_SERVICE_URL = "http://127.0.0.1:8000";
const DEFAULT_OPTIMIZER_REQUEST_TIMEOUT_MS = 50_000;
const DEFAULT_OPTIMIZER_HTTP_SAFETY_MARGIN_MS = 10_000;
const DEFAULT_MAX_SOLVER_TIME_SECONDS = 40;

const invalid = (message) => {
  const error = createHttpError(500, `Invalid optimizer configuration: ${message}`);
  error.code = "OPTIMIZER_CONFIGURATION_INVALID";
  error.expose = true;
  return error;
};

const parseUrl = (value) => {
  let url;
  try {
    url = new URL(value || DEFAULT_OPTIMIZER_SERVICE_URL);
  } catch {
    throw invalid("OPTIMIZER_SERVICE_URL must be a valid URL");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw invalid("OPTIMIZER_SERVICE_URL must be an HTTP(S) URL without credentials");
  }
  if (url.search || url.hash) {
    throw invalid("OPTIMIZER_SERVICE_URL must not contain a query or fragment");
  }
  return url.toString().replace(/\/$/, "");
};

const positiveInteger = (value, fallback, name, maximum) => {
  const raw = value ?? String(fallback);
  if (!/^\d+$/.test(String(raw).trim())) throw invalid(`${name} must be a positive integer`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > maximum) {
    throw invalid(`${name} must be between 1 and ${maximum}`);
  }
  return parsed;
};

export const getOptimizerConfig = (environment = process.env) => ({
  serviceUrl: parseUrl(environment.OPTIMIZER_SERVICE_URL),
  requestTimeoutMs: positiveInteger(
    environment.OPTIMIZER_REQUEST_TIMEOUT_MS,
    DEFAULT_OPTIMIZER_REQUEST_TIMEOUT_MS,
    "OPTIMIZER_REQUEST_TIMEOUT_MS",
    3_700_000,
  ),
  httpSafetyMarginMs: positiveInteger(
    environment.OPTIMIZER_HTTP_SAFETY_MARGIN_MS,
    DEFAULT_OPTIMIZER_HTTP_SAFETY_MARGIN_MS,
    "OPTIMIZER_HTTP_SAFETY_MARGIN_MS",
    300_000,
  ),
  defaultMaxSolverTimeSeconds: positiveInteger(
    environment.OPTIMIZER_MAX_SOLVER_TIME_SECONDS,
    DEFAULT_MAX_SOLVER_TIME_SECONDS,
    "OPTIMIZER_MAX_SOLVER_TIME_SECONDS",
    3600,
  ),
  endpoint: "/optimize/plan",
});

export const OPTIMIZER_CONFIG_DEFAULTS = Object.freeze({
  serviceUrl: DEFAULT_OPTIMIZER_SERVICE_URL,
  requestTimeoutMs: DEFAULT_OPTIMIZER_REQUEST_TIMEOUT_MS,
  httpSafetyMarginMs: DEFAULT_OPTIMIZER_HTTP_SAFETY_MARGIN_MS,
  defaultMaxSolverTimeSeconds: DEFAULT_MAX_SOLVER_TIME_SECONDS,
  endpoint: "/optimize/plan",
});
