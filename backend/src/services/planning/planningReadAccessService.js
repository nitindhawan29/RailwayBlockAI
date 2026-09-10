import prisma from "../../config/prisma.js";
import {
  canAccessResource,
  canAccessSection,
  getAccessScope,
} from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";

export const sectionStationsInclude = {
  fromStation: true,
  toStation: true,
};

const integrityError = (message) => {
  const error = createHttpError(500, message);
  error.code = "PLAN_STORAGE_INTEGRITY_ERROR";
  error.expose = true;
  return error;
};

export const getPlanningRunAccessWhere = (user) => {
  const scope = getAccessScope(user);
  if (scope.unrestricted) return {};
  const insideDivision = {
    AND: [
      { fromStation: { is: { division: scope.division } } },
      { toStation: { is: { division: scope.division } } },
    ],
  };
  return {
    AND: [
      { createdByUserId: user.id },
      {
        plans: {
          every: {
            AND: [
              {
                blocks: {
                  every: {
                    AND: [
                      { section: { is: insideDivision } },
                      {
                        resources: {
                          every: {
                            resource: {
                              is: {
                                baseStation: {
                                  is: { division: scope.division },
                                },
                              },
                            },
                          },
                        },
                      },
                    ],
                  },
                },
              },
              {
                unscheduled: {
                  every: {
                    maintenanceTask: {
                      section: { is: insideDivision },
                    },
                  },
                },
              },
            ],
          },
        },
      },
    ],
  };
};

export const assertPlanningRunAccess = (user, run) => {
  getAccessScope(user);
  if (user.role !== "ADMIN" && run.createdByUserId !== user.id) {
    throw createHttpError(403, "Planning run is outside your access scope");
  }
};

export const assertPlanIntegrity = (plan) => {
  const scheduled = new Set();
  for (const block of plan.blocks || []) {
    for (const item of block.tasks || []) {
      if (scheduled.has(item.maintenanceTaskId)) {
        throw integrityError("A maintenance task is scheduled more than once in this plan");
      }
      scheduled.add(item.maintenanceTaskId);
    }
  }
  for (const item of plan.unscheduled || []) {
    if (scheduled.has(item.maintenanceTaskId)) {
      throw integrityError("A maintenance task is both scheduled and unscheduled in this plan");
    }
  }
};

export const assertPlanGeographicScope = (user, plan) => {
  assertPlanningRunAccess(user, plan.planningRun);
  for (const block of plan.blocks || []) {
    if (!canAccessSection(user, block.section)) {
      throw createHttpError(403, "Plan is outside your access scope");
    }
    assertBlockResourceScope(user, block.resources);
  }
  for (const item of plan.unscheduled || []) {
    if (!canAccessSection(user, item.maintenanceTask?.section)) {
      throw createHttpError(403, "Plan is outside your access scope");
    }
  }
};

export const assertPlanScope = (user, plan) => {
  assertPlanGeographicScope(user, plan);
  assertPlanIntegrity(plan);
};

export const loadPlanAccessContext = async (
  user,
  planId,
  { client = prisma } = {},
) => {
  const plan = await client.plan.findUnique({
    where: { planId },
    include: {
      planningRun: true,
      blocks: {
        select: {
          section: { include: sectionStationsInclude },
          tasks: { select: { maintenanceTaskId: true } },
          resources: {
            select: {
              resource: { include: { baseStation: true } },
            },
          },
        },
      },
      unscheduled: {
        select: {
          maintenanceTaskId: true,
          maintenanceTask: {
            select: {
              section: { include: sectionStationsInclude },
            },
          },
        },
      },
    },
  });
  if (!plan) throw createHttpError(404, "Plan not found");
  assertPlanScope(user, plan);
  return plan;
};

export const assertRequestedSectionAccess = async (
  user,
  sectionId,
  { client = prisma } = {},
) => {
  if (sectionId === undefined) return null;
  const section = await client.section.findUnique({
    where: { id: sectionId },
    include: sectionStationsInclude,
  });
  if (!section) throw createHttpError(404, "Section not found");
  if (!canAccessSection(user, section)) {
    throw createHttpError(403, "Section is outside your access scope");
  }
  return section;
};

export const assertBlockResourceScope = (user, resources) => {
  for (const item of resources || []) {
    if (!canAccessResource(user, item.resource)) {
      throw createHttpError(403, "Block is outside your access scope");
    }
  }
};
