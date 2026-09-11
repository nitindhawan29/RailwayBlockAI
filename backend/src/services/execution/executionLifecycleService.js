import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import {
  assertBlockControlScope,
  assertOperational,
  assertTaskExecutionScope,
  executionConflict,
  loadExecutionBlock,
} from "./executionAccessService.js";

const MAX_ATTEMPTS = 3;
const minutesBetween = (end, start) => Math.round((end.getTime() - start.getTime()) / 60_000);
const lockBlock = (transaction, id) => transaction.$executeRaw`SELECT pg_advisory_xact_lock(${2100}, ${id})`;

const retryable = (error) => error?.code === "P2034";
const transactionOptions = { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 };

const runWithRetry = async (operation) => {
  let lastError;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!retryable(error)) throw error;
      lastError = error;
    }
  }
  throw executionConflict("CONCURRENT_EXECUTION_CONFLICT", `Execution could not complete after ${MAX_ATTEMPTS} attempts: ${lastError?.code || "transaction conflict"}`);
};

const assertAllPlanned = (block) => {
  const invalid = block.tasks.find((item) => item.maintenanceTask.status !== "PLANNED");
  if (invalid) {
    throw executionConflict(
      "TASK_STATE_CONFLICT",
      `Maintenance task ${invalid.maintenanceTask.taskId} must be PLANNED before block execution starts`,
    );
  }
};

const planTimePredictions = async (block, client) => {
  const taskIds = block.tasks.map((item) => item.maintenanceTaskId);
  if (!taskIds.length) return new Map();
  const records = await client.maintenancePrediction.findMany({
    where: {
      maintenanceTaskId: { in: taskIds },
      generatedAt: { lte: block.plan.generatedAt },
      status: { in: ["SUCCEEDED", "PARTIAL"] },
    },
    orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
  });
  const result = new Map();
  for (const item of records) if (!result.has(item.maintenanceTaskId)) result.set(item.maintenanceTaskId, item);
  return result;
};

const feedbackData = async (block, execution, actual, client) => {
  const predictions = await planTimePredictions(block, client);
  const priorityByTask = {};
  const failureRiskByTask = {};
  for (const item of block.tasks) {
    const prediction = predictions.get(item.maintenanceTaskId);
    if (prediction?.priorityModelVersion) priorityByTask[item.maintenanceTask.taskId] = prediction.priorityModelVersion;
    if (prediction?.failureModelVersion) failureRiskByTask[item.maintenanceTask.taskId] = prediction.failureModelVersion;
  }
  const uniquePriority = [...new Set(Object.values(priorityByTask))];
  const uniqueFailure = [...new Set(Object.values(failureRiskByTask))];
  return {
    blockExecutionId: execution.id,
    requestedDurationMin: block.requestedDurationMin,
    predictedDurationMin: block.predictedDurationMin,
    reservedDurationMin: block.reservedDurationMin,
    actualDurationMin: actual.actualDurationMin,
    durationErrorMin: block.predictedDurationMin === null ? null : actual.actualDurationMin - block.predictedDurationMin,
    predictedOverrunProb: block.overrunProbability,
    actualOverrun: actual.wasOverrun,
    actualOverrunMinutes: actual.overrunMinutes,
    taskSnapshot: block.tasks.map((item) => ({
      taskId: item.maintenanceTask.taskId,
      department: item.maintenanceTask.department,
      workType: item.maintenanceTask.workType,
      requestedDurationMin: item.maintenanceTask.requestedDurationMin,
      status: item.execution?.status ?? null,
      actualStart: item.execution?.actualStart ?? null,
      actualEnd: item.execution?.actualEnd ?? null,
      actualDurationMin: item.execution?.actualDurationMin ?? null,
      outputAchievedPct: item.execution?.outputAchievedPct ?? null,
      issueCode: item.execution?.issueCode ?? null,
    })),
    resourceSnapshot: {
      plannedResourceIds: block.resources.map((item) => item.resource.resourceId),
      resourcesActuallyUsed: null,
      actualUsageConfirmed: false,
    },
    modelVersions: {
      duration: block.blockAnalysis?.durationModelVersion ?? null,
      overrun: block.blockAnalysis?.overrunModelVersion ?? null,
      priority: uniquePriority.length === 1 ? uniquePriority[0] : null,
      failureRisk: uniqueFailure.length === 1 ? uniqueFailure[0] : null,
      priorityByTask,
      failureRiskByTask,
      source: "STORED_AT_OR_BEFORE_PLAN_GENERATION",
      exactStage11PredictionIdsPersistedOnPlan: false,
    },
    contextSnapshot: {
      planId: block.plan.planId,
      planningRunId: block.plan.planningRun.runId,
      blockId: block.blockId,
      sectionId: block.section.externalId,
      planKind: block.plan.kind,
      plannerEngine: block.plan.plannerEngine,
      plannerVersion: block.plan.plannerVersion,
      solverVersion: block.plan.solverVersion,
      corridorAnalysisId: block.corridorAnalysisId,
      resourceMatchAnalysisId: block.resourceMatchAnalysisId,
      blockAnalysisId: block.blockAnalysisId,
    },
  };
};

