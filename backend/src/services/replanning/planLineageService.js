import prisma from "../../config/prisma.js";
import { toBaselinePlanResponse } from "../planning/planningRunService.js";
import {
  assertPlanScope,
  getPlanningRunAccessWhere,
  loadPlanAccessContext,
} from "../planning/planningReadAccessService.js";
import { planLockInclude } from "../planning/planLockValidationService.js";

const lineageSummary = (plan, replan) => ({
  planId: plan.planId,
  sourcePlanId: plan.sourcePlan?.planId ?? null,
  kind: plan.kind,
  status: plan.status,
  generatedAt: plan.generatedAt,
  supersededAt: plan.supersededAt,
  replanId: replan?.replanId ?? null,
  triggerType: replan?.triggerType ?? null,
  reason: replan?.reason ?? null,
});

export const getPlanReplanHistory = async (user, planId, { client = prisma } = {}) => {
  const requested = await loadPlanAccessContext(user, planId, { client });
  const all = await client.plan.findMany({
    where: {
      OR: [
        { id: requested.id },
        { sourcePlanId: { not: null } },
        { replacementPlans: { some: {} } },
      ],
    },
    include: {
      planningRun: true,
      sourcePlan: { select: { id: true, planId: true } },
      sourceReplanningRuns: {
        where: { resultPlanId: { not: null } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
      ...planLockInclude,
    },
    orderBy: [{ generatedAt: "asc" }, { id: "asc" }],
  });
  const visible = all.filter((plan) => {
    try {
      assertPlanScope(user, plan);
      return true;
    } catch (error) {
      if (error?.status === 403 || error?.statusCode === 403) return false;
      throw error;
    }
  });
  const byId = new Map(visible.map((plan) => [plan.id, plan]));
  let rootId = requested.id;
  while (byId.get(rootId)?.sourcePlanId) rootId = byId.get(rootId).sourcePlanId;
  const included = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const plan of visible) {
      if (plan.sourcePlanId && included.has(plan.sourcePlanId) && !included.has(plan.id)) {
        included.add(plan.id);
        changed = true;
      }
    }
  }
  const lineage = visible.filter((plan) => included.has(plan.id));
  return {
    requestedPlanId: requested.planId,
    currentOperationalPlanId: lineage.find((plan) => plan.status === "LOCKED")?.planId ?? null,
    lineage: lineage.map((plan) =>
      lineageSummary(
        plan,
        visible.flatMap((item) => item.sourceReplanningRuns).find((run) => run.resultPlanId === plan.id),
      )),
  };
};

export const getCurrentOperationalPlans = async (user, { client = prisma } = {}) => {
  const plans = await client.plan.findMany({
    where: {
      status: "LOCKED",
      supersededAt: null,
      planningRun: { is: getPlanningRunAccessWhere(user) },
    },
    include: planLockInclude,
    orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
  });
  for (const plan of plans) assertPlanScope(user, plan);
  return {
    count: plans.length,
    plans: plans.map(toBaselinePlanResponse),
  };
};
