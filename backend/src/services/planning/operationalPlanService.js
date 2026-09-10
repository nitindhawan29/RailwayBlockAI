import { getPlanningRun } from "./planningRunService.js";
import createHttpError from "../../utils/httpError.js";

export const getOperationalPlan = async (user, runId) => {
  const run = await getPlanningRun(user, runId);
  if (run.operationalPlanId === null) return null;
  const plan = run.plans.find((item) => item.id === run.operationalPlanId);
  if (!plan) {
    const error = createHttpError(500, "Operational plan does not belong to its PlanningRun");
    error.code = "PLAN_STORAGE_INTEGRITY_ERROR";
    error.expose = true;
    throw error;
  }
  return {
    planId: plan.planId,
    kind: plan.kind,
    status: plan.status,
    plannerEngine: plan.plannerEngine,
    plannerVersion: plan.plannerVersion,
    solverStatus: plan.solverStatus,
    solverVersion: plan.solverVersion,
    generatedAt: plan.generatedAt,
  };
};
