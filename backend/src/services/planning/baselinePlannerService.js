import prisma from "../../config/prisma.js";
import { analyzeCandidateBlock } from "../blockAnalysis/blockAnalysisService.js";
import { generateCorridorAnalysis } from "../corridor/corridorAnalysisService.js";
import { calculateWindowImpact } from "../corridor/trafficImpactService.js";
import { generateResourceMatchAnalysis } from "../resources/resourceMatchingAnalysisService.js";
import { allocateBaselineResources } from "./baselineResourceAllocator.js";
import {
  endAfterMinutes,
  hasSectionConflict,
  intervalDurationMinutes,
  intervalFits,
} from "./planningConflictService.js";
import {
  PLANNING_WARNINGS,
  UNSCHEDULED_REASONS,
} from "./planningConstants.js";

const REASON_PRIORITY = Object.freeze({
  NO_CORRIDOR_WINDOW: 1,
  SECTION_CONFLICT: 2,
  NO_AVAILABLE_RESOURCE: 3,
  RESOURCE_CONFLICT: 4,
  DURATION_DOES_NOT_FIT: 5,
  UNSUPPORTED_MODEL_CONTEXT: 6,
  CORRIDOR_ANALYSIS_FAILED: 7,
  DURATION_ANALYSIS_FAILED: 8,
  NO_TASK_TIME_WINDOW: 9,
});

const asFinite = (value, fallback) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

export const compareCorridorCandidates = (left, right) =>
  asFinite(left.affectedTrainMinutes, Number.POSITIVE_INFINITY) -
    asFinite(right.affectedTrainMinutes, Number.POSITIVE_INFINITY) ||
  asFinite(left.totalTrainsAffected, Number.POSITIVE_INFINITY) -
    asFinite(right.totalTrainsAffected, Number.POSITIVE_INFINITY) ||
  asFinite(right.availabilityScore, Number.NEGATIVE_INFINITY) -
    asFinite(left.availabilityScore, Number.NEGATIVE_INFINITY) ||
  new Date(left.startTime).getTime() - new Date(right.startTime).getTime() ||
  left.id - right.id;

export const deriveBlockTypes = (task) => [
  ...(task.trafficBlockRequired ? ["TRAFFIC"] : []),
  ...(task.powerBlockRequired ? ["POWER"] : []),
  ...(task.disconnectionRequired ? ["DISCONNECTION"] : []),
];

const defaultTrafficImpact = async (sectionId, startTime, endTime) => {
  const where = {
    sectionId,
    entryTime: { lt: endTime },
    exitTime: { gt: startTime },
  };
  const [passengerMovements, freightMovements] = await Promise.all([
    prisma.trainMovement.findMany({ where }),
    prisma.freightForecast.findMany({ where }),
  ]);
  return calculateWindowImpact(
    { startTime, endTime },
    passengerMovements,
    freightMovements,
  );
};

const defaultDependencies = Object.freeze({
  generateCorridorAnalysis,
  generateResourceMatchAnalysis,
  analyzeCandidateBlock,
  calculateTrafficImpact: defaultTrafficImpact,
});

const technicalFailure = (task, stage, error, reasonCode) => ({
  taskId: task.taskId,
  stage,
  reasonCode,
  errorCode: error?.code || "PLANNING_DEPENDENCY_FAILED",
  message: error?.expose === true ? error.message : `${stage} failed`,
});

const unsupportedContext = (error) =>
  error?.code === "MODEL_GROUP_CONTEXT_UNSUPPORTED" ||
  error?.code === "AI_FEATURE_MISSING" ||
  error?.status === 422;

const chooseReason = (reasons) =>
  reasons.reduce(
    (selected, reason) =>
      !selected || REASON_PRIORITY[reason.reasonCode] > REASON_PRIORITY[selected.reasonCode]
        ? reason
        : selected,
    null,
  );

