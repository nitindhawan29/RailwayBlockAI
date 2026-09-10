import prisma from "../../config/prisma.js";
import { loadPlanAccessContext } from "./planningReadAccessService.js";

export const toPlanMetadataResponse = (plan, counts) => ({
  planId: plan.planId,
  kind: plan.kind,
  plannerEngine: plan.plannerEngine,
  plannerVersion: plan.plannerVersion,
  status: plan.status,
  solver: {
    status: plan.solverStatus,
    version: plan.solverVersion,
    objectiveValue: plan.objectiveValue,
    bestBound: plan.bestBound,
    relativeGap: plan.relativeGap,
    wallTimeMs: plan.solverWallTimeMs,
  },
  planningRun: {
    runId: plan.planningRun.runId,
    planningType: plan.planningRun.planningType,
    strategy: plan.planningRun.strategy,
  },
  horizon: {
    start: plan.planningRun.horizonStart,
    end: plan.planningRun.horizonEnd,
  },
  summary: {
    blockCount: counts.blockCount,
    scheduledTaskCount: counts.scheduledTaskCount,
    unscheduledTaskCount: counts.unscheduledTaskCount,
  },
  generatedAt: plan.generatedAt,
});

export const getPlanDetail = async (user, planId, { client = prisma } = {}) => {
  const context = await loadPlanAccessContext(user, planId, { client });
  const scheduledTaskCount = context.blocks.reduce(
    (count, block) => count + block.tasks.length,
    0,
  );
  return toPlanMetadataResponse(context, {
    blockCount: context.blocks.length,
    scheduledTaskCount,
    unscheduledTaskCount: context.unscheduled.length,
  });
};

export const getPlanUnscheduled = async (
  user,
  planId,
  { client = prisma } = {},
) => {
  await loadPlanAccessContext(user, planId, { client });
  const items = await client.planUnscheduledTask.findMany({
    where: { plan: { planId } },
    include: {
      maintenanceTask: {
        include: {
          asset: true,
          section: {
            include: { fromStation: true, toStation: true },
          },
        },
      },
    },
    orderBy: [
      { maintenanceTask: { dueDate: "asc" } },
      { maintenanceTaskId: "asc" },
    ],
  });
  return items.map((item) => ({
    taskId: item.maintenanceTask.taskId,
    department: item.maintenanceTask.department,
    workType: item.maintenanceTask.workType,
    defectSeverity: item.maintenanceTask.defectSeverity,
    dueDate: item.maintenanceTask.dueDate,
    asset: {
      assetId: item.maintenanceTask.asset.assetId,
      assetType: item.maintenanceTask.asset.assetType,
    },
    section: {
      id: item.maintenanceTask.section.id,
      code: item.maintenanceTask.section.externalId,
    },
    reasonCode: item.reasonCode,
    reasonMessage: item.reasonMessage,
  }));
};
