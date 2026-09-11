import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import {
  canAccessMaintenanceTask,
  canAccessResource,
  canAccessTrafficRecord,
} from "../../utils/accessScope.js";
import { intervalsOverlap } from "../planning/planningConflictService.js";

const error = (status, code, message) => {
  const value = createHttpError(status, message);
  value.code = code;
  value.expose = true;
  return value;
};

const sourceBlock = (sourcePlan, blockId) =>
  sourcePlan.blocks.find((block) => block.blockId === blockId);
const sourceResource = (sourcePlan, resourceId) =>
  sourcePlan.blocks.some((block) =>
    block.resources.some((item) => item.resource.resourceId === resourceId),
  );
const sourceSection = (sourcePlan, sectionCode) =>
  sourcePlan.blocks.some((block) => block.section.externalId === sectionCode) ||
  sourcePlan.unscheduled.some(
    (item) => item.maintenanceTask.section.externalId === sectionCode,
  );

const resolveTrigger = async (user, sourcePlan, input, client) => {
  const trigger = input.trigger;
  if (input.triggerType === "RESOURCE_UNAVAILABLE") {
    const resource = await client.resource.findUnique({
      where: { resourceId: trigger.resourceId },
      include: { baseStation: true },
    });
    if (!resource) throw error(404, "RESOURCE_NOT_FOUND", "Resource not found");
    if (!canAccessResource(user, resource)) throw createHttpError(403, "Resource is outside your access scope");
    if (!sourceResource(sourcePlan, resource.resourceId)) {
      throw error(400, "REPLAN_TRIGGER_NOT_RELEVANT", "Resource is not assigned in the source Plan");
    }
    if (
      trigger.unavailableTo <= sourcePlan.planningRun.horizonStart ||
      trigger.unavailableFrom >= sourcePlan.planningRun.horizonEnd
    ) {
      throw error(400, "REPLAN_TRIGGER_OUTSIDE_HORIZON", "Resource outage does not overlap the planning horizon");
    }
    return { resource };
  }
  if (input.triggerType === "TRAIN_DELAY") {
    const movement = await client.trainMovement.findUnique({
      where: { movementId: trigger.movementId },
      include: { section: { include: { fromStation: true, toStation: true } } },
    });
    if (!movement) throw error(404, "TRAIN_MOVEMENT_NOT_FOUND", "Train movement not found");
    if (!canAccessTrafficRecord(user, movement)) throw createHttpError(403, "Train movement is outside your access scope");
    if (!sourceSection(sourcePlan, movement.section.externalId)) {
      throw error(400, "REPLAN_TRIGGER_NOT_RELEVANT", "Train movement Section is not in the source Plan");
    }
    return { movement };
  }
  if (input.triggerType === "EMERGENCY_MAINTENANCE") {
    const task = await client.maintenanceTask.findUnique({
      where: { taskId: trigger.taskId },
      include: { section: { include: { fromStation: true, toStation: true } } },
    });
    if (!task) throw error(404, "MAINTENANCE_TASK_NOT_FOUND", "Maintenance task not found");
    if (!canAccessMaintenanceTask(user, task)) throw createHttpError(403, "Maintenance task is outside your access scope");
    if (task.status !== "VALIDATED") {
      throw error(409, "EMERGENCY_TASK_NOT_VALIDATED", "Emergency maintenance task must be VALIDATED");
    }
    return { task };
  }
  if (input.triggerType === "BLOCK_DISRUPTION") {
    const block = sourceBlock(sourcePlan, trigger.blockId);
    if (!block) throw error(404, "SOURCE_BLOCK_NOT_FOUND", "Block is not part of the source Plan");
    return { block };
  }
  const blocks = trigger.affectedBlockIds.map((id) => {
    const block = sourceBlock(sourcePlan, id);
    if (!block) throw error(404, "SOURCE_BLOCK_NOT_FOUND", `Block ${id} is not part of the source Plan`);
    return block;
  });
  for (const id of trigger.affectedSectionIds) {
    if (!sourceSection(sourcePlan, id)) throw error(404, "SOURCE_SECTION_NOT_FOUND", `Section ${id} is not part of the source Plan`);
  }
  for (const id of trigger.affectedResourceIds) {
    if (!sourceResource(sourcePlan, id)) throw error(404, "SOURCE_RESOURCE_NOT_FOUND", `Resource ${id} is not part of the source Plan`);
  }
  return { blocks };
};

const blockAffected = (block, input, resolved) => {
  const trigger = input.trigger;
  if (input.triggerType === "RESOURCE_UNAVAILABLE") {
    return block.resources.some((item) => item.resource.resourceId === trigger.resourceId) &&
      intervalsOverlap(block.startTime, block.endTime, trigger.unavailableFrom, trigger.unavailableTo);
  }
  if (input.triggerType === "TRAIN_DELAY") {
    return block.sectionId === resolved.movement.sectionId &&
      intervalsOverlap(block.startTime, block.endTime, trigger.delayedEntryTime, trigger.delayedExitTime);
  }
  if (input.triggerType === "EMERGENCY_MAINTENANCE") {
    return block.sectionId === resolved.task.sectionId &&
      intervalsOverlap(block.startTime, block.endTime, resolved.task.earliestStart, resolved.task.latestFinish);
  }
  if (input.triggerType === "BLOCK_DISRUPTION") return block.blockId === trigger.blockId;
  return trigger.affectedBlockIds.includes(block.blockId) ||
    trigger.affectedSectionIds.includes(block.section.externalId) ||
    block.resources.some((item) => trigger.affectedResourceIds.includes(item.resource.resourceId));
};

