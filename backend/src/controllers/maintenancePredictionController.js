import {
  canAccessMaintenanceTask,
} from "../utils/accessScope.js";
import { parsePositiveInteger } from "../utils/assetValidation.js";
import createHttpError from "../utils/httpError.js";
import {
  parsePredictionBatchBody,
  parsePriorityBoardQuery,
} from "../utils/maintenancePredictionValidation.js";
import { getPredictionTask } from "../services/ai/maintenanceFeatureBuilder.js";
import {
  getLatestUsablePrediction,
  predictMaintenanceTask,
  toLatestPredictionResponse,
} from "../services/ai/maintenancePredictionService.js";
import { refreshPredictionBatch } from "../services/ai/predictionBatchService.js";
import { getPriorityBoard } from "../services/ai/priorityBoardService.js";

const findAuthorizedTask = async (id, user) => {
  const task = await getPredictionTask(id);
  if (!task) throw createHttpError(404, "Maintenance request not found");
  if (!canAccessMaintenanceTask(user, task)) {
    throw createHttpError(403, "Maintenance request is outside your access scope");
  }
  return task;
};

export const refreshMaintenanceTaskPrediction = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const task = await findAuthorizedTask(id, req.user);
    const prediction = await predictMaintenanceTask({
      task,
      trigger: "MANUAL_REFRESH",
    });

    return res.status(200).json({
      success: true,
      message: "Maintenance prediction refreshed successfully",
      data: toLatestPredictionResponse(prediction),
    });
  } catch (error) {
    return next(error);
  }
};

export const refreshMaintenancePredictions = async (req, res, next) => {
  try {
    const input = parsePredictionBatchBody(req.body);
    const result = await refreshPredictionBatch(req.user, input);
    return res.status(200).json({
      success: true,
      message: "Maintenance prediction batch completed",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const getMaintenancePriorityBoard = async (req, res, next) => {
  try {
    const filters = parsePriorityBoardQuery(req.query);
    const result = await getPriorityBoard(req.user, filters);
    return res.status(200).json({
      success: true,
      message: "Maintenance Priority Board fetched successfully",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const getLatestMaintenancePrediction = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const task = await findAuthorizedTask(id, req.user);
    const prediction = await getLatestUsablePrediction(task.id);
    return res.status(200).json({
      success: true,
      message: prediction
        ? "Latest maintenance prediction fetched successfully"
        : "No usable maintenance prediction found",
      data: toLatestPredictionResponse(prediction),
    });
  } catch (error) {
    return next(error);
  }
};
