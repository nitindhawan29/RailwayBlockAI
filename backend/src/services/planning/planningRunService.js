import prisma from "../../config/prisma.js";
import { getPlanningConfig } from "../../config/planning.js";
import createHttpError from "../../utils/httpError.js";
import { runBaselinePlanner } from "./baselinePlannerService.js";
import {
  baselinePlanInclude,
  persistBaselinePlan,
} from "./planPersistenceService.js";
import { selectPlanningTasks } from "./planningTaskSelector.js";

const runInclude = {
  plans: {
    where: { kind: "BASELINE" },
    include: baselinePlanInclude,
  },
};

const planningError = (status, code, message) => {
  const error = createHttpError(status, message);
  error.code = code;
  error.expose = true;
  return error;
};

const canAccessRun = (user, run) =>
  user.role === "ADMIN" || run.createdByUserId === user.id;

const assertRunAccess = (user, run) => {
  if (!canAccessRun(user, run)) {
    throw createHttpError(403, "Planning run is outside your access scope");
  }
};

const planSummary = (plan) =>
  plan && {
    planId: plan.planId,
    plannerVersion: plan.plannerVersion,
    eligibleTasks: plan.blocks.length + plan.unscheduled.length,
    scheduledTasks: plan.blocks.length,
    unscheduledTasks: plan.unscheduled.length,
    blockCount: plan.blocks.length,
  };

export const toPlanningRunResponse = (run) => {
  const baseline = run.plans?.find((plan) => plan.kind === "BASELINE") || null;
  return {
    runId: run.runId,
    planningType: run.planningType,
    strategy: run.strategy,
    status: run.status,
    horizon: { start: run.horizonStart, end: run.horizonEnd },
    maxSolverTimeSeconds: run.maxSolverTimeSeconds,
    baselinePlan: planSummary(baseline),
    warnings: Array.isArray(run.warnings) ? run.warnings : [],
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    createdAt: run.createdAt,
    ...(run.status === "FAILED" && {
      error: { code: run.errorCode, message: run.errorMessage },
    }),
  };
};

export const toBaselinePlanResponse = (plan) => ({
  planId: plan.planId,
  kind: plan.kind,
  plannerEngine: plan.plannerEngine,
  plannerVersion: plan.plannerVersion,
  status: plan.status,
  generatedAt: plan.generatedAt,
  blocks: plan.blocks.map((block) => ({
    blockId: block.blockId,
    section: {
      id: block.section.id,
      code: block.section.externalId,
      name: block.section.name,
      fromStation: block.section.fromStation.code,
      toStation: block.section.toStation.code,
    },
    startTime: block.startTime,
    endTime: block.endTime,
    blockTypes: Array.isArray(block.blockTypes) ? block.blockTypes : [],
    taskIds: block.tasks.map((item) => item.maintenanceTask.taskId),
    resourceIds: block.resources.map((item) => item.resource.resourceId),
    resources: block.resources.map((item) => ({
      resourceId: item.resource.resourceId,
      availabilityProbability: item.availabilityProbability,
    })),
    requestedDurationMin: block.requestedDurationMin,
    predictedDurationMin: block.predictedDurationMin,
    reservedDurationMin: block.reservedDurationMin,
    overrunProbability: block.overrunProbability,
    overrunRiskClass: block.overrunRiskClass,
    corridorAvailabilityScore: block.corridorAvailabilityScore,
    passengerTrainsAffected: block.passengerTrainsAffected,
    freightTrainsAffected: block.freightTrainsAffected,
    affectedTrainMinutes: block.affectedTrainMinutes,
    provenance: {
      corridorAnalysisId: block.corridorAnalysisId,
      resourceMatchAnalysisId: block.resourceMatchAnalysisId,
      blockAnalysisId: block.blockAnalysisId,
    },
  })),
  unscheduledTasks: plan.unscheduled.map((item) => ({
    taskId: item.maintenanceTask.taskId,
    reasonCode: item.reasonCode,
    reasonMessage: item.reasonMessage,
  })),
});

const loadRun = (runId) =>
  prisma.planningRun.findUnique({ where: { runId }, include: runInclude });

export const createPlanningRun = async (
  user,
  input,
  {
    selector = selectPlanningTasks,
    planner = runBaselinePlanner,
    persister = persistBaselinePlan,
    config = getPlanningConfig(),
  } = {},
) => {
  const startedAt = new Date();
  const created = await prisma.planningRun.create({
    data: {
      planningType: input.planningType,
      strategy: input.strategy,
      horizonStart: input.horizonStart,
      horizonEnd: input.horizonEnd,
      maxSolverTimeSeconds: input.maxSolverTimeSeconds,
      status: "RUNNING",
      createdByUserId: user.id,
      startedAt,
    },
  });

  try {
    const tasks = await selector(user, input);
    if (tasks.length > config.maxTasksPerRun) {
      throw planningError(
        400,
        "PLANNING_TASK_LIMIT_EXCEEDED",
        `Planning run contains ${tasks.length} eligible tasks; narrow the scope or horizon to at most ${config.maxTasksPerRun}`,
      );
    }

    const result = await planner({ user, tasks, planningRun: created });
    await persister(created.id, result);
    const warningValues = [
      ...result.warnings,
      ...result.technicalFailures.map((failure) => ({
        code: failure.reasonCode,
        taskId: failure.taskId,
        stage: failure.stage,
        errorCode: failure.errorCode,
      })),
    ];
    const status = result.technicalFailures.length ? "PARTIAL" : "SUCCEEDED";
    await prisma.planningRun.update({
      where: { id: created.id },
      data: {
        status,
        warnings: warningValues,
        completedAt: new Date(),
      },
    });
    return loadRun(created.runId);
  } catch (error) {
    await prisma.planningRun
      .update({
        where: { id: created.id },
        data: {
          status: "FAILED",
          completedAt: new Date(),
          errorCode: error.code || "PLANNING_RUN_FAILED",
          errorMessage:
            error.expose === true ? error.message : "Planning run failed",
        },
      })
      .catch(() => undefined);
    throw error;
  }
};

export const getPlanningRun = async (user, runId) => {
  const run = await loadRun(runId);
  if (!run) throw createHttpError(404, "Planning run not found");
  assertRunAccess(user, run);
  return run;
};

export const getBaselinePlan = async (user, runId) => {
  const run = await prisma.planningRun.findUnique({ where: { runId } });
  if (!run) throw createHttpError(404, "Planning run not found");
  assertRunAccess(user, run);
  const plan = await prisma.plan.findUnique({
    where: { planningRunId_kind: { planningRunId: run.id, kind: "BASELINE" } },
    include: baselinePlanInclude,
  });
  if (!plan) throw createHttpError(404, "Baseline plan not found");
  return plan;
};
