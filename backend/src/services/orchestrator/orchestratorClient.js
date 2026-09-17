import axios from "axios";
import nodeHttp from "node:http";
import nodeHttps from "node:https";
import net from "node:net";
import tls from "node:tls";
import { getOrchestratorConfig } from "../../config/orchestrator.js";
import {
  createOrchestratorError,
  isRetryableTransportError,
  normalizeOrchestratorError,
} from "./orchestratorErrors.js";
import {
  validateErrorEnvelope,
  validateOrchestratorHealth,
  validatePlanningRequest,
  validatePlanningResponse,
} from "./planningContractValidation.js";

const CONTRACT_VERSION = "1.0";
const RETRY_DELAY_MS = 250;
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const timedConnection = (connect, readyEvent, timeoutMs) => (options) => {
  const socket = connect(options);
  const timeout = setTimeout(() => {
    const error = new Error(`ML orchestrator connection exceeded ${timeoutMs}ms`);
    error.code = "ETIMEDOUT";
    socket.destroy(error);
  }, timeoutMs);
  timeout.unref?.();
  const clear = () => clearTimeout(timeout);
  socket.once(readyEvent, clear);
  socket.once("error", clear);
  socket.once("close", clear);
  return socket;
};

const mapErrorEnvelope = (error) => {
  if (!axios.isAxiosError(error) || !error.response?.data) return null;

  try {
    const envelope = validateErrorEnvelope(error.response.data);
    return createOrchestratorError(envelope.error.code, {
      retryable: envelope.error.retryable,
      upstreamStatus: error.response.status,
    });
  } catch {
    return null;
  }
};

export const createOrchestratorClient = (
  config,
  { transport, sleep = wait } = {},
) => {
  const http = transport || axios.create({
    baseURL: config.baseUrl,
    timeout: config.timeoutMs,
    maxRedirects: 0,
    maxContentLength: 10_000_000,
    maxBodyLength: 10_000_000,
    proxy: false,
    httpAgent: new nodeHttp.Agent({
      keepAlive: true,
      createConnection: timedConnection(net.connect, "connect", config.connectTimeoutMs),
    }),
    httpsAgent: new nodeHttps.Agent({
      keepAlive: true,
      createConnection: timedConnection(tls.connect, "secureConnect", config.connectTimeoutMs),
    }),
    headers: { Accept: "application/json" },
  });

  const health = async () => {
    try {
      const response = await http.get("/health");
      return validateOrchestratorHealth(response.data);
    } catch (error) {
      throw mapErrorEnvelope(error) || normalizeOrchestratorError(error);
    }
  };

  const orchestrate = async (request) => {
    validatePlanningRequest(request);

    const headers = {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      "X-Contract-Version": CONTRACT_VERSION,
      "X-Request-Id": request.requestId,
    };

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await http.post("/api/v1/orchestrate", request, {
          headers,
          timeout: config.timeoutMs,
        });
        return validatePlanningResponse(response.data, request);
      } catch (error) {
        const envelopeError = mapErrorEnvelope(error);
        const normalized = envelopeError || normalizeOrchestratorError(error);
        const upstreamStatus = error?.response?.status ?? normalized.upstreamStatus;
        const retryable = isRetryableTransportError(error) && !error?.response ||
          upstreamStatus === 504 ||
          (upstreamStatus === 503 && envelopeError?.retryable === true);

        if (attempt === 1 && retryable) {
          console.warn("[ml-orchestrator] retrying transient request", JSON.stringify({
            requestId: request.requestId,
            code: normalized.code,
          }));
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw normalized;
      }
    }

    throw createOrchestratorError("INTERNAL_ERROR");
  };

  return { health, orchestrate };
};

let cachedClient;
let cachedConfigKey;

export const getOrchestratorClient = () => {
  const config = getOrchestratorConfig();
  const configKey = JSON.stringify([
    config.baseUrl,
    config.connectTimeoutMs,
    config.timeoutMs,
    config.apiKey,
  ]);
  if (!cachedClient || configKey !== cachedConfigKey) {
    cachedClient = createOrchestratorClient(config);
    cachedConfigKey = configKey;
  }
  return cachedClient;
};
