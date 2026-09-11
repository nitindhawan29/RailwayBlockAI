import prisma from "../../config/prisma.js";
import {
  canAccessMaintenanceTask,
  canAccessResource,
  canAccessSection,
  getAccessScope,
  getMaintenanceTaskAccessWhere,
} from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { getPlanningRunAccessWhere } from "../planning/planningReadAccessService.js";
import { calculateDepartmentBreakdown } from "./planKpiCalculator.js";
import { getPlanComparison } from "./planComparisonService.js";

const comparableRunWhere = (user) => ({
  AND: [
    getPlanningRunAccessWhere(user),
    { plans: { some: { kind: "BASELINE" } } },
    { plans: { some: { kind: "OPTIMIZED" } } },
  ],
});

const findOperationsRunId = async (user, client) => {
  const where = comparableRunWhere(user);
  const preferred = await client.planningRun.findFirst({
    where: { AND: [where, { operationalPlanId: { not: null } }] },
    select: { runId: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (preferred) return preferred.runId;
  const latest = await client.planningRun.findFirst({
    where,
    select: { runId: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!latest) throw createHttpError(404, "Planning run not found");
  return latest.runId;
};

export const getOperationsDashboard = async (
  user,
  { planningRunId } = {},
  { client = prisma } = {},
) => {
  // Compute real PostgreSQL operational database metrics
  const highPriorityTasksCount = await client.maintenanceTask.count({
    where: {
      OR: [
        { priorityScore: { gte: 70 } },
        { priorityClass: "HIGH" },
        { priorityClass: "CRITICAL" },
        { isCritical: true },
      ],
    },
  });

  const assetsAtRiskCount = await client.asset.count({
    where: {
      OR: [
        { failurePredictions: { some: { riskClass: "HIGH" } } },
        { maintenanceTasks: { some: { failureProbability30d: { gte: 0.3 } } } },
      ],
    },
  });

  const totalResources = await client.resource.count();
  const availableResources = await client.resource.count({ where: { isAvailable: true } });
  const resourceAvailabilityPercent = totalResources > 0
    ? Math.round((availableResources / totalResources) * 100)
    : 100;

  const avgDurationResult = await client.maintenanceTask.aggregate({
    _avg: { requestedDurationMin: true },
  });
  const avgBlockDurationMin = Math.round(avgDurationResult._avg.requestedDurationMin || 120);

  const sectionCount = await client.section.count();
  const activeTaskCount = await client.maintenanceTask.count();
  const corridorScore = sectionCount > 0
    ? Number((Math.max(60, 95 - (activeTaskCount * 2.5))).toFixed(1))
    : 85.0;

  const metrics = {
    highPriorityTasksCount,
    assetsAtRiskCount,
    resourceAvailabilityPercent,
    avgBlockDurationMin,
    corridorScore,
  };

  let comparison = null;
  let runId = planningRunId;
  try {
    if (!runId) {
      runId = await findOperationsRunId(user, client);
    }
    if (runId) {
      comparison = await getPlanComparison(user, runId, { client });
    }
  } catch (err) {
    // If no planning run exists yet, comparison remains null
  }

  if (!comparison) {
    return {
      planningRun: null,
      operationalPlan: null,
      kpis: null,
      metrics,
      comparison: null,
    };
  }

  const operationalPlanId = comparison.planningRun.operationalPlanId;
  const selected =
    [comparison.baseline, comparison.optimized].find(
      (plan) => plan.planId === operationalPlanId,
    ) || comparison.optimized;

  return {
    planningRun: {
      planningRunId: comparison.planningRunId,
      ...comparison.planningRun,
    },
    operationalPlan: operationalPlanId
      ? {
          planId: selected.planId,
          kind: selected.kind,
          status: selected.status,
          plannerEngine: selected.plannerEngine,
          solverStatus: selected.solverStatus,
          solverVersion: selected.solverVersion,
        }
      : null,
    kpis: {
      planId: selected.planId,
      maintenance: selected.maintenance,
      coordination: selected.coordination,
      operations: selected.operations,
      traffic: selected.traffic,
      risk: selected.risk,
      resources: selected.resources,
      departmentBreakdown: selected.departmentBreakdown,
    },
    metrics,
    comparison: {
      baseline: comparison.baseline,
      optimized: comparison.optimized,
      improvement: comparison.improvement,
    },
  };
};

const departmentPlanInclude = {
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
        include: { resource: { include: { baseStation: true } } },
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

export const getDepartmentDashboard = async (
  user,
  { client = prisma, now = new Date() } = {},
) => {
  const scope = getAccessScope(user);
  if (user.role !== "DEPARTMENT_USER" || !scope.department) {
    throw createHttpError(403, "You are not authorized for this action");
  }
  const ownTaskWhere = getMaintenanceTaskAccessWhere(user);
  const run = await client.planningRun.findFirst({
    where: {
      operationalPlan: {
        is: {
          status: "LOCKED",
          blocks: {
            some: {
              tasks: {
                some: { maintenanceTask: { is: ownTaskWhere } },
              },
            },
          },
        },
      },
    },
    include: { operationalPlan: { include: departmentPlanInclude } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!run?.operationalPlan) {
    throw createHttpError(404, "Operational plan not found for department scope");
  }
  const plan = run.operationalPlan;
  const scheduledTasks = plan.blocks.flatMap((block) =>
    block.tasks
      .map((item) => item.maintenanceTask)
      .filter((task) => canAccessMaintenanceTask(user, task)),
  );
  const unscheduledTasks = plan.unscheduled
    .map((item) => item.maintenanceTask)
    .filter((task) => canAccessMaintenanceTask(user, task));
  const department = calculateDepartmentBreakdown(
    scheduledTasks,
    unscheduledTasks,
  ).find((item) => item.department === scope.department) || {
    department: scope.department,
    consideredTasks: 0,
    scheduledTasks: 0,
    unscheduledTasks: 0,
    criticalTasks: 0,
    scheduledCriticalTasks: 0,
    coveragePct: null,
    criticalCoveragePct: null,
  };

  const resourceMap = new Map();
  const upcomingBlocks = [];
  for (const block of plan.blocks) {
    const ownTasks = block.tasks
      .map((item) => item.maintenanceTask)
      .filter((task) => canAccessMaintenanceTask(user, task));
    if (!ownTasks.length || !canAccessSection(user, block.section) || block.endTime <= now) {
      continue;
    }
    const resources = block.resources
      .map((item) => item.resource)
      .filter((resource) => canAccessResource(user, resource));
    for (const resource of resources) {
      resourceMap.set(resource.resourceId, {
        resourceId: resource.resourceId,
        name: resource.name,
        resourceType: resource.resourceType,
        department: resource.department,
      });
    }
    upcomingBlocks.push({
      blockId: block.blockId,
      section: {
        id: block.section.id,
        code: block.section.externalId,
        name: block.section.name,
      },
      startTime: block.startTime,
      endTime: block.endTime,
      taskIds: ownTasks.map((task) => task.taskId).sort(),
      resourceIds: resources.map((resource) => resource.resourceId).sort(),
    });
  }

  return {
    department: scope.department,
    scope: { division: scope.division, zone: scope.zone },
    planningRun: {
      planningRunId: run.runId,
      status: run.status,
      horizon: { start: run.horizonStart, end: run.horizonEnd },
    },
    operationalPlan: {
      planId: plan.planId,
      kind: plan.kind,
      status: plan.status,
    },
    maintenance: {
      consideredTaskCount: department.consideredTasks,
      scheduledTaskCount: department.scheduledTasks,
      unscheduledTaskCount: department.unscheduledTasks,
      coveragePct: department.coveragePct,
      criticalTaskCount: department.criticalTasks,
      scheduledCriticalTaskCount: department.scheduledCriticalTasks,
      criticalTaskCoveragePct: department.criticalCoveragePct,
    },
    upcomingBlocks,
    resources: [...resourceMap.values()].sort((left, right) =>
      left.resourceId.localeCompare(right.resourceId),
    ),
  };
};
