import prisma from "../../config/prisma.js";
import { canAccessSection } from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { createAiError } from "../ai/aiErrors.js";
import { predictDuration } from "../ai/durationService.js";
import { predictOverrun } from "../ai/overrunService.js";
import { getHistoricalProductivityFeature } from "../history/maintenanceHistoryFeatureService.js";
import {
  BLOCK_MODEL_CONTRACT,
  buildBlockModelFeatures,
} from "./blockFeatureBuilder.js";

const MINUTE_MS = 60_000;
const USABLE_RESOURCE_MATCH_STATUSES = ["SUCCEEDED", "PARTIAL"];
const sectionInclude = { fromStation: true, toStation: true };
const analysisInclude = {
  section: { include: sectionInclude },
  corridorCandidateWindow: true,
  resourceMatchAnalysis: {
    select: {
      id: true,
      status: true,
      allRequirementsSatisfied: true,
      modelVersion: true,
    },
  },
};

const asArray = (value) => (Array.isArray(value) ? value : []);

const domainError = (status, code, message) => {
  const error = createHttpError(status, message);
  error.code = code;
  error.expose = true;
  return error;
};

const windowDurationMinutes = (start, end) => {
  const duration = (end.getTime() - start.getTime()) / MINUTE_MS;
  if (!Number.isSafeInteger(duration) || duration <= 0) {
    throw domainError(
      409,
      "INVALID_CANDIDATE_WINDOW",
      "Candidate window must have a positive whole-minute duration",
    );
  }
  return duration;
};

const modelErrorResponse = (code, message) =>
  code ? { code, message } : null;

export const toCandidateBlockAnalysisResponse = (analysis) => {
  const candidateWindowDurationMin = windowDurationMinutes(
    analysis.candidateStart,
    analysis.candidateEnd,
  );
  const durationError = modelErrorResponse(
    analysis.durationErrorCode,
    analysis.durationErrorMessage,
  );
  const overrunError = modelErrorResponse(
    analysis.overrunErrorCode,
    analysis.overrunErrorMessage,
  );

  return {
    analysisId: analysis.id,
    section: {
      id: analysis.section.id,
      code: analysis.section.externalId,
      name: analysis.section.name,
      fromStation: analysis.section.fromStation.code,
      toStation: analysis.section.toStation.code,
    },
    taskIds: asArray(analysis.taskIdsSnapshot),
    candidateWindow: {
      id: analysis.corridorCandidateWindowId,
      startTime: analysis.candidateStart,
      endTime: analysis.candidateEnd,
      windowDurationMin: candidateWindowDurationMin,
    },
    resourceMatchAnalysis: analysis.resourceMatchAnalysis && {
      id: analysis.resourceMatchAnalysis.id,
      status: analysis.resourceMatchAnalysis.status,
      allRequirementsSatisfied:
        analysis.resourceMatchAnalysis.allRequirementsSatisfied,
      modelVersion: analysis.resourceMatchAnalysis.modelVersion,
    },
    duration:
      analysis.predictedDurationMin === null
        ? null
        : {
            requestedDurationMin: analysis.requestedDurationMin,
            predictedDurationMin: analysis.predictedDurationMin,
            durationDeltaMin: analysis.durationDeltaMin,
            fitsWindow: analysis.durationFitsWindow,
            fitShortfallMin: analysis.fitShortfallMin,
            drivers: analysis.durationDrivers,
            modelVersion: analysis.durationModelVersion,
          },
    overrun:
      analysis.overrunProbability === null
        ? null
        : {
            probability: analysis.overrunProbability,
            riskClass: analysis.overrunRiskClass,
            reasons: analysis.overrunReasons,
            modelVersion: analysis.overrunModelVersion,
          },
    status: analysis.status,
    generatedAt: analysis.generatedAt,
    ...((durationError || overrunError) && {
      errors: { duration: durationError, overrun: overrunError },
    }),
  };
};

const loadCandidateWindow = (id) =>
  prisma.corridorCandidateWindow.findUnique({
    where: { id },
    include: {
      corridorAnalysis: {
        include: { section: { include: sectionInclude } },
      },
    },
  });

const loadTasksInInputOrder = async (taskIds) => {
  const tasks = await prisma.maintenanceTask.findMany({
    where: { taskId: { in: taskIds } },
    include: { asset: true },
  });
  const byTaskId = new Map(tasks.map((task) => [task.taskId, task]));
  const missing = taskIds.find((taskId) => !byTaskId.has(taskId));
  if (missing) throw createHttpError(404, `MaintenanceTask ${missing} not found`);
  return taskIds.map((taskId) => byTaskId.get(taskId));
};

