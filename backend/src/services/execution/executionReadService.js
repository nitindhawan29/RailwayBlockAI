import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { getAccessScope } from "../../utils/accessScope.js";
import { assertPlanScope, loadPlanAccessContext } from "../planning/planningReadAccessService.js";
import { assertBlockControlScope, loadExecutionBlock } from "./executionAccessService.js";

const taskView = (item) => ({
  taskId: item.maintenanceTask.taskId,
  department: item.maintenanceTask.department,
  workType: item.maintenanceTask.workType,
  maintenanceStatus: item.maintenanceTask.status,
  execution: {
    status: item.execution?.status ?? "NOT_STARTED",
    actualStart: item.execution?.actualStart ?? null,
    actualEnd: item.execution?.actualEnd ?? null,
    actualDurationMin: item.execution?.actualDurationMin ?? null,
    outputAchievedPct: item.execution?.outputAchievedPct ?? null,
    issueCode: item.execution?.issueCode ?? null,
    notes: item.execution?.notes ?? null,
  },
});

export const executionView = (block) => ({
  blockId: block.blockId,
  planId: block.plan.planId,
  status: block.execution?.status ?? "NOT_STARTED",
  planned: {
    start: block.startTime,
    end: block.endTime,
    requestedDurationMin: block.requestedDurationMin,
    predictedDurationMin: block.predictedDurationMin,
    reservedDurationMin: block.reservedDurationMin,
  },
  actual: {
    start: block.execution?.actualStart ?? null,
    end: block.execution?.actualEnd ?? null,
    durationMin: block.execution?.actualDurationMin ?? null,
  },
  variance: {
    startMin: block.execution?.startVarianceMin ?? null,
    endMin: block.execution?.endVarianceMin ?? null,
    durationMin: block.execution?.durationVarianceMin ?? null,
  },
  overrun: {
    occurred: block.execution?.wasOverrun ?? null,
    minutes: block.execution?.overrunMinutes ?? null,
    predictedProbability: block.overrunProbability,
  },
  notes: block.execution?.notes ?? null,
  tasks: block.tasks.map(taskView),
});

export const getBlockExecution = async (user, blockId, { client = prisma } = {}) => {
  const block = await loadExecutionBlock(blockId, { client });
  assertBlockControlScope(user, block);
  return executionView(block);
};

export const getBlockExecutionFeedback = async (user, blockId, { client = prisma } = {}) => {
  const block = await loadExecutionBlock(blockId, { client });
  assertBlockControlScope(user, block);
  if (!block.execution?.feedback) throw createHttpError(404, "Execution feedback not found");
  return {
    blockId: block.blockId,
    planId: block.plan.planId,
    ...block.execution.feedback,
  };
};

export const getBlockExecutionEvents = async (user, blockId, { client = prisma } = {}) => {
  const block = await loadExecutionBlock(blockId, { client });
  assertBlockControlScope(user, block);
  return {
    blockId: block.blockId,
    events: (block.execution?.events ?? []).map((event) => ({
      id: event.id,
      action: event.action,
      actor: event.actor,
      metadata: event.metadata,
      createdAt: event.createdAt,
    })),
  };
};

const average = (values) => values.length
  ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100
  : null;

