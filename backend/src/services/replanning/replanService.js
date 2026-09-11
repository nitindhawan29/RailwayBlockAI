import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { getOptimizerClient } from "../optimizer/optimizerClient.js";
import { validateOptimizerResponse } from "../optimizer/optimizerContractValidator.js";
import {
  loadPlanForLock,
  planLockInclude,
} from "../planning/planLockValidationService.js";
import { assertPlanScope } from "../planning/planningReadAccessService.js";
import { analyzeReplanImpact } from "./replanImpactService.js";
import { buildReplanOptimizerInput } from "./replanInputBuilder.js";
import { persistReplan } from "./replanPlanService.js";

const SUCCESS = new Set(["OPTIMAL", "FEASIBLE"]);

const domainError = (status, code, message) => {
  const error = createHttpError(status, message);
  error.code = code;
  error.expose = true;
  return error;
};

const assertCurrentSource = (source) => {
  if (source.status === "SUPERSEDED") {
    throw domainError(409, "REPLAN_SOURCE_SUPERSEDED", "Source Plan has been superseded");
  }
  if (source.status !== "LOCKED" || source.planningRun.operationalPlanId !== source.id) {
    throw domainError(409, "REPLAN_SOURCE_NOT_OPERATIONAL", "Source Plan must be the current LOCKED operational Plan");
  }
};

