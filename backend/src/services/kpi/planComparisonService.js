import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import {
  assertPlanningRunAccess,
  assertPlanScope,
} from "../planning/planningReadAccessService.js";
import { nullableDifference, roundNumber, safePercentage } from "./kpiMath.js";
import { getPlanTaskUniverseIds } from "./planKpiCalculator.js";
import {
  getOrCreatePlanKpisForLoadedPlan,
  kpiPlanInclude,
} from "./planKpiService.js";

const comparisonError = (status, code, message) => {
  const error = createHttpError(status, message);
  error.code = code;
  error.expose = true;
  return error;
};

const equalSets = (left, right) =>
  left.size === right.size && [...left].every((value) => right.has(value));

const planSummary = (kpis) => ({
  planId: kpis.planId,
  kind: kpis.kind,
  status: kpis.status,
  plannerEngine: kpis.plannerEngine,
  solverStatus: kpis.solverStatus,
  solverVersion: kpis.solverVersion,
  calculatorVersion: kpis.calculatorVersion,
  maintenance: kpis.maintenance,
  coordination: kpis.coordination,
  operations: kpis.operations,
  traffic: kpis.traffic,
  risk: kpis.risk,
  resources: kpis.resources,
  departmentBreakdown: kpis.departmentBreakdown,
  sectionBreakdown: kpis.sectionBreakdown,
  taskUniverseCount: kpis.maintenance.taskUniverseCount,
  scheduledTaskCount: kpis.maintenance.scheduledTaskCount,
  unscheduledTaskCount: kpis.maintenance.unscheduledTaskCount,
  maintenanceCoveragePct: kpis.maintenance.maintenanceCoveragePct,
  criticalTaskCoveragePct: kpis.maintenance.criticalTaskCoveragePct,
  blockCount: kpis.coordination.blockCount,
  coordinatedBlockCount: kpis.coordination.coordinatedBlockCount,
  crossDepartmentBlockCount: kpis.coordination.crossDepartmentBlockCount,
  totalClosureMinutes: kpis.operations.totalClosureMinutes,
  affectedTrainMinutes: kpis.traffic.affectedTrainMinutes,
  networkAvailabilityPct: kpis.operations.networkAvailabilityPct,
});

export const calculateComparisonImprovement = (baseline, optimized) => {
  const blocksReduced = baseline.blockCount - optimized.blockCount;
  const closureMinutesSaved = baseline.totalClosureMinutes - optimized.totalClosureMinutes;
  const affectedTrainMinutesSaved =
    baseline.affectedTrainMinutes - optimized.affectedTrainMinutes;
  return {
    blocksReduced,
    blockReductionPct: safePercentage(blocksReduced, baseline.blockCount),
    closureMinutesSaved: roundNumber(closureMinutesSaved, 2),
    closureReductionPct: safePercentage(
      closureMinutesSaved,
      baseline.totalClosureMinutes,
    ),
    scheduledTasksChange:
      optimized.scheduledTaskCount - baseline.scheduledTaskCount,
    maintenanceCoverageDeltaPctPoints: nullableDifference(
      optimized.maintenanceCoveragePct,
      baseline.maintenanceCoveragePct,
    ),
    unscheduledTasksReduced:
      baseline.unscheduledTaskCount - optimized.unscheduledTaskCount,
    affectedTrainMinutesSaved: roundNumber(affectedTrainMinutesSaved, 2),
    trainImpactReductionPct: safePercentage(
      affectedTrainMinutesSaved,
      baseline.affectedTrainMinutes,
    ),
    networkAvailabilityGainPctPoints: nullableDifference(
      optimized.networkAvailabilityPct,
      baseline.networkAvailabilityPct,
    ),
    coordinatedBlocksAdded:
      optimized.coordinatedBlockCount - baseline.coordinatedBlockCount,
    crossDepartmentBlocksAdded:
      optimized.crossDepartmentBlockCount - baseline.crossDepartmentBlockCount,
    criticalCoverageDeltaPctPoints: nullableDifference(
      optimized.criticalTaskCoveragePct,
      baseline.criticalTaskCoveragePct,
    ),
  };
};

export const getPlanComparison = async (user, runId, { client = prisma } = {}) => {
  const run = await client.planningRun.findUnique({
    where: { runId },
    include: {
      plans: {
        include: kpiPlanInclude,
        orderBy: [{ id: "asc" }],
      },
    },
  });
  if (!run) throw createHttpError(404, "Planning run not found");
  assertPlanningRunAccess(user, run);
  for (const plan of run.plans) assertPlanScope(user, plan);

  const baselinePlan = run.plans.find((plan) => plan.kind === "BASELINE");
  const optimizedPlan = run.plans.find((plan) => plan.kind === "OPTIMIZED");
  if (!baselinePlan) {
    throw comparisonError(404, "BASELINE_PLAN_NOT_FOUND", "Baseline plan not found");
  }
  if (!optimizedPlan) {
    throw comparisonError(404, "OPTIMIZED_PLAN_NOT_FOUND", "Optimized plan not found");
  }
  if (
    !equalSets(
      getPlanTaskUniverseIds(baselinePlan),
      getPlanTaskUniverseIds(optimizedPlan),
    )
  ) {
    throw comparisonError(
      409,
      "COMPARISON_TASK_UNIVERSE_MISMATCH",
      "Baseline and optimized Plans do not represent the same task universe",
    );
  }

  const [baselineKpis, optimizedKpis] = await Promise.all([
    getOrCreatePlanKpisForLoadedPlan(user, baselinePlan, {
      client,
      scopeChecked: true,
    }),
    getOrCreatePlanKpisForLoadedPlan(user, optimizedPlan, {
      client,
      scopeChecked: true,
    }),
  ]);
  const baseline = planSummary(baselineKpis);
  const optimized = planSummary(optimizedKpis);
  return {
    planningRunId: run.runId,
    planningRun: {
      planningType: run.planningType,
      strategy: run.strategy,
      status: run.status,
      horizon: { start: run.horizonStart, end: run.horizonEnd },
      operationalPlanId:
        run.plans.find((plan) => plan.id === run.operationalPlanId)?.planId ?? null,
    },
    baseline,
    optimized,
    improvement: calculateComparisonImprovement(baseline, optimized),
  };
};
