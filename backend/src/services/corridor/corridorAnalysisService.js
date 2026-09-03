import prisma from "../../config/prisma.js";
import { canAccessSection } from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { createAiError } from "../ai/aiErrors.js";
import { predictCorridor } from "../ai/corridorService.js";
import {
  buildCorridorFeatures,
  buildCorridorInputSnapshot,
} from "./corridorFeatureBuilder.js";
import {
  addTrafficImpact,
  compareWindowImpact,
  generateLowestImpactWindows,
} from "./trafficImpactService.js";

const sectionInclude = {
  fromStation: true,
  toStation: true,
};

const analysisInclude = {
  section: { include: sectionInclude },
  candidateWindows: {
    orderBy: [
      { totalTrainsAffected: "asc" },
      { affectedTrainMinutes: "asc" },
      { startTime: "asc" },
      { id: "asc" },
    ],
  },
};

const trafficSelect = {
  trainId: true,
  entryTime: true,
  exitTime: true,
  direction: true,
};

const safeWarnings = (warnings) =>
  Array.isArray(warnings)
    ? warnings.filter((warning) => typeof warning === "string")
    : [];

export const toCorridorAnalysisResponse = (analysis) => ({
  analysisId: analysis.id,
  status: analysis.status,
  section: {
    id: analysis.section.id,
    externalId: analysis.section.externalId,
    name: analysis.section.name,
    distanceKm: analysis.section.distanceKm,
    fromStation: {
      id: analysis.section.fromStation.id,
      code: analysis.section.fromStation.code,
      name: analysis.section.fromStation.name,
    },
    toStation: {
      id: analysis.section.toStation.id,
      code: analysis.section.toStation.code,
      name: analysis.section.toStation.name,
    },
  },
  blockDurationMin: analysis.blockDurationMin,
  planningStart: analysis.planningStart,
  planningEnd: analysis.planningEnd,
  corridorAvailabilityScore: analysis.corridorAvailabilityScore,
  trafficMetrics: {
    passengerTrainCount: analysis.passengerTrainCount,
    freightTrainCount: analysis.freightTrainCount,
    totalTrainCount: analysis.totalTrainCount,
  },
  candidateWindows: analysis.candidateWindows.map((candidate) => ({
    id: candidate.id,
    startTime: candidate.startTime,
    endTime: candidate.endTime,
    availabilityScore: candidate.availabilityScore,
    trafficLoadScore: candidate.trafficLoadScore,
    passengerTrainsAffected: candidate.passengerTrainsAffected,
    freightTrainsAffected: candidate.freightTrainsAffected,
    totalTrainsAffected: candidate.totalTrainsAffected,
    affectedTrainMinutes: candidate.affectedTrainMinutes,
  })),
  modelVersion: analysis.modelVersion,
  warnings: safeWarnings(analysis.warnings),
  generatedAt: analysis.generatedAt,
  ...(analysis.status === "FAILED" && {
    error: {
      code: analysis.errorCode,
      message: analysis.errorMessage,
    },
  }),
});

const loadSection = (sectionId) =>
  prisma.section.findUnique({
    where: { id: sectionId },
    include: sectionInclude,
  });

const loadTraffic = (sectionId, planningStart, planningEnd) => {
  const where = {
    sectionId,
    entryTime: { lt: planningEnd },
    exitTime: { gt: planningStart },
  };
  return Promise.all([
    prisma.trainMovement.findMany({
      where,
      select: { ...trafficSelect, priorityCategory: true },
      orderBy: [{ entryTime: "asc" }, { id: "asc" }],
    }),
    prisma.freightForecast.findMany({
      where,
      select: { ...trafficSelect, confidence: true },
      orderBy: [{ entryTime: "asc" }, { id: "asc" }],
    }),
  ]);
};

const safeAnalysisError = (error) => {
  if (error?.expose === true && typeof error.code === "string") return error;
  const safe = createHttpError(500, "Corridor analysis failed");
  safe.code = "CORRIDOR_ANALYSIS_FAILED";
  return safe;
};

const buildCandidateRows = ({
  aiResult,
  planning,
  passengerMovements,
  freightMovements,
}) => {
  const rawCandidates =
    aiResult.candidateWindows ||
    generateLowestImpactWindows({
      ...planning,
      passengerMovements,
      freightMovements,
    });

  const candidates = rawCandidates
    .map((candidate) =>
      addTrafficImpact(candidate, passengerMovements, freightMovements),
    )
    .map((candidate) => ({
      ...candidate,
      availabilityScore:
        candidate.availabilityScore ?? aiResult.corridorAvailabilityScore,
    }))
    .sort(compareWindowImpact);

  if (!candidates.length) {
    throw createAiError("AI_BAD_RESPONSE", {
      message: "Corridor analysis service returned no valid candidate windows",
    });
  }
  return candidates;
};

