import axios from "axios";

const HTTP_BY_CODE = {
  INVALID_INPUT: 502,
  AUTHENTICATION_FAILED: 502,
  MODEL_NOT_READY: 503,
  MODEL_EXECUTION_FAILED: 502,
  OPTIMIZER_FAILED: 502,
  TIMEOUT: 504,
  DEPENDENCY_FAILED: 503,
  REQUEST_IN_PROGRESS: 409,
  REQUEST_ID_CONFLICT: 409,
  INTERNAL_ERROR: 502,
};

const MESSAGE_BY_CODE = {
  INVALID_INPUT: "ML orchestrator rejected the canonical planning request",
  AUTHENTICATION_FAILED: "ML orchestrator authentication failed",
  MODEL_NOT_READY: "A required ML component is not ready",
  MODEL_EXECUTION_FAILED: "ML model execution failed",
  OPTIMIZER_FAILED: "Planning optimizer execution failed",
  TIMEOUT: "ML orchestrator request timed out",
  DEPENDENCY_FAILED: "An ML orchestrator dependency is unavailable",
  REQUEST_IN_PROGRESS: "This planning request is already in progress",
  REQUEST_ID_CONFLICT: "Planning request identifier conflict",
  INTERNAL_ERROR: "ML orchestrator request failed",
};

export class OrchestratorError extends Error {
  constructor(code, { status, message, retryable = false, upstreamStatus = null } = {}) {
    const safeCode = Object.hasOwn(HTTP_BY_CODE, code) ? code : "INTERNAL_ERROR";
    super(message || MESSAGE_BY_CODE[safeCode]);
    this.name = "OrchestratorError";
    this.code = safeCode;
    this.status = status || HTTP_BY_CODE[safeCode];
    this.retryable = Boolean(retryable);
    this.upstreamStatus = upstreamStatus;
    this.expose = true;
  }
}

export const createOrchestratorError = (code, options) =>
  new OrchestratorError(code, options);

export const normalizeOrchestratorError = (error) => {
  if (error instanceof OrchestratorError) return error;
  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT" || error.name === "CanceledError") {
      return createOrchestratorError("TIMEOUT", { retryable: true });
    }
    if (!error.response) {
      return createOrchestratorError("DEPENDENCY_FAILED", {
        message: "ML orchestrator is unavailable",
        retryable: true,
      });
    }
    const body = error.response.data;
    const upstreamCode = body?.error?.code;
    if (typeof upstreamCode === "string" && Object.hasOwn(HTTP_BY_CODE, upstreamCode)) {
      return createOrchestratorError(upstreamCode, {
        retryable: body?.error?.retryable === true,
        upstreamStatus: error.response.status,
      });
    }
    if (error.response.status === 504) {
      return createOrchestratorError("TIMEOUT", { retryable: true, upstreamStatus: 504 });
    }
    if (error.response.status === 503) {
      return createOrchestratorError("DEPENDENCY_FAILED", { retryable: true, upstreamStatus: 503 });
    }
    if (error.response.status === 401) {
      return createOrchestratorError("AUTHENTICATION_FAILED", { upstreamStatus: 401 });
    }
    if (error.response.status === 409) {
      return createOrchestratorError("REQUEST_ID_CONFLICT", { upstreamStatus: 409 });
    }
    if (error.response.status === 422) {
      return createOrchestratorError("INVALID_INPUT", { upstreamStatus: 422 });
    }
  }
  return createOrchestratorError("INTERNAL_ERROR");
};

export const isRetryableTransportError = (error) => {
  if (error instanceof OrchestratorError) {
    return error.retryable && ["TIMEOUT", "DEPENDENCY_FAILED"].includes(error.code);
  }
  if (!axios.isAxiosError(error)) return false;
  return (
    !error.response ||
    error.response.status === 503 ||
    error.response.status === 504
  );
};
