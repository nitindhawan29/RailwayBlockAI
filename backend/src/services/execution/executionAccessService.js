import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import {
  canAccessMaintenanceTask,
  canAccessResource,
  canAccessSection,
  getAccessScope,
} from "../../utils/accessScope.js";
import { assertPlanningRunAccess } from "../planning/planningReadAccessService.js";

const conflict = (code, message) => {
  const value = createHttpError(409, message);
  value.code = code;
  value.expose = true;
  return value;
};

export const executionBlockInclude = {
  plan: { include: { planningRun: true, optimizationAttempt: true } },
  section: { include: { fromStation: true, toStation: true } },
  corridorAnalysis: true,
  resourceMatchAnalysis: true,
  blockAnalysis: true,
  tasks: {
    include: {
      maintenanceTask: {
        include: {
          section: { include: { fromStation: true, toStation: true } },
        },
      },
      execution: true,
    },
    orderBy: [{ maintenanceTaskId: "asc" }],
  },
  resources: {
    include: { resource: { include: { baseStation: true } } },
    orderBy: [{ resourceId: "asc" }],
  },
  execution: {
    include: {
      taskExecutions: { orderBy: [{ blockTaskId: "asc" }] },
      feedback: true,
      events: {
        include: { actor: { select: { id: true, name: true, role: true, department: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  },
};

export const assertOperational = (block) => {
  if (
    block.plan.status !== "LOCKED" ||
    block.plan.planningRun.operationalPlanId !== block.plan.id
  ) {
    throw conflict("PLAN_NOT_OPERATIONAL", "Block does not belong to the current LOCKED operational Plan");
  }
};

export const assertBlockControlScope = (user, block) => {
  getAccessScope(user);
  assertPlanningRunAccess(user, block.plan.planningRun);
  if (!canAccessSection(user, block.section)) {
    throw createHttpError(403, "Block is outside your access scope");
  }
  for (const item of block.resources) {
    if (!canAccessResource(user, item.resource)) {
      throw createHttpError(403, "Block is outside your access scope");
    }
  }
};

export const assertTaskExecutionScope = (user, block, blockTask) => {
  if (user.role === "DEPARTMENT_USER") {
    if (!canAccessMaintenanceTask(user, blockTask.maintenanceTask)) {
      throw createHttpError(403, "Maintenance task is outside your department or division scope");
    }
    return;
  }
  assertBlockControlScope(user, block);
};

export const loadExecutionBlock = async (blockId, { client = prisma } = {}) => {
  const block = await client.maintenanceBlock.findUnique({
    where: { blockId },
    include: executionBlockInclude,
  });
  if (!block) throw createHttpError(404, "Block not found");
  return block;
};

export const executionConflict = conflict;
