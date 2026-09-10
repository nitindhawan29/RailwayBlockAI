import crypto from "node:crypto";
import axios from "axios";
import { getOptimizerConfig } from "../../config/optimizer.js";
import createHttpError from "../../utils/httpError.js";

const optimizerError = (status, code, message) => {
  const error = createHttpError(status, message);
  error.code = code;
  error.expose = true;
  return error;
};

export const normalizeOptimizerTransportError = (error) => {
  if (error?.code?.startsWith?.("OPTIMIZER_")) return error;
  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return optimizerError(504, "OPTIMIZER_TIMEOUT", "Optimizer request timed out");
    }
    if (!error.response) {
      return optimizerError(503, "OPTIMIZER_UNAVAILABLE", "Optimizer service is unavailable");
    }
    if (error.response.status === 422) {
      return optimizerError(502, "OPTIMIZER_BAD_RESPONSE", "Optimizer rejected the backend contract");
    }
  }
  return optimizerError(502, "OPTIMIZER_ERROR", "Optimizer request failed");
};

export const calculateOptimizerRequestTimeout = (
  payload,
  requestTimeoutMs,
  httpSafetyMarginMs,
) => {
  const solverSeconds = Number(payload?.maxSolverTimeSeconds);
  const solverBudgetMs = Number.isFinite(solverSeconds) && solverSeconds > 0
    ? solverSeconds * 1000
    : 0;
  return Math.max(requestTimeoutMs, solverBudgetMs + httpSafetyMarginMs);
};

export const createOptimizerClient = ({
  serviceUrl,
  requestTimeoutMs,
  httpSafetyMarginMs,
  endpoint,
}) => {
  const transport = axios.create({
    baseURL: serviceUrl,
    timeout: requestTimeoutMs,
    maxRedirects: 0,
    maxContentLength: 5_000_000,
    proxy: false,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  });

  return {
    optimize: async (payload) => {
      const requestId = crypto.randomUUID();
      const started = performance.now();
      try {
        const response = await transport.post(endpoint, payload, {
          headers: { "X-Request-Id": requestId },
          timeout: calculateOptimizerRequestTimeout(
            payload,
            requestTimeoutMs,
            httpSafetyMarginMs,
          ),
        });
        console.info("[optimizer-request]", JSON.stringify({
          requestId,
          endpoint,
          durationMs: Math.round(performance.now() - started),
          success: true,
          upstreamStatus: response.status,
        }));
        return response.data;
      } catch (error) {
        const normalized = normalizeOptimizerTransportError(error);
        console.info("[optimizer-request]", JSON.stringify({
          requestId,
          endpoint,
          durationMs: Math.round(performance.now() - started),
          success: false,
          errorCode: normalized.code,
        }));
        throw normalized;
      }
    },
  };
};

let cachedClient;
let cachedKey;

export const getOptimizerClient = () => {
  const config = getOptimizerConfig();
  const key = `${config.serviceUrl}|${config.requestTimeoutMs}|${config.httpSafetyMarginMs}|${config.endpoint}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = createOptimizerClient(config);
    cachedKey = key;
  }
  return cachedClient;
};