export const startBlockExecution = async (user, blockId, input, { client = prisma } = {}) => {
  const initial = await loadExecutionBlock(blockId, { client });
  assertBlockControlScope(user, initial);
  return runWithRetry(() => client.$transaction(async (transaction) => {
    await lockBlock(transaction, initial.id);
    const block = await loadExecutionBlock(blockId, { client: transaction });
    assertBlockControlScope(user, block);
    assertOperational(block);
    if (block.execution?.status === "COMPLETED") {
      throw executionConflict("BLOCK_ALREADY_COMPLETED", "Block execution is already completed");
    }
    if (block.execution?.status === "IN_PROGRESS") {
      throw executionConflict("BLOCK_ALREADY_STARTED", "Block execution has already started");
    }
    assertAllPlanned(block);

    let execution;
    if (block.execution) {
      const changed = await transaction.blockExecution.updateMany({
        where: { id: block.execution.id, status: "NOT_STARTED", actualStart: null },
        data: { status: "IN_PROGRESS", actualStart: input.actualStart, startedByUserId: user.id, notes: input.notes },
      });
      if (changed.count !== 1) throw executionConflict("BLOCK_ALREADY_STARTED", "Block execution has already started");
      execution = { ...block.execution, actualStart: input.actualStart };
    } else {
      execution = await transaction.blockExecution.create({
        data: { blockId: block.id, status: "IN_PROGRESS", actualStart: input.actualStart, startedByUserId: user.id, notes: input.notes },
      });
    }

    await transaction.taskExecution.createMany({
      data: block.tasks.map((item) => ({
        blockExecutionId: execution.id,
        blockTaskId: item.id,
        status: "IN_PROGRESS",
        actualStart: input.actualStart,
        updatedByUserId: user.id,
      })),
      skipDuplicates: true,
    });
    const taskRows = await transaction.taskExecution.count({
      where: { blockExecutionId: execution.id, status: "IN_PROGRESS", actualStart: input.actualStart },
    });
    if (taskRows !== block.tasks.length) throw executionConflict("TASK_STATE_CONFLICT", "Task execution rows changed while starting the block");
    const transitioned = await transaction.maintenanceTask.updateMany({
      where: { id: { in: block.tasks.map((item) => item.maintenanceTaskId) }, status: "PLANNED" },
      data: { status: "IN_PROGRESS" },
    });
    if (transitioned.count !== block.tasks.length) throw executionConflict("TASK_STATE_CONFLICT", "Maintenance tasks changed while starting the block");
    await transaction.executionEvent.create({
      data: { blockExecutionId: execution.id, action: "BLOCK_STARTED", actorUserId: user.id, metadata: { actualStart: input.actualStart.toISOString(), notes: input.notes } },
    });
    return loadExecutionBlock(blockId, { client: transaction });
  }, transactionOptions));
};

