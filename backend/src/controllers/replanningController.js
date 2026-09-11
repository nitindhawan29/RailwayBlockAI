import {
  createReplanningRun,
  getReplanningImpact,
  getReplanningRun,
  toReplanningRunResponse,
} from "../services/replanning/replanService.js";
import { getReplanComparison } from "../services/replanning/replanComparisonService.js";
import {
  parseReplanId,
  parseReplanningRunBody,
} from "../utils/replanningValidation.js";

export const createRun = async (req, res, next) => {
  try {
    const run = await createReplanningRun(req.user, parseReplanningRunBody(req.body));
    return res.status(201).json({
      success: true,
      message: run.resultPlan
        ? "Replan draft created successfully"
        : "Replanning completed without a feasible replacement",
      data: toReplanningRunResponse(run),
    });
  } catch (error) {
    return next(error);
  }
};

export const getRun = async (req, res, next) => {
  try {
    const run = await getReplanningRun(req.user, parseReplanId(req.params.replanId));
    return res.status(200).json({ success: true, message: "Replanning run fetched successfully", data: toReplanningRunResponse(run) });
  } catch (error) {
    return next(error);
  }
};

export const getImpact = async (req, res, next) => {
  try {
    const data = await getReplanningImpact(req.user, parseReplanId(req.params.replanId));
    return res.status(200).json({ success: true, message: "Replanning impact fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

export const getComparison = async (req, res, next) => {
  try {
    const data = await getReplanComparison(req.user, parseReplanId(req.params.replanId));
    return res.status(200).json({ success: true, message: "Replan comparison fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};