export const getPlanExecutionSummary = async (user, planId, { client = prisma } = {}) => {
  await loadPlanAccessContext(user, planId, { client });
  const plan = await client.plan.findUnique({
    where: { planId },
    include: {
      planningRun: true,
      blocks: {
        include: {
          section: { include: { fromStation: true, toStation: true } },
          resources: { include: { resource: { include: { baseStation: true } } } },
          tasks: { include: { maintenanceTask: true, execution: true } },
          execution: true,
        },
      },
      unscheduled: { include: { maintenanceTask: { include: { section: { include: { fromStation: true, toStation: true } } } } } },
    },
  });
  assertPlanScope(user, plan);
  const blockStatuses = plan.blocks.map((block) => block.execution?.status ?? "NOT_STARTED");
  const taskExecutions = plan.blocks.flatMap((block) => block.tasks.map((item) => item.execution));
  const completed = plan.blocks.filter((block) => block.execution?.status === "COMPLETED");
  const executionStatus = plan.blocks.length > 0 && completed.length === plan.blocks.length
    ? "COMPLETED"
    : blockStatuses.some((status) => status !== "NOT_STARTED") ? "IN_PROGRESS" : "NOT_STARTED";
  return {
    planId: plan.planId,
    executionStatus,
    totalBlocks: plan.blocks.length,
    notStartedBlocks: blockStatuses.filter((status) => status === "NOT_STARTED").length,
    inProgressBlocks: blockStatuses.filter((status) => status === "IN_PROGRESS").length,
    completedBlocks: completed.length,
    totalTasks: taskExecutions.length,
    plannedTasks: taskExecutions.filter((item) => !item || item.status === "NOT_STARTED").length,
    inProgressTasks: taskExecutions.filter((item) => item?.status === "IN_PROGRESS").length,
    completedTasks: taskExecutions.filter((item) => item?.status === "COMPLETED").length,
    onTimeBlocks: completed.filter((block) => block.execution.wasOverrun === false).length,
    overrunBlocks: completed.filter((block) => block.execution.wasOverrun === true).length,
    averageStartVarianceMin: average(completed.map((block) => block.execution.startVarianceMin)),
    averageDurationVarianceMin: average(completed.map((block) => block.execution.durationVarianceMin)),
  };
};

const feedbackScopeWhere = (user) => {
  const scope = getAccessScope(user);
  if (scope.unrestricted) return {};
  return {
    blockExecution: {
      is: {
        block: {
          is: {
            plan: { is: { planningRun: { is: { createdByUserId: user.id } } } },
            section: {
              is: {
                AND: [
                  { fromStation: { is: { division: scope.division } } },
                  { toStation: { is: { division: scope.division } } },
                ],
              },
            },
          },
        },
      },
    },
  };
};

export const listExecutionFeedback = async (user, filters, { client = prisma } = {}) => {
  const conditions = [feedbackScopeWhere(user)];
  if (filters.planId) conditions.push({
    blockExecution: { is: { block: { is: { plan: { is: { planId: filters.planId } } } } } },
  });
  if (filters.sectionId) conditions.push({
    blockExecution: { is: { block: { is: { sectionId: filters.sectionId } } } },
  });
  if (filters.department) conditions.push({
    blockExecution: {
      is: {
        block: {
          is: {
            tasks: { some: { maintenanceTask: { is: { department: filters.department } } } },
          },
        },
      },
    },
  });
  if (filters.from || filters.to) conditions.push({
    generatedAt: {
      ...(filters.from && { gte: filters.from }),
      ...(filters.to && { lt: filters.to }),
    },
  });
  if (filters.overrun !== undefined) conditions.push({ actualOverrun: filters.overrun });
  const where = { AND: conditions };
  const [total, records] = await Promise.all([
    client.executionFeedback.count({ where }),
    client.executionFeedback.findMany({
      where,
      include: {
        blockExecution: {
          include: {
            block: {
              include: {
                plan: true,
                section: true,
                tasks: { include: { maintenanceTask: true } },
              },
            },
          },
        },
      },
      orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
    }),
  ]);
  return {
    feedback: records.map((item) => ({
      id: item.id,
      feedbackVersion: item.feedbackVersion,
      blockId: item.blockExecution.block.blockId,
      planId: item.blockExecution.block.plan.planId,
      section: { id: item.blockExecution.block.section.id, code: item.blockExecution.block.section.externalId },
      departments: [...new Set(item.blockExecution.block.tasks.map((task) => task.maintenanceTask.department))].sort(),
      requestedDurationMin: item.requestedDurationMin,
      predictedDurationMin: item.predictedDurationMin,
      reservedDurationMin: item.reservedDurationMin,
      actualDurationMin: item.actualDurationMin,
      durationErrorMin: item.durationErrorMin,
      predictedOverrunProb: item.predictedOverrunProb,
      actualOverrun: item.actualOverrun,
      actualOverrunMinutes: item.actualOverrunMinutes,
      modelVersions: item.modelVersions,
      generatedAt: item.generatedAt,
    })),
    pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  };
};
