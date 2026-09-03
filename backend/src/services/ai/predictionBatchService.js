import prisma from "../../config/prisma.js";
import { getAiConfig } from "../../config/ai.js";
import {
  canAccessMaintenanceTask,
  getMaintenanceTaskAccessWhere,
} from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { MAX_PREDICTION_BATCH_SIZE } from "../../utils/maintenancePredictionValidation.js";
import { predictionTaskInclude } from "./maintenanceFeatureBuilder.js";
import { predictMaintenanceTask } from "./maintenancePredictionService.js";

export const runWithConcurrency = async (items, concurrency, worker) => {
  const results = new Array(items.length);
  let nextIndex = 0;

  const runner = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      try {
        results[index] = { status: "fulfilled", value: await worker(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, items.length) },
      () => runner(),
    ),
  );
  return results;
};

const safeOutcomeError = (error) => {
  const statusCode = error?.status;
  const code =
    error?.code ||
    (statusCode === 404
      ? "NOT_FOUND"
      : statusCode === 403
        ? "FORBIDDEN"
        : statusCode === 409
          ? "PREDICTION_NOT_ELIGIBLE"
          : "PREDICTION_FAILED");
  const message =
    statusCode < 500 || error?.expose === true
      ? error.message
      : "Prediction failed";
  return { code, message };
};

const resolveBatchItems = async (user, input) => {
  if (input.scope === "VALIDATED") {
    const tasks = await prisma.maintenanceTask.findMany({
      where: {
        AND: [
          getMaintenanceTaskAccessWhere(user),
          { status: "VALIDATED" },
        ],
      },
      include: predictionTaskInclude,
      orderBy: { id: "asc" },
      take: MAX_PREDICTION_BATCH_SIZE + 1,
    });
    if (tasks.length > MAX_PREDICTION_BATCH_SIZE) {
      throw createHttpError(
        400,
        `Validated scope exceeds the ${MAX_PREDICTION_BATCH_SIZE}-task request limit`,
      );
    }
    return tasks.map((task) => ({ taskId: task.id, task }));
  }

  const tasks = await prisma.maintenanceTask.findMany({
    where: { id: { in: input.taskIds } },
    include: predictionTaskInclude,
  });
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  return input.taskIds.map((taskId) => ({
    taskId,
    task: tasksById.get(taskId) || null,
  }));
};

const assertBatchTask = (user, item) => {
  if (!item.task) throw createHttpError(404, "Maintenance request not found");
  if (!canAccessMaintenanceTask(user, item.task)) {
    throw createHttpError(403, "Maintenance request is outside your access scope");
  }
  if (item.task.status !== "VALIDATED") {
    throw createHttpError(
      409,
      "Only VALIDATED maintenance requests can be predicted",
    );
  }
};

export const refreshPredictionBatch = async (user, input) => {
  const items = await resolveBatchItems(user, input);
  const results = await runWithConcurrency(
    items,
    getAiConfig().batchConcurrency,
    async (item) => {
      assertBatchTask(user, item);
      const prediction = await predictMaintenanceTask({
        task: item.task,
        trigger: "BATCH_REFRESH",
      });
      return {
        taskId: item.taskId,
        predictionId: prediction.id,
        status: prediction.status,
      };
    },
  );

  const outcomes = results.map((result, index) => {
    if (result.status === "fulfilled") return result.value;
    const error = safeOutcomeError(result.reason);
    return {
      taskId: items[index].taskId,
      predictionId: result.reason?.predictionId || null,
      status: "FAILED",
      errorCode: error.code,
      errorMessage: error.message,
    };
  });

  return {
    total: outcomes.length,
    succeeded: outcomes.filter((item) => item.status === "SUCCEEDED").length,
    partial: outcomes.filter((item) => item.status === "PARTIAL").length,
    failed: outcomes.filter((item) => item.status === "FAILED").length,
    outcomes,
  };
};
