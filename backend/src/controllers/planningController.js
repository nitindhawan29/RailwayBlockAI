import {
  createPlanningRun,
  getBaselinePlan,
  getPlanningRun,
  toBaselinePlanResponse,
  toPlanningRunResponse,
} from "../services/planning/planningRunService.js";
import {
  parsePlanningRunBody,
  parsePlanningRunId,
} from "../utils/planningValidation.js";

export const createRun = async (req, res, next) => {
  try {
    const input = parsePlanningRunBody(req.body);
    const run = await createPlanningRun(req.user, input);
    return res.status(201).json({
      success: true,
      message: "Baseline planning run completed",
      data: toPlanningRunResponse(run),
    });
  } catch (error) {
    return next(error);
  }
};

export const getRun = async (req, res, next) => {
  try {
    const run = await getPlanningRun(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Planning run fetched successfully",
      data: toPlanningRunResponse(run),
    });
  } catch (error) {
    return next(error);
  }
};

export const getRunBaseline = async (req, res, next) => {
  try {
    const plan = await getBaselinePlan(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Baseline plan fetched successfully",
      data: toBaselinePlanResponse(plan),
    });
  } catch (error) {
    return next(error);
  }
};
