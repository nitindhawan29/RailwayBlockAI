import crypto from "node:crypto";
import axios from "axios";
import { getAiConfig } from "../../config/ai.js";
import { normalizeAiError } from "./aiErrors.js";

const logAiRequest = (details) => {
  console.info("[ai-request]", JSON.stringify(details));
};

export const createAiClient = ({ serviceUrl, timeoutMs }) => {
  const transport = axios.create({
    baseURL: serviceUrl,
    timeout: timeoutMs,
    maxRedirects: 0,
    maxContentLength: 1_000_000,
    proxy: false,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
  });

  const request = async ({
    method = "GET",
    endpoint,
    data,
    validateResponse,
    logContext = {},
  }) => {
    const requestId = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    const started = performance.now();

    try {
      const response = await transport.request({
        method,
        url: endpoint,
        data,
        headers: { "X-Request-Id": requestId },
      });
      const normalizedData = validateResponse
        ? validateResponse(response.data)
        : response.data;
      const durationMs = Math.round(performance.now() - started);
      logAiRequest({
        ...logContext,
        requestId,
        endpoint,
        startedAt,
        durationMs,
        success: true,
        upstreamStatus: response.status,
        ...(typeof normalizedData?.modelVersion === "string" && {
          modelVersion: normalizedData.modelVersion,
        }),
      });
      const echoedRequestId = response.headers?.["x-request-id"];
      return {
        data: normalizedData,
        status: response.status,
        requestId,
        ...(typeof echoedRequestId === "string" && echoedRequestId
          ? { upstreamRequestId: echoedRequestId.slice(0, 128) }
          : {}),
      };
    } catch (error) {
      const normalized = normalizeAiError(error);
      logAiRequest({
        ...logContext,
        requestId,
        endpoint,
        startedAt,
        durationMs: Math.round(performance.now() - started),
        success: false,
        upstreamStatus: error?.response?.status ?? null,
        errorCode: normalized.code,
      });
      throw normalized;
    }
  };

  return {
    get: (endpoint, options = {}) =>
      request({ method: "GET", endpoint, ...options }),
    post: (endpoint, data, options = {}) =>
      request({ method: "POST", endpoint, data, ...options }),
  };
};

let cachedClient;
let cachedKey;

export const getAiClient = () => {
  const config = getAiConfig();
  const key = `${config.serviceUrl}|${config.timeoutMs}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = createAiClient(config);
    cachedKey = key;
  }
  return cachedClient;
};
