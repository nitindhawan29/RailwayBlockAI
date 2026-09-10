import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { baselinePlanInclude } from "../planning/planPersistenceService.js";
import {
  optimizedPlanInclude,
  persistOptimizedPlan,
} from "../planning/optimizedPlanPersistenceService.js";
import { buildOptimizerInput } from "./optimizerInputBuilder.js";
import { getOptimizerClient } from "./optimizerClient.js";
import { validateOptimizerResponse } from "./optimizerContractValidator.js";
import { assertPlanScope } from "../planning/planningReadAccessService.js";

const successfulStatuses = new Set(["OPTIMAL", "FEASIBLE"]);

const planningError = (status, code, message) => {
  const error = createHttpError(status, message);
  error.code = code;
  error.expose = true;
  return error;
};

const assertAccess = (user, run) => {
  if (user.role !== "ADMIN" && run.createdByUserId !== user.id) {
    throw createHttpError(403, "Planning run is outside your access scope");
  }
};

const loadRunAndBaseline = async (runId, client) => {
  const run = await client.planningRun.findUnique({ where: { runId } });
  if (!run) throw planningError(404, "PLANNING_RUN_NOT_FOUND", "Planning run not found");
  const baseline = await client.plan.findUnique({
    where: { planningRunId_kind: { planningRunId: run.id, kind: "BASELINE" } },
    include: baselinePlanInclude,
  });
  if (!baseline) {
    throw planningError(409, "BASELINE_PLAN_REQUIRED", "A baseline plan is required before optimization");
  }
  return { run, baseline };
};

const finishWithoutPlan = (attemptId, result, client) =>
  client.optimizationAttempt.update({
    where: { id: attemptId },
    data: {
      status: "SUCCEEDED",
      solverStatus: result.solverStatus,
      solverVersion: result.solverVersion,
      objectiveValue: result.objectiveValue,
      bestBound: result.bestBound,
      relativeGap: result.relativeGap,
      wallTimeMs: result.solverTimeMs,
      outputSummary: {
        blockCount: 0,
        scheduledTasks: 0,
        unscheduledTasks: result.unscheduledTasks.length,
      },
      completedAt: new Date(),
    },
  });

const markFailed = async (attemptId, error, client) => {
  await client.optimizationAttempt
    .update({
      where: { id: attemptId },
      data: {
        status: "FAILED",
        solverStatus: error.solverStatus ?? "ERROR",
        errorCode: error.code || "OPTIMIZATION_FAILED",
        errorMessage: error.expose === true ? error.message : "Optimization failed",
        completedAt: new Date(),
      },
    })
    .catch(() => undefined);
};

export const optimizePlanningRun = async (
  user,
  runId,
  {
    client = prisma,
    inputBuilder = buildOptimizerInput,
    optimizer = getOptimizerClient(),
    validator = validateOptimizerResponse,
    persister = persistOptimizedPlan,
  } = {},
) => {
  const { run, baseline } = await loadRunAndBaseline(runId, client);
  assertAccess(user, run);
  const existing = await client.plan.findUnique({
    where: { planningRunId_kind: { planningRunId: run.id, kind: "OPTIMIZED" } },
  });
  if (existing) {
    throw planningError(
      409,
      "OPTIMIZED_PLAN_ALREADY_EXISTS",
      "An optimized plan already exists for this PlanningRun",
    );
  }

  let attempt;
  try {
    attempt = await client.optimizationAttempt.create({
      data: {
        planningRunId: run.id,
        status: "RUNNING",
        startedAt: new Date(),
        inputSnapshot: {
          planningRunId: run.runId,
          baselinePlanId: baseline.planId,
        },
      },
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw planningError(
        409,
        "OPTIMIZATION_ALREADY_RUNNING",
        "Optimization is already running for this PlanningRun",
      );
    }
    throw error;
  }

  try {
    const built = await inputBuilder({ user, run, baseline }, { client });
    await client.optimizationAttempt.update({
      where: { id: attempt.id },
      data: { inputSnapshot: built.snapshot },
    });
    const response = await optimizer.optimize(built.payload);
    const result = validator(response, built.context);
    if (result.solverStatus === "MODEL_INVALID") {
      const error = planningError(
        502,
        "OPTIMIZER_BAD_RESPONSE",
        "Optimizer reported an invalid model",
      );
      error.solverStatus = result.solverStatus;
      throw error;
    }
    if (!successfulStatuses.has(result.solverStatus)) {
      await finishWithoutPlan(attempt.id, result, client);
      return { run, result, plan: null };
    }
    const plan = await persister(
      { run, attemptId: attempt.id, result, context: built.context },
      { client },
    );
    return { run, result, plan };
  } catch (error) {
    await markFailed(attempt.id, error, client);
    if (error?.code === "P2002") {
      throw planningError(
        409,
        "OPTIMIZED_PLAN_ALREADY_EXISTS",
        "An optimized plan already exists for this PlanningRun",
      );
    }
    throw error;
  }
};

export const getOptimizedPlan = async (user, runId, { client = prisma } = {}) => {
  const run = await client.planningRun.findUnique({ where: { runId } });
  if (!run) throw planningError(404, "PLANNING_RUN_NOT_FOUND", "Planning run not found");
  assertAccess(user, run);
  const plan = await client.plan.findUnique({
    where: { planningRunId_kind: { planningRunId: run.id, kind: "OPTIMIZED" } },
    include: optimizedPlanInclude,
  });
  if (!plan) throw planningError(404, "OPTIMIZED_PLAN_NOT_FOUND", "Optimized plan not found");
  assertPlanScope(user, { ...plan, planningRun: run });
  return plan;
};
