import prisma from "../config/prisma.js";
import { getAccessScope } from "../utils/accessScope.js";
import createHttpError from "../utils/httpError.js";
import { safeUserSelect } from "../utils/safeUser.js";
import { getOrchestratorClient } from "./orchestrator/orchestratorClient.js";
import {
  buildPlanningRequest,
  loadPlanningSnapshot,
} from "./orchestrator/planningRequestMapper.js";

const planningInclude = {
  requestedBy: { select: safeUserSelect },
  blocks: {
    orderBy: [{ startTime: "asc" }, { blockId: "asc" }],
    include: {
      section: { include: { fromStation: true, toStation: true } },
      tasks: {
        include: {
          maintenanceTask: {
            select: {
              taskId: true,
              workType: true,
              department: true,
              defectSeverity: true,
              requestedDurationMin: true,
            },
          },
        },
      },
      resourceAssignments: {
        include: {
          resource: {
            select: {
              resourceId: true,
              name: true,
              resourceType: true,
              department: true,
            },
          },
        },
      },
    },
  },
  unscheduledTasks: {
    include: {
      maintenanceTask: {
        select: {
          taskId: true,
          workType: true,
          department: true,
          defectSeverity: true,
        },
      },
    },
  },
};

const accessWhere = (user) => {
  const scope = getAccessScope(user);
  // Existing railway data authorization is division-based; zone is required
  // identity context but seed/source systems may use abbreviations vs names.
  return scope.unrestricted ? {} : { division: scope.division };
};

const detailDto = (run) => {
  const response = run.responseSnapshot || {};
  return {
    planningRunId: run.id,
    requestId: run.requestId,
    status: run.status,
    planId: run.planId,
    planningWindow: {
      start: run.planningStart,
      end: run.planningEnd,
    },
    division: run.division,
    zone: run.zone,
    requestedBy: run.requestedBy,
    generatedAt: run.generatedAt,
    failure: run.status === "FAILED" ? {
      code: run.failureCode,
      message: run.failureMessage,
    } : null,
    summary: response.summary ?? null,
    recommendedBlocks: run.blocks.map((block) => ({
      blockId: block.blockId,
      section: {
        id: block.section.id,
        externalId: block.section.externalId,
        name: block.section.name,
        fromStationCode: block.section.fromStation.code,
        toStationCode: block.section.toStation.code,
      },
      startTime: block.startTime,
      endTime: block.endTime,
      durationMin: block.durationMin,
      maintenanceTasks: block.tasks.map(({ maintenanceTask }) => maintenanceTask),
      resourceAssignments: block.resourceAssignments.map((assignment) => ({
        role: assignment.role,
        units: assignment.units,
        resource: assignment.resource,
      })),
      requirements: {
        trafficBlockRequired: block.trafficBlockRequired,
        disconnectionRequired: block.disconnectionRequired,
        powerBlockRequired: block.powerBlockRequired,
      },
      affectedTraffic: block.affectedTraffic,
    })),
    unscheduledTasks: run.unscheduledTasks.map((item) => ({
      maintenanceTask: item.maintenanceTask,
      reasonCode: item.reasonCode,
      message: item.message,
    })),
    kpis: response.kpis ?? null,
    warnings: response.warnings ?? [],
    optimizer: response.optimizer ?? null,
    components: response.components ?? [],
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
};

const persistResult = async (runId, snapshot, response) => {
  const taskIds = new Map(snapshot.tasks.map((task) => [task.taskId, task.id]));
  const resourceIds = new Map(snapshot.resources.map((resource) => [resource.resourceId, resource.id]));

  await prisma.$transaction(async (transaction) => {
    for (const block of response.recommendedBlocks) {
      await transaction.plannedBlock.create({
        data: {
          blockId: block.blockId,
          planningRunId: runId,
          sectionId: block.sectionId,
          startTime: new Date(block.startTime),
          endTime: new Date(block.endTime),
          durationMin: block.durationMin,
          trafficBlockRequired: block.requirements.trafficBlockRequired,
          disconnectionRequired: block.requirements.disconnectionRequired,
          powerBlockRequired: block.requirements.powerBlockRequired,
          affectedTraffic: block.affectedTraffic,
          tasks: {
            create: block.maintenanceTaskIds.map((taskId) => ({
              maintenanceTaskId: taskIds.get(taskId),
            })),
          },
          resourceAssignments: {
            create: block.resourceAssignments.map((assignment) => ({
              resourceId: resourceIds.get(assignment.resourceId),
              role: assignment.role,
              units: assignment.units,
            })),
          },
        },
      });
    }

    if (response.unscheduledTasks.length) {
      const taskIdsToCancel = response.unscheduledTasks.map((item) => taskIds.get(item.maintenanceTaskId));
      
      await transaction.maintenanceTask.updateMany({
        where: { id: { in: taskIdsToCancel } },
        data: {
          status: "CANCELLED",
          cancellationReason: "RESOURCE_UNAVAILABLE",
          cancelledAt: new Date()
        }
      });

      await transaction.planningUnscheduledTask.createMany({
        data: response.unscheduledTasks.map((item) => ({
          planningRunId: runId,
          maintenanceTaskId: taskIds.get(item.maintenanceTaskId),
          reasonCode: item.reasonCode,
          message: item.message,
        })),
      });
    }

    await transaction.planningRun.update({
      where: { id: runId },
      data: {
        status: response.status,
        planId: response.planId,
        generatedAt: new Date(response.generatedAt),
        responseSnapshot: response,
        failureCode: null,
        failureMessage: null,
      },
    });
  });
};

export const executePlanningRun = async ({ user, planningStart, planningEnd }) => {
  const snapshot = await loadPlanningSnapshot({ user, planningStart, planningEnd });
  const request = buildPlanningRequest(snapshot);
  const run = await prisma.planningRun.create({
    data: {
      requestId: request.requestId,
      planningStart,
      planningEnd,
      division: snapshot.context.division,
      zone: snapshot.context.zone,
      requestedByUserId: user.id,
      requestSnapshot: request,
    },
  });

  try {
    const response = await getOrchestratorClient().orchestrate(request);
    await persistResult(run.id, snapshot, response);
  } catch (error) {
    await prisma.planningRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        failureCode: error.code || "INTERNAL_ERROR",
        failureMessage: error.expose === true ? error.message : "Planning execution failed",
      },
    });
    throw error;
  }

  return getPlanningRun({ user, id: run.id });
};