const createTracking = async (user, source, input, impact, client) => {
  try {
    return await client.$transaction(async (transaction) => {
      const current = await transaction.plan.findUnique({
        where: { id: source.id },
        include: { planningRun: true },
      });
      assertCurrentSource(current);
      const planningRun = await transaction.planningRun.create({
        data: {
          planningType: source.planningRun.planningType,
          strategy: source.planningRun.strategy,
          horizonStart: source.planningRun.horizonStart,
          horizonEnd: source.planningRun.horizonEnd,
          maxSolverTimeSeconds: source.planningRun.maxSolverTimeSeconds,
          status: "RUNNING",
          createdByUserId: user.id,
          startedAt: new Date(),
        },
      });
      const replan = await transaction.replanningRun.create({
        data: {
          sourcePlanId: source.id,
          activeSourcePlanId: source.id,
          planningRunId: planningRun.id,
          triggerType: input.triggerType,
          mode: input.mode,
          effectiveAt: input.effectiveAt,
          reason: input.reason,
          triggerSnapshot: impact.triggerSnapshot,
          impactSnapshot: impact.impactSnapshot,
          status: "RUNNING",
          createdByUserId: user.id,
          startedAt: new Date(),
        },
      });
      const attempt = await transaction.optimizationAttempt.create({
        data: {
          planningRunId: planningRun.id,
          status: "RUNNING",
          inputSnapshot: {
            replanId: replan.replanId,
            sourcePlanId: source.planId,
          },
        },
      });
      return { planningRun, replan, attempt };
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw domainError(409, "REPLANNING_ALREADY_RUNNING", "Replanning is already running for this source Plan");
    }
    throw error;
  }
};

const finishWithoutPlan = async (tracking, result, client) => {
  const completedAt = new Date();
  await client.$transaction([
    client.optimizationAttempt.update({
      where: { id: tracking.attempt.id },
      data: {
        status: "SUCCEEDED",
        solverStatus: result.solverStatus,
        solverVersion: result.solverVersion,
        objectiveValue: result.objectiveValue,
        bestBound: result.bestBound,
        relativeGap: result.relativeGap,
        wallTimeMs: result.solverTimeMs,
        outputSummary: { blockCount: 0, unscheduledTasks: result.unscheduledTasks.length },
        completedAt,
      },
    }),
    client.replanningRun.update({
      where: { id: tracking.replan.id },
      data: { activeSourcePlanId: null, status: "PARTIAL", completedAt },
    }),
    client.planningRun.update({
      where: { id: tracking.planningRun.id },
      data: { status: "PARTIAL", completedAt },
    }),
  ]);
};

const markFailed = async (tracking, failure, client) => {
  if (!tracking) return;
  const completedAt = new Date();
  const code = failure.code || "REPLANNING_FAILED";
  const message = failure.expose === true ? failure.message : "Replanning failed";
  await client.$transaction([
    client.optimizationAttempt.update({
      where: { id: tracking.attempt.id },
      data: { status: "FAILED", solverStatus: failure.solverStatus ?? "ERROR", errorCode: code, errorMessage: message, completedAt },
    }),
    client.replanningRun.update({
      where: { id: tracking.replan.id },
      data: { activeSourcePlanId: null, status: "FAILED", errorCode: code, errorMessage: message, completedAt },
    }),
    client.planningRun.update({
      where: { id: tracking.planningRun.id },
      data: { status: "FAILED", errorCode: code, errorMessage: message, completedAt },
    }),
  ]).catch(() => undefined);
};

export const toReplanningRunResponse = (run) => ({
  replanId: run.replanId,
  sourcePlan: run.sourcePlan && {
    planId: run.sourcePlan.planId,
    status: run.sourcePlan.status,
    kind: run.sourcePlan.kind,
    supersededAt: run.sourcePlan.supersededAt,
  },
  planningRunId: run.planningRun?.runId ?? null,
  resultPlan: run.resultPlan && {
    planId: run.resultPlan.planId,
    status: run.resultPlan.status,
    kind: run.resultPlan.kind,
    solverStatus: run.resultPlan.solverStatus,
  },
  triggerType: run.triggerType,
  mode: run.mode,
  effectiveAt: run.effectiveAt,
  reason: run.reason,
  trigger: run.triggerSnapshot,
  impact: run.impactSnapshot,
  status: run.status,
  error: run.errorCode ? { code: run.errorCode, message: run.errorMessage } : null,
  startedAt: run.startedAt,
  completedAt: run.completedAt,
  createdAt: run.createdAt,
});

export const createReplanningRun = async (
  user,
  input,
  {
    client = prisma,
    impactAnalyzer = analyzeReplanImpact,
    inputBuilder = buildReplanOptimizerInput,
    optimizer = getOptimizerClient(),
    validator = validateOptimizerResponse,
    persister = persistReplan,
  } = {},
) => {
  const source = await loadPlanForLock(user, input.sourcePlanId, { client });
  assertCurrentSource(source);
  const impact = await impactAnalyzer(user, source, input, { client });
  const tracking = await createTracking(user, source, input, impact, client);
  try {
    const built = await inputBuilder({
      user,
      planningRun: tracking.planningRun,
      sourcePlan: source,
      impact,
      input,
    }, { client });
    await client.optimizationAttempt.update({
      where: { id: tracking.attempt.id },
      data: { inputSnapshot: built.snapshot },
    });
    const response = await optimizer.optimize(built.payload);
    const result = validator(response, built.context);
    if (result.solverStatus === "MODEL_INVALID") {
      const failure = domainError(502, "OPTIMIZER_BAD_RESPONSE", "Optimizer reported an invalid model");
      failure.solverStatus = result.solverStatus;
      throw failure;
    }
    if (!SUCCESS.has(result.solverStatus)) {
      await finishWithoutPlan(tracking, result, client);
      return getReplanningRun(user, tracking.replan.replanId, { client });
    }
    await persister({
      replan: tracking.replan,
      planningRun: tracking.planningRun,
      sourcePlan: source,
      impact,
      attemptId: tracking.attempt.id,
      result,
      context: built.context,
      user,
    }, { client });
    return getReplanningRun(user, tracking.replan.replanId, { client });
  } catch (error) {
    await markFailed(tracking, error, client);
    throw error;
  }
};

const replanInclude = {
  sourcePlan: { include: planLockInclude },
  resultPlan: { include: planLockInclude },
  planningRun: true,
};

export const getReplanningRun = async (user, replanId, { client = prisma } = {}) => {
  const run = await client.replanningRun.findUnique({
    where: { replanId },
    include: replanInclude,
  });
  if (!run) throw domainError(404, "REPLANNING_RUN_NOT_FOUND", "Replanning run not found");
  assertPlanScope(user, run.sourcePlan);
  if (run.resultPlan) assertPlanScope(user, run.resultPlan);
  return run;
};

export const getReplanningImpact = async (user, replanId, options = {}) => {
  const run = await getReplanningRun(user, replanId, options);
  return {
    replanId: run.replanId,
    triggerType: run.triggerType,
    trigger: run.triggerSnapshot,
    effectiveAt: run.effectiveAt,
    ...run.impactSnapshot,
  };
};