const sameTaskIds = (left, right) => {
  if (!Array.isArray(left) || left.length !== right.length) return false;
  const values = new Set(left);
  return values.size === left.length && right.every((value) => values.has(value));
};

const validateResourceMatchContext = async (
  resourceMatchAnalysisId,
  { sectionId, candidateWindow, taskIds },
) => {
  if (resourceMatchAnalysisId === undefined) return null;
  const resourceMatch = await prisma.resourceMatchAnalysis.findUnique({
    where: { id: resourceMatchAnalysisId },
  });
  if (!resourceMatch) {
    throw createHttpError(404, "Resource match analysis not found");
  }
  const intervalMatches =
    resourceMatch.requiredStart.getTime() === candidateWindow.startTime.getTime() &&
    resourceMatch.requiredEnd.getTime() === candidateWindow.endTime.getTime();
  if (
    resourceMatch.sectionId !== sectionId ||
    resourceMatch.corridorCandidateWindowId !== candidateWindow.id ||
    !intervalMatches ||
    !sameTaskIds(asArray(resourceMatch.taskIdsSnapshot), taskIds) ||
    !USABLE_RESOURCE_MATCH_STATUSES.includes(resourceMatch.status)
  ) {
    throw domainError(
      400,
      "RESOURCE_MATCH_CONTEXT_MISMATCH",
      "Resource match analysis does not match the supplied task and candidate context",
    );
  }
  return resourceMatch;
};

const loadAndValidateContext = async (user, input) => {
  const candidateWindow = await loadCandidateWindow(
    input.corridorCandidateWindowId,
  );
  if (!candidateWindow) {
    throw createHttpError(404, "Corridor candidate window not found");
  }
  const section = candidateWindow.corridorAnalysis.section;
  if (!canAccessSection(user, section)) {
    throw createHttpError(403, "Section is outside your access scope");
  }

  const tasks = await loadTasksInInputOrder(input.taskIds);
  const invalidStatus = tasks.find((task) => task.status !== "VALIDATED");
  if (invalidStatus) {
    throw createHttpError(
      409,
      `MaintenanceTask ${invalidStatus.taskId} must be VALIDATED`,
    );
  }
  const taskSectionId = tasks[0].sectionId;
  if (tasks.some((task) => task.sectionId !== taskSectionId)) {
    throw domainError(
      400,
      "TASK_SECTION_MISMATCH",
      "All MaintenanceTasks must belong to one Section",
    );
  }
  if (taskSectionId !== section.id) {
    throw domainError(
      400,
      "TASK_WINDOW_SECTION_MISMATCH",
      "MaintenanceTasks and candidate window must belong to the same Section",
    );
  }
  if (tasks.length !== 1) {
    throw domainError(
      422,
      "MODEL_GROUP_CONTEXT_UNSUPPORTED",
      "Duration/overrun model v1 does not define multi-task duration or crew aggregation",
    );
  }

  const resourceMatch = await validateResourceMatchContext(
    input.resourceMatchAnalysisId,
    { sectionId: section.id, candidateWindow, taskIds: input.taskIds },
  );
  return { candidateWindow, section, tasks, resourceMatch };
};

const settle = async (operation) => {
  try {
    return { status: "fulfilled", value: await operation() };
  } catch (reason) {
    return { status: "rejected", reason };
  }
};

const safeAiError = (error) =>
  error?.expose === true && typeof error.code === "string"
    ? error
    : createAiError("AI_REQUEST_FAILED");

const resultError = (result) =>
  result.status === "rejected" ? safeAiError(result.reason) : null;