export const listPlanningRuns = async ({ user, page, limit }) => {
  const where = accessWhere(user);
  const [items, total] = await prisma.$transaction([
    prisma.planningRun.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: { requestedBy: { select: safeUserSelect } },
    }),
    prisma.planningRun.count({ where }),
  ]);

  return {
    items: items.map((run) => ({
      planningRunId: run.id,
      requestId: run.requestId,
      status: run.status,
      planId: run.planId,
      planningWindow: { start: run.planningStart, end: run.planningEnd },
      division: run.division,
      zone: run.zone,
      requestedBy: run.requestedBy,
      generatedAt: run.generatedAt,
      failure: run.status === "FAILED" ? { code: run.failureCode, message: run.failureMessage } : null,
      createdAt: run.createdAt,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

export const getPlanningRun = async ({ user, id }) => {
  const run = await prisma.planningRun.findFirst({
    where: { id, ...accessWhere(user) },
    include: planningInclude,
  });
  if (!run) throw createHttpError(404, "Planning run not found");
  return detailDto(run);
};

export const getPlanningResult = async ({ user, id }) => {
  const run = await getPlanningRun({ user, id });
  if (run.status === "RUNNING") throw createHttpError(409, "Planning run is still in progress");
  if (run.status === "FAILED") throw createHttpError(409, "Planning run failed and has no result");
  return {
    planningRunId: run.planningRunId,
    status: run.status,
    planId: run.planId,
    planningWindow: run.planningWindow,
    summary: run.summary,
    recommendedBlocks: run.recommendedBlocks,
    unscheduledTasks: run.unscheduledTasks,
    kpis: run.kpis,
    warnings: run.warnings,
    optimizer: run.optimizer,
  };
};

export const executePlanningRunTasks = async ({ user, id, blockId }) => {
  const run = await getPlanningRun({ user, id });
  if (run.status !== "SUCCESS") throw createHttpError(409, "Only successful planning runs can be executed");
  
  let blocks = run.recommendedBlocks;
  if (blockId) {
    blocks = blocks.filter(b => b.blockId === blockId);
    if (blocks.length === 0) throw createHttpError(404, "Block not found in this planning run");
  }

  const taskIds = blocks.flatMap(block => block.maintenanceTasks.map(t => t.taskId));
  
  if (taskIds.length > 0) {
    await prisma.maintenanceTask.updateMany({
      where: {
        taskId: { in: taskIds }
      },
      data: {
        status: "EXECUTED"
      }
    });
  }

  return { success: true, executedCount: taskIds.length };
};
