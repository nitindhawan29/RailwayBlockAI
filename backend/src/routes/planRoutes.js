import express from "express";
import {
  approve,
  getAudit,
  getLockReadiness,
  getPlan,
  getTimeline,
  getTrafficOverlay,
  getUnscheduled,
  getReplanHistory,
  getCurrentOperational,
  lock,
  reject,
  submit,
} from "../controllers/planController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";
import { getKpis } from "../controllers/kpiController.js";
import { getPlanSummary } from "../controllers/executionController.js";

const router = express.Router();

router.use(authenticate, authorizeRoles("ADMIN", "CONTROLLER"));
router.get("/current-operational", getCurrentOperational);
router.post("/:planId/submit", submit);
router.post("/:planId/approve", approve);
router.post("/:planId/reject", reject);
router.post("/:planId/lock", lock);
router.get("/:planId/audit", getAudit);
router.get("/:planId/lock-readiness", getLockReadiness);
router.get("/:planId/timeline", getTimeline);
router.get("/:planId/unscheduled", getUnscheduled);
router.get("/:planId/traffic-overlay", getTrafficOverlay);
router.get("/:planId/kpis", getKpis);
router.get("/:planId/replan-history", getReplanHistory);
router.get("/:planId/execution", getPlanSummary);
router.get("/:planId", getPlan);

export default router;
