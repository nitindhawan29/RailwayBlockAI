import prisma from "../../config/prisma.js";
import { resolvePlanRange } from "../../utils/planningReadValidation.js";
import {
  assertRequestedSectionAccess,
  loadPlanAccessContext,
} from "./planningReadAccessService.js";

const toStation = (station) => ({
  code: station.code,
  name: station.name,
});

const toTimelineBlock = (block) => {
  const departments = [...new Set(
    block.tasks.map((item) => item.maintenanceTask.department),
  )].sort();
  return {
    blockId: block.blockId,
    section: {
      id: block.section.id,
      code: block.section.externalId,
      name: block.section.name,
      fromStation: toStation(block.section.fromStation),
      toStation: toStation(block.section.toStation),
    },
    startTime: block.startTime,
    endTime: block.endTime,
    reservedDurationMin: block.reservedDurationMin,
    blockTypes: Array.isArray(block.blockTypes) ? block.blockTypes : [],
    departments,
    taskCount: block.tasks.length,
    resourceCount: block._count.resources,
    overrunProbability: block.overrunProbability,
    overrunRiskClass: block.overrunRiskClass,
    trafficImpact: {
      passengerTrainsAffected: block.passengerTrainsAffected,
      freightTrainsAffected: block.freightTrainsAffected,
      affectedTrainMinutes: block.affectedTrainMinutes,
    },
  };
};

export const getPlanTimeline = async (
  user,
  planId,
  filters,
  { client = prisma } = {},
) => {
  const plan = await loadPlanAccessContext(user, planId, { client });
  await assertRequestedSectionAccess(user, filters.sectionId, { client });
  const range = resolvePlanRange(filters, plan.planningRun);
  const blocks = await client.maintenanceBlock.findMany({
    where: {
      planId: plan.id,
      startTime: { lt: range.to },
      endTime: { gt: range.from },
      ...(filters.sectionId !== undefined && { sectionId: filters.sectionId }),
      ...(filters.department && {
        tasks: {
          some: { maintenanceTask: { department: filters.department } },
        },
      }),
    },
    select: {
      id: true,
      blockId: true,
      startTime: true,
      endTime: true,
      reservedDurationMin: true,
      blockTypes: true,
      overrunProbability: true,
      overrunRiskClass: true,
      passengerTrainsAffected: true,
      freightTrainsAffected: true,
      affectedTrainMinutes: true,
      section: {
        include: { fromStation: true, toStation: true },
      },
      tasks: {
        select: { maintenanceTask: { select: { department: true } } },
      },
      _count: { select: { resources: true } },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
  });
  blocks.sort((left, right) =>
    left.startTime - right.startTime ||
    (left.section.externalId || "").localeCompare(right.section.externalId || "") ||
    left.blockId.localeCompare(right.blockId),
  );
  return {
    plan: { planId: plan.planId, kind: plan.kind, status: plan.status },
    range,
    blocks: blocks.map(toTimelineBlock),
  };
};
