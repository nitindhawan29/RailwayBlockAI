import express from "express";
import {
  getPlan,
  getTimeline,
  getTrafficOverlay,
  getUnscheduled,
} from "../controllers/planController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate, authorizeRoles("ADMIN", "CONTROLLER"));
router.get("/:planId/timeline", getTimeline);
router.get("/:planId/unscheduled", getUnscheduled);
router.get("/:planId/traffic-overlay", getTrafficOverlay);
router.get("/:planId", getPlan);

export default router;