const snapshotTrigger = (input, resolved) => {
  if (input.triggerType === "RESOURCE_UNAVAILABLE") return {
    resourceId: resolved.resource.resourceId,
    unavailableFrom: input.trigger.unavailableFrom.toISOString(),
    unavailableTo: input.trigger.unavailableTo.toISOString(),
  };
  if (input.triggerType === "TRAIN_DELAY") return {
    movementId: resolved.movement.movementId,
    trainId: resolved.movement.trainId,
    sectionId: resolved.movement.section.externalId,
    originalEntryTime: resolved.movement.entryTime.toISOString(),
    originalExitTime: resolved.movement.exitTime.toISOString(),
    delayedEntryTime: input.trigger.delayedEntryTime.toISOString(),
    delayedExitTime: input.trigger.delayedExitTime.toISOString(),
  };
  return input.trigger;
};

export const analyzeReplanImpact = async (
  user,
  sourcePlan,
  input,
  { client = prisma } = {},
) => {
  if (input.effectiveAt < sourcePlan.planningRun.horizonStart ||
      input.effectiveAt >= sourcePlan.planningRun.horizonEnd) {
    throw error(400, "REPLAN_EFFECTIVE_TIME_INVALID", "effectiveAt must be inside the source planning horizon");
  }
  const resolved = await resolveTrigger(user, sourcePlan, input, client);
  const pastBlocks = sourcePlan.blocks.filter((block) => block.endTime <= input.effectiveAt);
  const executionFixedBlocks = sourcePlan.blocks.filter((block) =>
    ["IN_PROGRESS", "COMPLETED"].includes(block.execution?.status) ||
    block.tasks.some((item) => ["IN_PROGRESS", "COMPLETED"].includes(item.maintenanceTask.status)),
  );
  const executionFixedIds = new Set(executionFixedBlocks.map((block) => block.id));
  const futureBlocks = sourcePlan.blocks.filter((block) =>
    block.endTime > input.effectiveAt && !executionFixedIds.has(block.id),
  );
  const affectedBlocks = input.mode === "FULL_REMAINING_HORIZON"
    ? futureBlocks
    : futureBlocks.filter((block) => blockAffected(block, input, resolved));
  const affectedIds = new Set(affectedBlocks.map((block) => block.id));
  const frozenBlocks = sourcePlan.blocks.filter((block) => !affectedIds.has(block.id));
  const affectedTaskIds = new Set(
    affectedBlocks.flatMap((block) =>
      block.tasks.map((item) => item.maintenanceTask.taskId),
    ),
  );
  if (resolved.task) affectedTaskIds.add(resolved.task.taskId);
  const affectedSectionIds = new Set(affectedBlocks.map((block) => block.sectionId));
  if (resolved.task) affectedSectionIds.add(resolved.task.sectionId);
  const relevantUnscheduled = sourcePlan.unscheduled.filter((item) =>
    !["IN_PROGRESS", "COMPLETED"].includes(item.maintenanceTask.status) &&
    item.maintenanceTask.latestFinish > input.effectiveAt &&
    (input.mode === "FULL_REMAINING_HORIZON" || affectedSectionIds.has(item.maintenanceTask.sectionId)),
  );
  for (const item of relevantUnscheduled) affectedTaskIds.add(item.maintenanceTask.taskId);
  const affectedResourceIds = new Set(
    affectedBlocks.flatMap((block) =>
      block.resources.map((item) => item.resource.resourceId),
    ),
  );
  if (resolved.resource) affectedResourceIds.add(resolved.resource.resourceId);
  const impactSnapshot = {
    affectedBlockIds: affectedBlocks.map((block) => block.blockId),
    affectedTaskIds: [...affectedTaskIds].sort(),
    affectedResourceIds: [...affectedResourceIds].sort(),
    frozenBlockIds: frozenBlocks.map((block) => block.blockId),
    pastFixedBlockIds: pastBlocks.map((block) => block.blockId),
    executionFixedBlockIds: executionFixedBlocks.map((block) => block.blockId),
    summary: {
      sourceBlockCount: sourcePlan.blocks.length,
      futureBlockCount: futureBlocks.length,
      affectedBlockCount: affectedBlocks.length,
      affectedTaskCount: affectedTaskIds.size,
      affectedResourceCount: affectedResourceIds.size,
      frozenBlockCount: frozenBlocks.length,
      pastFixedBlockCount: pastBlocks.length,
      executionFixedBlockCount: executionFixedBlocks.length,
    },
  };
  return {
    triggerSnapshot: snapshotTrigger(input, resolved),
    impactSnapshot,
    affectedBlocks,
    frozenBlocks,
    pastBlocks,
    executionFixedBlocks,
    taskIds: [...affectedTaskIds].sort(),
    resolved,
  };
};