export const generateCorridorAnalysis = async (user, input) => {
  const section = await loadSection(input.sectionId);
  if (!section) throw createHttpError(404, "Section not found");
  if (!canAccessSection(user, section)) {
    throw createHttpError(403, "Section is outside your access scope");
  }

  const [passengerMovements, freightMovements] = await loadTraffic(
    section.id,
    input.planningStart,
    input.planningEnd,
  );
  const inputSnapshot = buildCorridorInputSnapshot({
    section,
    passengerMovements,
    freightMovements,
    aiPayload: null,
    ...input,
  });
  const analysis = await prisma.corridorAnalysis.create({
    data: {
      sectionId: section.id,
      blockDurationMin: input.blockDurationMin,
      planningStart: input.planningStart,
      planningEnd: input.planningEnd,
      status: "RUNNING",
      passengerTrainCount: passengerMovements.length,
      freightTrainCount: freightMovements.length,
      totalTrainCount: passengerMovements.length + freightMovements.length,
      inputSnapshot,
    },
  });
  let finalized = false;

  try {
    const aiPayload = buildCorridorFeatures({
      section,
      passengerMovements,
      freightMovements,
      ...input,
    });
    await prisma.corridorAnalysis.update({
      where: { id: analysis.id },
      data: {
        inputSnapshot: buildCorridorInputSnapshot({
          section,
          passengerMovements,
          freightMovements,
          aiPayload,
          ...input,
        }),
      },
    });
    const planning = {
      blockDurationMin: input.blockDurationMin,
      planningStart: input.planningStart,
      planningEnd: input.planningEnd,
    };
    const aiResult = await predictCorridor(aiPayload, planning, {
      logContext: {
        sectionId: section.id,
        blockDurationMin: input.blockDurationMin,
        passengerMovementCount: passengerMovements.length,
        freightMovementCount: freightMovements.length,
      },
    });
    const candidateRows = buildCandidateRows({
      aiResult,
      planning,
      passengerMovements,
      freightMovements,
    });
    const warnings = [
      ...aiResult.warnings,
      ...(!passengerMovements.length && !freightMovements.length
        ? ["NO_TRAFFIC_DATA"]
        : []),
    ];

    const completed = await prisma.$transaction(async (transaction) =>
      transaction.corridorAnalysis.update({
        where: { id: analysis.id },
        data: {
          status: "SUCCEEDED",
          corridorAvailabilityScore: aiResult.corridorAvailabilityScore,
          modelVersion: aiResult.modelVersion,
          warnings,
          candidateWindows: {
            create: candidateRows.map((candidate) => ({
              startTime: candidate.startTime,
              endTime: candidate.endTime,
              availabilityScore: candidate.availabilityScore,
              trafficLoadScore: candidate.trafficLoadScore,
              passengerTrainsAffected: candidate.passengerTrainsAffected,
              freightTrainsAffected: candidate.freightTrainsAffected,
              totalTrainsAffected: candidate.totalTrainsAffected,
              affectedTrainMinutes: candidate.affectedTrainMinutes,
            })),
          },
        },
        include: analysisInclude,
      }),
    );
    finalized = true;
    return completed;
  } catch (error) {
    const safeError = safeAnalysisError(error);
    if (!finalized) {
      await prisma.corridorAnalysis
        .update({
          where: { id: analysis.id },
          data: {
            status: "FAILED",
            errorCode: safeError.code || "CORRIDOR_ANALYSIS_FAILED",
            errorMessage:
              safeError.expose === true
                ? safeError.message
                : "Corridor analysis failed",
          },
        })
        .catch(() => undefined);
    }
    throw safeError;
  }
};

export const getStoredCorridorAnalysis = async (user, analysisId) => {
  const analysis = await prisma.corridorAnalysis.findUnique({
    where: { id: analysisId },
    include: analysisInclude,
  });
  if (!analysis) throw createHttpError(404, "Corridor analysis not found");
  if (!canAccessSection(user, analysis.section)) {
    throw createHttpError(403, "Corridor analysis is outside your access scope");
  }
  return analysis;
};
