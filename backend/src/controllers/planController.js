import {
  getPlanDetail,
  getPlanUnscheduled,
} from "../services/planning/planQueryService.js";
import { getPlanTimeline } from "../services/planning/timelineService.js";
import { getPlanTrafficOverlay } from "../services/planning/trafficOverlayService.js";
import {
  parsePlanningReadId,
  parseTimelineQuery,
  parseTrafficOverlayQuery,
} from "../utils/planningReadValidation.js";

export const getPlan = async (req, res, next) => {
  try {
    const data = await getPlanDetail(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
    );
    return res.status(200).json({ success: true, message: "Plan fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

export const getTimeline = async (req, res, next) => {
  try {
    const data = await getPlanTimeline(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
      parseTimelineQuery(req.query),
    );
    return res.status(200).json({ success: true, message: "Plan timeline fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

export const getUnscheduled = async (req, res, next) => {
  try {
    const data = await getPlanUnscheduled(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
    );
    return res.status(200).json({ success: true, message: "Unscheduled tasks fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

export const getTrafficOverlay = async (req, res, next) => {
  try {
    const data = await getPlanTrafficOverlay(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
      parseTrafficOverlayQuery(req.query),
    );
    return res.status(200).json({ success: true, message: "Plan traffic overlay fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};