const attemptCandidates = async ({
  user,
  task,
  corridor,
  selectedBlocks,
  dependencies,
  reasons,
  technicalFailures,
  retryDurations,
}) => {
  const candidates = [...(corridor.candidateWindows || [])].sort(
    compareCorridorCandidates,
  );
  if (!candidates.length) {
    reasons.push({
      reasonCode: UNSCHEDULED_REASONS.NO_CORRIDOR_WINDOW,
      reasonMessage: "Corridor analysis produced no candidate windows",
    });
    return null;
  }

  for (const candidate of candidates) {
    if (
      !intervalFits(
        candidate.startTime,
        candidate.endTime,
        task.effectiveStart,
        task.effectiveEnd,
      )
    ) {
      reasons.push({
        reasonCode: UNSCHEDULED_REASONS.NO_TASK_TIME_WINDOW,
        reasonMessage: "Candidate window is outside the task maintenance interval",
      });
      continue;
    }
    if (
      hasSectionConflict(
        selectedBlocks,
        task.sectionId,
        candidate.startTime,
        candidate.endTime,
      )
    ) {
      reasons.push({
        reasonCode: UNSCHEDULED_REASONS.SECTION_CONFLICT,
        reasonMessage: "Candidate overlaps another baseline block on the same section",
      });
      continue;
    }

    let resourceMatch;
    try {
      resourceMatch = await dependencies.generateResourceMatchAnalysis(user, {
        taskIds: [task.taskId],
        corridorCandidateWindowId: candidate.id,
      });
    } catch (error) {
      const reasonCode = unsupportedContext(error)
        ? UNSCHEDULED_REASONS.UNSUPPORTED_MODEL_CONTEXT
        : UNSCHEDULED_REASONS.NO_AVAILABLE_RESOURCE;
      reasons.push({ reasonCode, reasonMessage: error.message });
      technicalFailures.push(
        technicalFailure(task, "RESOURCE_MATCHING", error, reasonCode),
      );
      continue;
    }

    const allocation = allocateBaselineResources({
      resourceMatchAnalysis: resourceMatch,
      selectedBlocks,
      startTime: candidate.startTime,
      endTime: candidate.endTime,
    });
    if (!allocation.ok) {
      reasons.push({
        reasonCode: allocation.reasonCode,
        reasonMessage:
          allocation.reasonCode === UNSCHEDULED_REASONS.RESOURCE_CONFLICT
            ? "All eligible resources conflict with another baseline block"
            : "No eligible resource satisfies every task requirement",
      });
      continue;
    }

    let blockAnalysis;
    try {
      blockAnalysis = await dependencies.analyzeCandidateBlock(user, {
        taskIds: [task.taskId],
        corridorCandidateWindowId: candidate.id,
        resourceMatchAnalysisId: resourceMatch.id,
      });
    } catch (error) {
      const reasonCode = unsupportedContext(error)
        ? UNSCHEDULED_REASONS.UNSUPPORTED_MODEL_CONTEXT
        : UNSCHEDULED_REASONS.DURATION_ANALYSIS_FAILED;
      reasons.push({ reasonCode, reasonMessage: error.message });
      technicalFailures.push(
        technicalFailure(task, "BLOCK_ANALYSIS", error, reasonCode),
      );
      continue;
    }

    if (blockAnalysis.overrunErrorCode) {
      technicalFailures.push(
        technicalFailure(
          task,
          "OVERRUN_ANALYSIS",
          {
            code: blockAnalysis.overrunErrorCode,
            message: blockAnalysis.overrunErrorMessage,
            expose: true,
          },
          UNSCHEDULED_REASONS.DURATION_ANALYSIS_FAILED,
        ),
      );
    }
    const predictedDurationMin = blockAnalysis.predictedDurationMin;
    if (!Number.isSafeInteger(predictedDurationMin) || predictedDurationMin <= 0) {
      reasons.push({
        reasonCode: UNSCHEDULED_REASONS.DURATION_ANALYSIS_FAILED,
        reasonMessage: "A valid duration prediction was not available",
      });
      technicalFailures.push(
        technicalFailure(
          task,
          "DURATION_ANALYSIS",
          {
            code: blockAnalysis.durationErrorCode || "DURATION_RESULT_INVALID",
            message: blockAnalysis.durationErrorMessage,
            expose: true,
          },
          UNSCHEDULED_REASONS.DURATION_ANALYSIS_FAILED,
        ),
      );
      continue;
    }

    const finalEnd = endAfterMinutes(candidate.startTime, predictedDurationMin);
    if (
      !intervalFits(
        candidate.startTime,
        finalEnd,
        task.effectiveStart,
        task.effectiveEnd,
      ) ||
      finalEnd > candidate.endTime
    ) {
      reasons.push({
        reasonCode: UNSCHEDULED_REASONS.DURATION_DOES_NOT_FIT,
        reasonMessage: "Predicted duration does not fit the candidate window",
      });
      if (predictedDurationMin > task.requestedDurationMin) {
        retryDurations.push(predictedDurationMin);
      }
      continue;
    }

    let traffic;
    try {
      traffic = await dependencies.calculateTrafficImpact(
        task.sectionId,
        candidate.startTime,
        finalEnd,
      );
    } catch (error) {
      reasons.push({
        reasonCode: UNSCHEDULED_REASONS.CORRIDOR_ANALYSIS_FAILED,
        reasonMessage: "Final traffic impact could not be calculated",
      });
      technicalFailures.push(
        technicalFailure(
          task,
          "TRAFFIC_IMPACT",
          error,
          UNSCHEDULED_REASONS.CORRIDOR_ANALYSIS_FAILED,
        ),
      );
      continue;
    }
    return {
      sectionId: task.sectionId,
      startTime: candidate.startTime,
      endTime: finalEnd,
      blockTypes: deriveBlockTypes(task),
      requestedDurationMin: task.requestedDurationMin,
      predictedDurationMin,
      reservedDurationMin: predictedDurationMin,
      overrunProbability: blockAnalysis.overrunProbability,
      overrunRiskClass: blockAnalysis.overrunRiskClass,
      corridorAvailabilityScore:
        candidate.availabilityScore ?? corridor.corridorAvailabilityScore,
      passengerTrainsAffected: traffic.passengerTrainsAffected,
      freightTrainsAffected: traffic.freightTrainsAffected,
      affectedTrainMinutes: traffic.affectedTrainMinutes,
      corridorAnalysisId: corridor.id,
      resourceMatchAnalysisId: resourceMatch.id,
      blockAnalysisId: blockAnalysis.id,
      tasks: [{ id: task.id, taskId: task.taskId }],
      resources: allocation.resources,
    };
  }
  return null;
};

