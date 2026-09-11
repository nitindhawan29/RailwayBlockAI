import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { assertPlanScope } from "../planning/planningReadAccessService.js";
import { calculatePlanKpis } from "./planKpiCalculator.js";

export const KPI_CALCULATOR_VERSION = "kpi-v1";

export const kpiPlanInclude = {
  planningRun: true,
  blocks: {
    include: {
      section: { include: { fromStation: true, toStation: true } },
      tasks: {
        include: {
          maintenanceTask: {
            include: {
              section: { include: { fromStation: true, toStation: true } },
            },
          },
        },
      },
      resources: {
        include: {
          resource: { include: { baseStation: true } },
        },
      },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
  },
  unscheduled: {
    include: {
      maintenanceTask: {
        include: {
          section: { include: { fromStation: true, toStation: true } },
        },
      },
    },
    orderBy: [{ maintenanceTaskId: "asc" }],
  },
};

const snapshotWhere = (planId) => ({
  planId_calculatorVersion: {
    planId,
    calculatorVersion: KPI_CALCULATOR_VERSION,
  },
});

export const toPlanKpiResponse = (plan, snapshot) => ({
  planId: plan.planId,
  kind: plan.kind,
  status: plan.status,
  plannerEngine: plan.plannerEngine,
  solverStatus: plan.solverStatus,
  solverVersion: plan.solverVersion,
  calculatorVersion: snapshot.calculatorVersion,
  computedAt: snapshot.computedAt,
  ...snapshot.metrics,
  departmentBreakdown: snapshot.departmentBreakdown || [],
  sectionBreakdown: snapshot.sectionBreakdown || [],
});

export const getOrCreatePlanKpisForLoadedPlan = async (
  user,
  plan,
  { client = prisma, scopeChecked = false } = {},
) => {
  if (!scopeChecked) assertPlanScope(user, plan);
  let snapshot = await client.planKpiSnapshot.findUnique({
    where: snapshotWhere(plan.id),
  });
  if (!snapshot) {
    const calculated = calculatePlanKpis(plan);
    try {
      snapshot = await client.planKpiSnapshot.create({
        data: {
          planId: plan.id,
          calculatorVersion: KPI_CALCULATOR_VERSION,
          metrics: calculated.metrics,
          departmentBreakdown: calculated.departmentBreakdown,
          sectionBreakdown: calculated.sectionBreakdown,
        },
      });
    } catch (error) {
      if (error?.code !== "P2002") throw error;
      snapshot = await client.planKpiSnapshot.findUnique({
        where: snapshotWhere(plan.id),
      });
      if (!snapshot) throw error;
    }
  }
  return toPlanKpiResponse(plan, snapshot);
};

export const getPlanKpis = async (user, planId, { client = prisma } = {}) => {
  const plan = await client.plan.findUnique({
    where: { planId },
    include: kpiPlanInclude,
  });
  if (!plan) {
    throw createHttpError(404, "Plan not found");
  }
  assertPlanScope(user, plan);
  return getOrCreatePlanKpisForLoadedPlan(user, plan, {
    client,
    scopeChecked: true,
  });
};
