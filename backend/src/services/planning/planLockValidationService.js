import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { assertPlanGeographicScope } from "./planningReadAccessService.js";

export const planLockInclude = {
  planningRun: true,
  sourcePlan: { include: { planningRun: true } },
  resultReplanningRun: true,
  blocks: {
    include: {
      section: { include: { fromStation: true, toStation: true } },
      tasks: {
        include: {
          execution: true,
          maintenanceTask: {
            include: {
              section: { include: { fromStation: true, toStation: true } },
            },
          },
        },
      },
      resources: {
        include: {
          resource: {
            include: {
              baseStation: true,
              availability: { orderBy: [{ availableFrom: "asc" }, { id: "asc" }] },
            },
          },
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

const overlaps = (leftStart, leftEnd, rightStart, rightEnd) =>
  leftStart < rightEnd && leftEnd > rightStart;

const isCovered = (availability, start, end) => {
  let coveredUntil = start;
  for (const interval of availability) {
    if (interval.availableTo <= coveredUntil) continue;
    if (interval.availableFrom > coveredUntil) return false;
    if (interval.availableTo > coveredUntil) coveredUntil = interval.availableTo;
    if (coveredUntil >= end) return true;
  }
  return coveredUntil >= end;
};

const addConflict = (conflicts, conflict) => {
  const key = JSON.stringify(conflict);
  if (!conflicts.some((item) => JSON.stringify(item) === key)) conflicts.push(conflict);
};

export const loadPlanForLock = async (user, planId, { client = prisma } = {}) => {
  const plan = await client.plan.findUnique({
    where: { planId },
    include: planLockInclude,
  });
  if (!plan) throw createHttpError(404, "Plan not found");
  assertPlanGeographicScope(user, plan);
  return plan;
};

const validateInternalData = (plan, checks, conflicts) => {
  const scheduled = new Set();
  const unscheduled = new Set(plan.unscheduled.map((item) => item.maintenanceTaskId));
  let valid = true;
  for (const block of plan.blocks) {
    if (
      block.startTime >= block.endTime ||
      block.startTime < plan.planningRun.horizonStart ||
      block.endTime > plan.planningRun.horizonEnd
    ) {
      checks.blocksWithinHorizon = false;
      addConflict(conflicts, { code: "BLOCK_OUTSIDE_HORIZON", blockId: block.blockId });
      valid = false;
    }
    if (!block.tasks.length) {
      addConflict(conflicts, { code: "PLAN_DATA_INVALID", blockId: block.blockId, reason: "BLOCK_HAS_NO_TASKS" });
      valid = false;
    }
    for (const item of block.tasks) {
      const task = item.maintenanceTask;
      if (scheduled.has(task.id) || unscheduled.has(task.id)) {
        addConflict(conflicts, { code: "PLAN_DATA_INVALID", taskId: task.taskId, reason: "DUPLICATE_TASK_ASSIGNMENT" });
        valid = false;
      }
      scheduled.add(task.id);
      if (task.sectionId !== block.sectionId) {
        checks.taskSectionsConsistent = false;
        addConflict(conflicts, { code: "TASK_SECTION_CONFLICT", taskId: task.taskId, blockId: block.blockId });
        valid = false;
      }
    }
  }
  for (let left = 0; left < plan.blocks.length; left += 1) {
    for (let right = left + 1; right < plan.blocks.length; right += 1) {
      const a = plan.blocks[left];
      const b = plan.blocks[right];
      if (!overlaps(a.startTime, a.endTime, b.startTime, b.endTime)) continue;
      if (a.sectionId === b.sectionId) {
        addConflict(conflicts, { code: "PLAN_DATA_INVALID", blockId: b.blockId, reason: "INTERNAL_SECTION_OVERLAP" });
        valid = false;
      }
      const resourceIds = new Set(a.resources.map((item) => item.resourceId));
      const duplicate = b.resources.find((item) => resourceIds.has(item.resourceId));
      if (duplicate) {
        addConflict(conflicts, { code: "PLAN_DATA_INVALID", resourceId: duplicate.resource.resourceId, reason: "INTERNAL_RESOURCE_OVERLAP" });
        valid = false;
      }
    }
  }
  checks.internalConsistency = valid;
  return [...scheduled];
};

const validateTasksAndResources = (plan, checks, conflicts) => {
  const permittedTaskStatuses = plan.kind === "REPLAN"
    ? new Set(["PLANNED", "VALIDATED", "IN_PROGRESS", "COMPLETED"])
    : new Set(["VALIDATED"]);
  const unavailable = plan.kind === "REPLAN" &&
    plan.resultReplanningRun?.triggerType === "RESOURCE_UNAVAILABLE"
    ? plan.resultReplanningRun.triggerSnapshot
    : null;
  for (const block of plan.blocks) {
    for (const item of block.tasks) {
      const task = item.maintenanceTask;
      if (task.status === "PLANNED" && plan.kind !== "REPLAN") {
        checks.tasksValid = false;
        addConflict(conflicts, { code: "TASK_ALREADY_PLANNED", taskId: task.taskId });
      } else if (!permittedTaskStatuses.has(task.status)) {
        checks.tasksValid = false;
        addConflict(conflicts, { code: "TASK_STATE_CONFLICT", taskId: task.taskId, status: task.status });
      }
    }
    for (const item of block.resources) {
      const resource = item.resource;
      if (!resource.isActive) {
        checks.resourcesActive = false;
        addConflict(conflicts, { code: "RESOURCE_INACTIVE", resourceId: resource.resourceId });
      }
      if (!isCovered(resource.availability, block.startTime, block.endTime)) {
        checks.resourcesAvailable = false;
        addConflict(conflicts, { code: "RESOURCE_AVAILABILITY_CONFLICT", resourceId: resource.resourceId, blockId: block.blockId });
      }
      if (
        unavailable?.resourceId === resource.resourceId &&
        overlaps(
          block.startTime,
          block.endTime,
          new Date(unavailable.unavailableFrom),
          new Date(unavailable.unavailableTo),
        )
      ) {
        checks.resourcesAvailable = false;
        addConflict(conflicts, { code: "RESOURCE_DISRUPTION_CONFLICT", resourceId: resource.resourceId, blockId: block.blockId });
      }
    }
  }
};

const validateLockedConflicts = async (plan, checks, conflicts, client) => {
  if (!plan.blocks.length) return;
  const starts = plan.blocks.map((block) => block.startTime.getTime());
  const ends = plan.blocks.map((block) => block.endTime.getTime());
  const window = { start: new Date(Math.min(...starts)), end: new Date(Math.max(...ends)) };
  const sectionIds = [...new Set(plan.blocks.map((block) => block.sectionId))];
  const resourceIds = [...new Set(plan.blocks.flatMap((block) => block.resources.map((item) => item.resourceId)))];
  const excludedPlanIds = [plan.id, ...(plan.kind === "REPLAN" && plan.sourcePlanId ? [plan.sourcePlanId] : [])];
  const lockedBlocks = await client.maintenanceBlock.findMany({
      where: {
        planId: { notIn: excludedPlanIds },
        plan: { is: { status: "LOCKED" } },
        sectionId: { in: sectionIds },
        startTime: { lt: window.end },
        endTime: { gt: window.start },
      },
      select: { blockId: true, sectionId: true, startTime: true, endTime: true },
    });
  const lockedResources = resourceIds.length
    ? await client.blockResource.findMany({
        where: {
          resourceId: { in: resourceIds },
          block: {
            is: {
              planId: { notIn: excludedPlanIds },
              plan: { is: { status: "LOCKED" } },
              startTime: { lt: window.end },
              endTime: { gt: window.start },
            },
          },
        },
        include: {
          resource: { select: { resourceId: true } },
          block: { select: { blockId: true, startTime: true, endTime: true } },
        },
      })
    : [];

  for (const block of plan.blocks) {
    for (const existing of lockedBlocks) {
      if (
        block.sectionId === existing.sectionId &&
        overlaps(block.startTime, block.endTime, existing.startTime, existing.endTime)
      ) {
        checks.sectionConflicts += 1;
        addConflict(conflicts, { code: "SECTION_LOCK_CONFLICT", sectionId: block.sectionId, blockId: block.blockId, conflictingBlockId: existing.blockId });
      }
    }
    for (const assignment of block.resources) {
      for (const existing of lockedResources) {
        if (
          assignment.resourceId === existing.resourceId &&
          overlaps(block.startTime, block.endTime, existing.block.startTime, existing.block.endTime)
        ) {
          checks.resourceConflicts += 1;
          addConflict(conflicts, { code: "RESOURCE_LOCK_CONFLICT", resourceId: assignment.resource.resourceId, blockId: block.blockId, conflictingBlockId: existing.block.blockId });
        }
      }
    }
  }
};

export const evaluatePlanLockReadiness = async (plan, { client = prisma } = {}) => {
  const checks = {
    planStatusValid: plan.status === "APPROVED",
    planningRunLockable: ["SUCCEEDED", "PARTIAL"].includes(plan.planningRun.status),
    operationalPlanAvailable: plan.planningRun.operationalPlanId === null,
    planHasBlocks: plan.blocks.length > 0,
    blocksWithinHorizon: true,
    tasksValid: true,
    taskSectionsConsistent: true,
    resourcesActive: true,
    resourcesAvailable: true,
    resourceConflicts: 0,
    sectionConflicts: 0,
    internalConsistency: true,
  };
  const conflicts = [];
  if (!checks.planStatusValid) {
    addConflict(conflicts, { code: plan.status === "LOCKED" ? "PLAN_ALREADY_LOCKED" : "INVALID_PLAN_TRANSITION", status: plan.status });
  }
  if (!checks.planningRunLockable) {
    addConflict(conflicts, { code: "PLAN_NOT_LOCKABLE", planningRunStatus: plan.planningRun.status });
  }
  if (plan.kind === "OPTIMIZED" && !["OPTIMAL", "FEASIBLE"].includes(plan.solverStatus)) {
    checks.planningRunLockable = false;
    addConflict(conflicts, { code: "PLAN_NOT_LOCKABLE", solverStatus: plan.solverStatus });
  }
  if (plan.kind === "REPLAN" && !["OPTIMAL", "FEASIBLE"].includes(plan.solverStatus)) {
    checks.planningRunLockable = false;
    addConflict(conflicts, { code: "PLAN_NOT_LOCKABLE", solverStatus: plan.solverStatus });
  }
  if (plan.kind === "REPLAN" && (
    !plan.sourcePlan ||
    plan.sourcePlan.status !== "LOCKED" ||
    plan.sourcePlan.planningRun.operationalPlanId !== plan.sourcePlan.id
  )) {
    checks.planningRunLockable = false;
    addConflict(conflicts, { code: "REPLAN_SOURCE_SUPERSEDED" });
  }
  if (!checks.operationalPlanAvailable) {
    addConflict(conflicts, { code: "OPERATIONAL_PLAN_ALREADY_EXISTS" });
  }
  const lockedSibling = await client.plan.findFirst({
    where: {
      planningRunId: plan.planningRunId,
      id: { not: plan.id },
      status: "LOCKED",
    },
    select: { planId: true },
  });
  if (lockedSibling) {
    checks.operationalPlanAvailable = false;
    addConflict(conflicts, {
      code: "OPERATIONAL_PLAN_ALREADY_EXISTS",
      planId: lockedSibling.planId,
    });
  }
  if (!checks.planHasBlocks) addConflict(conflicts, { code: "PLAN_EMPTY" });
  const scheduledTaskIds = validateInternalData(plan, checks, conflicts);
  validateTasksAndResources(plan, checks, conflicts);
  await validateLockedConflicts(plan, checks, conflicts, client);
  return {
    ready: conflicts.length === 0,
    checks,
    conflicts,
    scheduledTaskIds,
  };
};

export const getPlanLockReadiness = async (
  user,
  planId,
  { client = prisma } = {},
) => {
  const plan = await loadPlanForLock(user, planId, { client });
  const result = await evaluatePlanLockReadiness(plan, { client });
  return { ready: result.ready, checks: result.checks, conflicts: result.conflicts };
};