export const completeTaskExecution = async (user, blockId, taskId, input, { client = prisma } = {}) => {
  const initial = await loadExecutionBlock(blockId, { client });
  const initialTask = initial.tasks.find((item) => item.maintenanceTask.taskId === taskId);
  if (!initialTask) throw executionConflict("TASK_NOT_IN_BLOCK", "Maintenance task does not belong to the requested block");
  assertTaskExecutionScope(user, initial, initialTask);
  return runWithRetry(() => client.$transaction(async (transaction) => {
    await lockBlock(transaction, initial.id);
    const block = await loadExecutionBlock(blockId, { client: transaction });
    assertOperational(block);
    const blockTask = block.tasks.find((item) => item.maintenanceTask.taskId === taskId);
    if (!blockTask) throw executionConflict("TASK_NOT_IN_BLOCK", "Maintenance task does not belong to the requested block");
    assertTaskExecutionScope(user, block, blockTask);
    if (!block.execution || block.execution.status === "NOT_STARTED") {
      throw executionConflict("BLOCK_NOT_STARTED", "Block execution has not started");
    }
    if (block.execution.status === "COMPLETED") throw executionConflict("BLOCK_ALREADY_COMPLETED", "Block execution is already completed");
    if (!blockTask.execution) throw executionConflict("TASK_STATE_CONFLICT", "Task execution record is missing");
    if (blockTask.execution.status === "COMPLETED") throw executionConflict("TASK_ALREADY_COMPLETED", "Task execution is already completed");
    if (input.actualEnd < blockTask.execution.actualStart) throw createHttpError(400, "actualEnd must be on or after task actualStart");
    const actualDurationMin = minutesBetween(input.actualEnd, blockTask.execution.actualStart);
    const changed = await transaction.taskExecution.updateMany({
      where: { id: blockTask.execution.id, status: "IN_PROGRESS", actualEnd: null },
      data: {
        status: "COMPLETED",
        actualEnd: input.actualEnd,
        actualDurationMin,
        outputAchievedPct: input.outputAchievedPct,
        issueCode: input.issueCode,
        notes: input.notes,
        updatedByUserId: user.id,
      },
    });
    if (changed.count !== 1) throw executionConflict("TASK_ALREADY_COMPLETED", "Task execution is already completed");
    const transitioned = await transaction.maintenanceTask.updateMany({
      where: { id: blockTask.maintenanceTaskId, status: "IN_PROGRESS" },
      data: { status: "COMPLETED" },
    });
    if (transitioned.count !== 1) throw executionConflict("TASK_STATE_CONFLICT", "Maintenance task changed while completing execution");
    await transaction.executionEvent.create({
      data: {
        blockExecutionId: block.execution.id,
        action: "TASK_COMPLETED",
        actorUserId: user.id,
        metadata: {
          taskId,
          department: blockTask.maintenanceTask.department,
          actualEnd: input.actualEnd.toISOString(),
          actualDurationMin,
          outputAchievedPct: input.outputAchievedPct,
          issueCode: input.issueCode,
          notes: input.notes,
        },
      },
    });
    return loadExecutionBlock(blockId, { client: transaction });
  }, transactionOptions));
};

export const completeBlockExecution = async (user, blockId, input, { client = prisma } = {}) => {
  const initial = await loadExecutionBlock(blockId, { client });
  assertBlockControlScope(user, initial);
  return runWithRetry(() => client.$transaction(async (transaction) => {
    await lockBlock(transaction, initial.id);
    const block = await loadExecutionBlock(blockId, { client: transaction });
    assertBlockControlScope(user, block);
    assertOperational(block);
    if (block.execution?.status === "COMPLETED") throw executionConflict("BLOCK_ALREADY_COMPLETED", "Block execution is already completed");
    if (!block.execution || block.execution.status === "NOT_STARTED") throw executionConflict("BLOCK_NOT_STARTED", "Block execution has not started");
    if (block.tasks.some((item) => item.execution?.status !== "COMPLETED")) {
      throw executionConflict("BLOCK_TASKS_INCOMPLETE", "All block tasks must be completed before completing the block");
    }
    if (input.actualEnd <= block.execution.actualStart) throw createHttpError(400, "actualEnd must be after actualStart");
    if (block.tasks.some((item) => item.execution.actualEnd > input.actualEnd)) {
      throw createHttpError(400, "actualEnd must be on or after every task actualEnd");
    }
    const actual = {
      actualDurationMin: minutesBetween(input.actualEnd, block.execution.actualStart),
      startVarianceMin: minutesBetween(block.execution.actualStart, block.startTime),
      endVarianceMin: minutesBetween(input.actualEnd, block.endTime),
    };
    actual.durationVarianceMin = actual.actualDurationMin - block.reservedDurationMin;
    actual.overrunMinutes = Math.max(0, actual.endVarianceMin);
    actual.wasOverrun = actual.overrunMinutes > 0;
    const changed = await transaction.blockExecution.updateMany({
      where: { id: block.execution.id, status: "IN_PROGRESS", actualEnd: null },
      data: {
        status: "COMPLETED",
        actualEnd: input.actualEnd,
        ...actual,
        completedByUserId: user.id,
        ...(input.notes !== null && { notes: input.notes }),
      },
    });
    if (changed.count !== 1) throw executionConflict("BLOCK_ALREADY_COMPLETED", "Block execution is already completed");
    const immutableFeedback = await feedbackData(block, block.execution, actual, transaction);
    if (block.execution.feedback) throw executionConflict("EXECUTION_FEEDBACK_EXISTS", "Execution feedback already exists");
    await transaction.executionFeedback.create({ data: immutableFeedback });
    await transaction.executionEvent.createMany({ data: [
      { blockExecutionId: block.execution.id, action: "BLOCK_COMPLETED", actorUserId: user.id, metadata: { actualEnd: input.actualEnd.toISOString(), ...actual, notes: input.notes } },
      { blockExecutionId: block.execution.id, action: "EXECUTION_FEEDBACK_GENERATED", actorUserId: user.id, metadata: { feedbackVersion: "execution-feedback-v1" } },
    ] });
    return loadExecutionBlock(blockId, { client: transaction });
  }, transactionOptions));
};
