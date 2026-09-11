import {
  getPlanDetail,
  getPlanUnscheduled,
} from "../services/planning/planQueryService.js";
import { getPlanTimeline } from "../services/planning/timelineService.js";
import { getPlanTrafficOverlay } from "../services/planning/trafficOverlayService.js";
import {
  approvePlan,
  rejectPlan,
  submitPlan,
} from "../services/planning/planApprovalService.js";
import { lockPlan } from "../services/planning/planLockService.js";
import { getPlanLockReadiness } from "../services/planning/planLockValidationService.js";
import { getPlanAudit } from "../services/planning/planAuditService.js";
import {
  parsePlanningReadId,
  parseTimelineQuery,
  parseTrafficOverlayQuery,
} from "../utils/planningReadValidation.js";
import {
  parsePlanRejection,
  parsePlanRemarks,
} from "../utils/planWorkflowValidation.js";
import {
  getCurrentOperationalPlans,
  getPlanReplanHistory,
} from "../services/replanning/planLineageService.js";

const workflowResponse = (plan) => ({
  planId: plan.planId,
  kind: plan.kind,
  status: plan.status,
  plannerEngine: plan.plannerEngine,
});

const performWorkflow = (operation, message, status = 200) =>
  async (req, res, next) => {
    try {
      const planId = parsePlanningReadId(req.params.planId, "planId");
      const plan = await operation(req, planId);
      return res.status(status).json({ success: true, message, data: workflowResponse(plan) });
    } catch (error) {
      return next(error);
    }
  };

export const submit = performWorkflow(
  (req, planId) => submitPlan(req.user, planId, parsePlanRemarks(req.body)),
  "Plan submitted successfully",
);

export const approve = performWorkflow(
  (req, planId) => approvePlan(req.user, planId, parsePlanRemarks(req.body)),
  "Plan approved successfully",
);

export const reject = performWorkflow(
  (req, planId) => rejectPlan(req.user, planId, parsePlanRejection(req.body)),
  "Plan rejected successfully",
);

export const lock = performWorkflow(
  (req, planId) => lockPlan(req.user, planId, parsePlanRemarks(req.body)),
  "Plan locked successfully",
);

export const getLockReadiness = async (req, res, next) => {
  try {
    const data = await getPlanLockReadiness(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
    );
    return res.status(200).json({ success: true, message: "Plan lock readiness fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

export const getAudit = async (req, res, next) => {
  try {
    const data = await getPlanAudit(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
    );
    return res.status(200).json({ success: true, message: "Plan audit fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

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

export const getReplanHistory = async (req, res, next) => {
  try {
    const data = await getPlanReplanHistory(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
    );
    return res.status(200).json({ success: true, message: "Plan replan history fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};

export const getCurrentOperational = async (req, res, next) => {
  try {
    const data = await getCurrentOperationalPlans(req.user);
    return res.status(200).json({ success: true, message: "Current operational Plans fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};
