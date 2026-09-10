import {
  createPlanningRun,
  getBaselinePlan,
  getPlanningRun,
  toBaselinePlanResponse,
  toPlanningRunResponse,
} from "../services/planning/planningRunService.js";
import {
  getOptimizedPlan,
  optimizePlanningRun,
} from "../services/optimizer/optimizedPlannerService.js";
import {
  parsePlanningRunBody,
  parsePlanningRunId,
} from "../utils/planningValidation.js";
import { listPlanningRuns } from "../services/planning/planningRunQueryService.js";
import { parsePlanningRunListQuery } from "../utils/planningReadValidation.js";
import { getOperationalPlan } from "../services/planning/operationalPlanService.js";

export const getRunOperationalPlan = async (req, res, next) => {
  try {
    const data = await getOperationalPlan(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Operational plan fetched successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const getRuns = async (req, res, next) => {
  try {
    const data = await listPlanningRuns(
      req.user,
      parsePlanningRunListQuery(req.query),
    );
    return res.status(200).json({
      success: true,
      message: "Planning runs fetched successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const createRun = async (req, res, next) => {
  try {
    const input = parsePlanningRunBody(req.body);
    const run = await createPlanningRun(req.user, input);
    return res.status(201).json({
      success: true,
      message: "Baseline planning run completed",
      data: toPlanningRunResponse(run),
    });
  } catch (error) {
    return next(error);
  }
};

export const getRun = async (req, res, next) => {
  try {
    const run = await getPlanningRun(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Planning run fetched successfully",
      data: toPlanningRunResponse(run),
    });
  } catch (error) {
    return next(error);
  }
};

export const getRunBaseline = async (req, res, next) => {
  try {
    const plan = await getBaselinePlan(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Baseline plan fetched successfully",
      data: toBaselinePlanResponse(plan),
    });
  } catch (error) {
    return next(error);
  }
};

export const optimizeRun = async (req, res, next) => {
  try {
    const outcome = await optimizePlanningRun(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    const plan = outcome.plan;
    return res.status(200).json({
      success: true,
      message: plan ? "Optimized plan created successfully" : "Optimization completed without a plan",
      data: {
        planningRunId: outcome.run.runId,
        solverStatus: outcome.result.solverStatus,
        optimizedPlan: plan && {
          planId: plan.planId,
          plannerEngine: plan.plannerEngine,
          plannerVersion: plan.plannerVersion,
          status: plan.status,
          blockCount: plan.blocks.length,
          scheduledTasks: plan.blocks.reduce((count, block) => count + block.tasks.length, 0),
          unscheduledTasks: plan.unscheduled.length,
        },
        solver: {
          wallTimeMs: outcome.result.solverTimeMs,
          objectiveValue: outcome.result.objectiveValue,
          bestBound: outcome.result.bestBound,
          relativeGap: outcome.result.relativeGap,
          version: outcome.result.solverVersion,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getRunOptimized = async (req, res, next) => {
  try {
    const plan = await getOptimizedPlan(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Optimized plan fetched successfully",
      data: toBaselinePlanResponse(plan),
    });
  } catch (error) {
    return next(error);
  }
};
