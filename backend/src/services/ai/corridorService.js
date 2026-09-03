import { getAiConfig } from "../../config/ai.js";
import { parseTrafficTimestamp } from "../../utils/trafficValidation.js";
import { getAiClient } from "./aiClient.js";
import { createAiError } from "./aiErrors.js";
import {
  isObject,
  validateFiniteRange,
  validateModelVersion,
  validatePredictionEnvelope,
} from "./aiPredictionValidation.js";

const MAX_AI_CANDIDATES = 100;
const INVALID_CANDIDATE_WARNING =
  "One or more candidate windows returned by the AI service were invalid and ignored";

const corridorError = (code) => {
  const messages = {
    AI_SERVICE_UNAVAILABLE:
      "Corridor analysis service is currently unavailable",
    AI_TIMEOUT: "Corridor analysis service request timed out",
    AI_BAD_RESPONSE: "Corridor analysis service returned an invalid response",
    AI_MODEL_UNAVAILABLE: "Corridor analysis model is currently unavailable",
    AI_REQUEST_FAILED: "Corridor analysis service request failed",
  };
  return createAiError(code, { message: messages[code] });
};

const optionalFinite = (value) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw corridorError("AI_BAD_RESPONSE");
  }
  return value;
};

const normalizeCandidate = (
  candidate,
  { planningStart, planningEnd, blockDurationMin },
) => {
  try {
    if (!isObject(candidate)) return null;
    const startTime = parseTrafficTimestamp(candidate.startTime, "startTime");
    const endTime = parseTrafficTimestamp(candidate.endTime, "endTime");
    const durationMin = (endTime.getTime() - startTime.getTime()) / 60000;
    if (
      startTime >= endTime ||
      startTime < planningStart ||
      endTime > planningEnd ||
      durationMin < blockDurationMin
    ) {
      return null;
    }

    return {
      startTime,
      endTime,
      availabilityScore:
        candidate.availabilityScore === undefined ||
        candidate.availabilityScore === null
          ? null
          : validateFiniteRange(candidate.availabilityScore, 0, 100),
      trafficLoadScore: optionalFinite(candidate.trafficLoadScore),
    };
  } catch {
    return null;
  }
};

const extractCandidateInput = (body) => {
  if (body.candidateWindows !== undefined) {
    if (
      !Array.isArray(body.candidateWindows) ||
      body.candidateWindows.length === 0 ||
      body.candidateWindows.length > MAX_AI_CANDIDATES
    ) {
      throw corridorError("AI_BAD_RESPONSE");
    }
    return body.candidateWindows;
  }

  if (
    body.recommendedStart !== undefined ||
    body.recommendedEnd !== undefined
  ) {
    return [
      {
        startTime: body.recommendedStart,
        endTime: body.recommendedEnd,
        availabilityScore: body.availabilityScore,
        trafficLoadScore: body.trafficLoadScore,
      },
    ];
  }

  return null;
};

export const validateCorridorResponse = (body, planning) => {
  validatePredictionEnvelope(body, "corridor_model");
  const corridorAvailabilityScore = validateFiniteRange(
    body.corridorAvailabilityScore,
    0,
    100,
  );
  const modelVersion = validateModelVersion(body);
  const candidateInput = extractCandidateInput(body);

  if (candidateInput === null) {
    return {
      corridorAvailabilityScore,
      modelVersion,
      candidateWindows: null,
      warnings: [],
    };
  }

  const candidateWindows = candidateInput
    .map((candidate) => normalizeCandidate(candidate, planning))
    .filter(Boolean);
  if (!candidateWindows.length) throw corridorError("AI_BAD_RESPONSE");

  return {
    corridorAvailabilityScore,
    modelVersion,
    candidateWindows,
    warnings:
      candidateWindows.length === candidateInput.length
        ? []
        : [INVALID_CANDIDATE_WARNING],
  };
};

export const predictCorridor = async (
  features,
  planning,
  { client = getAiClient(), logContext = {} } = {},
) => {
  try {
    const result = await client.post(getAiConfig().endpoints.corridor, features, {
      validateResponse: (body) => validateCorridorResponse(body, planning),
      logContext,
    });
    return result.data;
  } catch (error) {
    if (error?.expose === true && typeof error.code === "string") {
      throw corridorError(error.code);
    }
    throw corridorError("AI_REQUEST_FAILED");
  }
};