export const runBaselinePlanner = async (
  { user, tasks },
  { dependencies: overrides = {} } = {},
) => {
  const dependencies = { ...defaultDependencies, ...overrides };
  const result = {
    blocks: [],
    unscheduledTasks: [],
    warnings: [],
    technicalFailures: [],
  };

  for (const task of tasks) {
    if (task.priorityScore === null) {
      result.warnings.push({
        code: PLANNING_WARNINGS.TASK_MISSING_PRIORITY_PREDICTION,
        taskId: task.taskId,
      });
    }
    const reasons = [];
    const effectiveDuration = intervalDurationMinutes(
      task.effectiveStart,
      task.effectiveEnd,
    );
    if (task.requestedDurationMin > effectiveDuration) {
      result.unscheduledTasks.push({
        task,
        reasonCode: UNSCHEDULED_REASONS.NO_TASK_TIME_WINDOW,
        reasonMessage: "Requested duration does not fit the effective task window",
      });
      continue;
    }

    let corridor;
    try {
      corridor = await dependencies.generateCorridorAnalysis(user, {
        sectionId: task.sectionId,
        blockDurationMin: task.requestedDurationMin,
        planningStart: task.effectiveStart,
        planningEnd: task.effectiveEnd,
      });
    } catch (error) {
      const reasonCode = unsupportedContext(error)
        ? UNSCHEDULED_REASONS.UNSUPPORTED_MODEL_CONTEXT
        : UNSCHEDULED_REASONS.CORRIDOR_ANALYSIS_FAILED;
      result.unscheduledTasks.push({
        task,
        reasonCode,
        reasonMessage: error.message,
      });
      result.technicalFailures.push(
        technicalFailure(task, "CORRIDOR_ANALYSIS", error, reasonCode),
      );
      continue;
    }

    const retryDurations = [];
    let block = await attemptCandidates({
      user,
      task,
      corridor,
      selectedBlocks: result.blocks,
      dependencies,
      reasons,
      technicalFailures: result.technicalFailures,
      retryDurations,
    });

    if (!block && retryDurations.length) {
      const retryDuration = retryDurations[0];
      if (retryDuration <= effectiveDuration) {
        try {
          const retryCorridor = await dependencies.generateCorridorAnalysis(user, {
            sectionId: task.sectionId,
            blockDurationMin: retryDuration,
            planningStart: task.effectiveStart,
            planningEnd: task.effectiveEnd,
          });
          block = await attemptCandidates({
            user,
            task,
            corridor: retryCorridor,
            selectedBlocks: result.blocks,
            dependencies,
            reasons,
            technicalFailures: result.technicalFailures,
            retryDurations: [],
          });
        } catch (error) {
          reasons.push({
            reasonCode: UNSCHEDULED_REASONS.CORRIDOR_ANALYSIS_FAILED,
            reasonMessage: error.message,
          });
          result.technicalFailures.push(
            technicalFailure(
              task,
              "DURATION_ADJUSTED_CORRIDOR",
              error,
              UNSCHEDULED_REASONS.CORRIDOR_ANALYSIS_FAILED,
            ),
          );
        }
      }
    }

    if (block) {
      result.blocks.push(block);
    } else {
      const reason = chooseReason(reasons) || {
        reasonCode: UNSCHEDULED_REASONS.NO_CORRIDOR_WINDOW,
        reasonMessage: "No feasible corridor candidate was found",
      };
      result.unscheduledTasks.push({ task, ...reason });
    }
  }

  return result;
};
