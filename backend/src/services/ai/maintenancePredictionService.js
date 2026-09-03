import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { createAiError } from "./aiErrors.js";
import {
  buildFailureRiskPayload,
  buildPriorityPayload,
  getPredictionTask,
} from "./maintenanceFeatureBuilder.js";
import { predictFailureRisk } from "./failureRiskService.js";
import { predictPriority } from "./priorityService.js";

export const USABLE_PREDICTION_STATUSES = ["SUCCEEDED", "PARTIAL"];

export const latestPredictionSelect = {
  id: true,
  status: true,
  failureProbability30d: true,
  failureRiskClass: true,
  failureModelVersion: true,
  failureReasons: true,
  priorityScore: true,
  priorityClass: true,
  priorityModelVersion: true,
  priorityReasons: true,
  generatedAt: true,
};

export const latestPredictionQuery = {
  where: { status: { in: USABLE_PREDICTION_STATUSES } },
  orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
  take: 1,
  select: latestPredictionSelect,
};

export const toLatestPredictionResponse = (prediction, { details = true } = {}) => {
  if (!prediction) return null;

  return {
    ...(details && { status: prediction.status }),
    failureProbability30d: prediction.failureProbability30d,
    failureRiskClass: prediction.failureRiskClass,
    priorityScore: prediction.priorityScore,
    priorityClass: prediction.priorityClass,
    ...(details && {
      failureModelVersion: prediction.failureModelVersion,
      priorityModelVersion: prediction.priorityModelVersion,
      failureReasons: prediction.failureReasons,
      priorityReasons: prediction.priorityReasons,
    }),
    generatedAt: prediction.generatedAt,
  };
};

const captureBuild = (builder, task, referenceDate) => {
  try {
    return {
      status: "fulfilled",
      value: builder(task, { referenceDate }),
    };
  } catch (reason) {
    return { status: "rejected", reason };
  }
};

const settlePrediction = async (buildResult, predictor) => {
  if (buildResult.status === "rejected") return buildResult;

  try {
    return {
      status: "fulfilled",
      value: await predictor(buildResult.value),
    };
  } catch (reason) {
    return { status: "rejected", reason };
  }
};

const safePredictionError = (error) => {
  if (error?.expose === true && typeof error.code === "string") {
    return error;
  }
  return createAiError("AI_REQUEST_FAILED");
};

const predictionFields = (failure, priority) => ({
  ...(failure.status === "fulfilled" && failure.value),
  ...(priority.status === "fulfilled" && priority.value),
});

export const predictMaintenanceTask = async ({
  taskId,
  trigger,
  task: suppliedTask,
  referenceDate = new Date(),
} = {}) => {
  const task = suppliedTask || (await getPredictionTask(taskId));

  if (!task) {
    throw createHttpError(404, "Maintenance request not found");
  }
  if (task.status !== "VALIDATED") {
    throw createHttpError(
      409,
      "Only VALIDATED maintenance requests can be predicted",
    );
  }

  const attempt = await prisma.maintenancePrediction.create({
    data: {
      maintenanceTaskId: task.id,
      status: "RUNNING",
      trigger,
    },
  });
  let finalized = false;

  try {
    const failureBuild = captureBuild(
      buildFailureRiskPayload,
      task,
      referenceDate,
    );
    const priorityBuild = captureBuild(
      buildPriorityPayload,
      task,
      referenceDate,
    );
    const inputSnapshot = {
      failureRisk:
        failureBuild.status === "fulfilled" ? failureBuild.value : null,
      priority: priorityBuild.status === "fulfilled" ? priorityBuild.value : null,
    };

    await prisma.maintenancePrediction.update({
      where: { id: attempt.id },
      data: { inputSnapshot },
    });

    const [failure, priority] = await Promise.all([
      settlePrediction(failureBuild, predictFailureRisk),
      settlePrediction(priorityBuild, predictPriority),
    ]);
    const succeededCount = [failure, priority].filter(
      (result) => result.status === "fulfilled",
    ).length;
    const status =
      succeededCount === 2
        ? "SUCCEEDED"
        : succeededCount === 1
          ? "PARTIAL"
          : "FAILED";
    const firstFailure = [failure, priority].find(
      (result) => result.status === "rejected",
    );
    const error = firstFailure
      ? safePredictionError(firstFailure.reason)
      : null;

    const prediction = await prisma.maintenancePrediction.update({
      where: { id: attempt.id },
      data: {
        status,
        ...predictionFields(failure, priority),
        errorCode: error?.code || null,
        errorMessage: error?.message || null,
      },
      select: latestPredictionSelect,
    });
    finalized = true;

    if (status === "FAILED") {
      error.predictionId = attempt.id;
      throw error;
    }

    return prediction;
  } catch (error) {
    if (!finalized) {
      const safeError = safePredictionError(error);
      await prisma.maintenancePrediction.update({
        where: { id: attempt.id },
        data: {
          status: "FAILED",
          errorCode: safeError.code,
          errorMessage: safeError.message,
        },
      });
      safeError.predictionId = attempt.id;
      throw safeError;
    }
    throw error;
  }
};

export const getLatestUsablePrediction = (maintenanceTaskId) =>
  prisma.maintenancePrediction.findFirst({
    where: {
      maintenanceTaskId,
      status: { in: USABLE_PREDICTION_STATUSES },
    },
    orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
    select: latestPredictionSelect,
  });