export const analyzeCandidateBlock = async (user, input) => {
  const { candidateWindow, section, tasks, resourceMatch } =
    await loadAndValidateContext(user, input);
  const requestedDurationMin = tasks[0].requestedDurationMin;
  const candidateWindowDurationMin = windowDurationMinutes(
    candidateWindow.startTime,
    candidateWindow.endTime,
  );
  const analysis = await prisma.candidateBlockAnalysis.create({
    data: {
      sectionId: section.id,
      corridorCandidateWindowId: candidateWindow.id,
      resourceMatchAnalysisId: resourceMatch?.id ?? null,
      taskIdsSnapshot: input.taskIds,
      requestedDurationMin,
      candidateStart: candidateWindow.startTime,
      candidateEnd: candidateWindow.endTime,
      status: "RUNNING",
      inputSnapshot: {
        contract: {
          dependency: BLOCK_MODEL_CONTRACT.dependency,
          timezone: BLOCK_MODEL_CONTRACT.timezone,
        },
        duration: null,
        overrun: null,
      },
    },
  });
  let finalized = false;

  try {
    const history = await getHistoricalProductivityFeature({
      sectionId: section.id,
      department: tasks[0].department,
    });
    const modelInputs = buildBlockModelFeatures({
      tasks,
      section,
      candidateWindow,
      historicalProductivity: history.value,
      historicalProductivitySource: history.source,
      historicalBlockId: history.historicalBlockId,
    });
    await prisma.candidateBlockAnalysis.update({
      where: { id: analysis.id },
      data: {
        inputSnapshot: {
          contract: {
            dependency: BLOCK_MODEL_CONTRACT.dependency,
            timezone: BLOCK_MODEL_CONTRACT.timezone,
          },
          duration: modelInputs.duration,
          overrun: modelInputs.overrun,
          featureSources: modelInputs.featureSources,
        },
      },
    });

    const logContext = {
      analysisId: analysis.id,
      sectionId: section.id,
      taskCount: tasks.length,
      candidateWindowId: candidateWindow.id,
    };
    const [duration, overrun] = await Promise.all([
      settle(() =>
        predictDuration(modelInputs.duration, {
          logContext: { ...logContext, model: "duration" },
        }),
      ),
      settle(() =>
        predictOverrun(modelInputs.overrun, {
          logContext: { ...logContext, model: "overrun" },
        }),
      ),
    ]);
    const durationError = resultError(duration);
    const overrunError = resultError(overrun);
    const successCount = [duration, overrun].filter(
      (result) => result.status === "fulfilled",
    ).length;
    const status =
      successCount === 2
        ? "SUCCEEDED"
        : successCount === 1
          ? "PARTIAL"
          : "FAILED";
    const predictedDurationMin =
      duration.status === "fulfilled"
        ? duration.value.predictedDurationMin
        : null;
    const firstError = durationError || overrunError;

    const completed = await prisma.candidateBlockAnalysis.update({
      where: { id: analysis.id },
      data: {
        status,
        ...(duration.status === "fulfilled" && {
          predictedDurationMin,
          durationDeltaMin: predictedDurationMin - requestedDurationMin,
          durationFitsWindow:
            predictedDurationMin <= candidateWindowDurationMin,
          fitShortfallMin: Math.max(
            0,
            predictedDurationMin - candidateWindowDurationMin,
          ),
          durationModelVersion: duration.value.durationModelVersion,
          durationDrivers: duration.value.durationDrivers,
        }),
        ...(overrun.status === "fulfilled" && {
          overrunProbability: overrun.value.overrunProbability,
          overrunRiskClass: overrun.value.overrunRiskClass,
          overrunModelVersion: overrun.value.overrunModelVersion,
          overrunReasons: overrun.value.overrunReasons,
        }),
        durationErrorCode: durationError?.code ?? null,
        durationErrorMessage: durationError?.message ?? null,
        overrunErrorCode: overrunError?.code ?? null,
        overrunErrorMessage: overrunError?.message ?? null,
        errorCode: status === "FAILED" ? firstError.code : null,
        errorMessage: status === "FAILED" ? firstError.message : null,
      },
      include: analysisInclude,
    });
    finalized = true;
    if (status === "FAILED") {
      firstError.analysisId = analysis.id;
      throw firstError;
    }
    return completed;
  } catch (error) {
    if (!finalized) {
      const safeError = safeAiError(error);
      await prisma.candidateBlockAnalysis
        .update({
          where: { id: analysis.id },
          data: {
            status: "FAILED",
            durationErrorCode: safeError.code,
            durationErrorMessage: safeError.message,
            overrunErrorCode: safeError.code,
            overrunErrorMessage: safeError.message,
            errorCode: safeError.code,
            errorMessage: safeError.message,
          },
        })
        .catch(() => undefined);
      safeError.analysisId = analysis.id;
      throw safeError;
    }
    throw error;
  }
};

export const getStoredCandidateBlockAnalysis = async (user, analysisId) => {
  const analysis = await prisma.candidateBlockAnalysis.findUnique({
    where: { id: analysisId },
    include: analysisInclude,
  });
  if (!analysis) throw createHttpError(404, "Block analysis not found");
  if (!canAccessSection(user, analysis.section)) {
    throw createHttpError(403, "Block analysis is outside your access scope");
  }
  return analysis;
};

export const refreshCandidateBlockAnalysis = async (user, analysisId) => {
  const stored = await getStoredCandidateBlockAnalysis(user, analysisId);
  const taskIds = asArray(stored.taskIdsSnapshot);
  if (!taskIds.length) {
    throw domainError(
      409,
      "ANALYSIS_CONTEXT_INVALID",
      "Stored block analysis has no task context",
    );
  }
  return analyzeCandidateBlock(user, {
    taskIds,
    corridorCandidateWindowId: stored.corridorCandidateWindowId,
    ...(stored.resourceMatchAnalysisId !== null && {
      resourceMatchAnalysisId: stored.resourceMatchAnalysisId,
    }),
  });
};
