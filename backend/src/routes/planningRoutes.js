import express from "express";
import {
  createRun,
  getRun,
  getRunBaseline,
  getRunOperationalPlan,
  getRunOptimized,
  getRuns,
  optimizeRun,
} from "../controllers/planningController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";
import { getComparison } from "../controllers/kpiController.js";

const router = express.Router();

router.use(authenticate);
router.post("/runs", authorizeRoles("ADMIN", "CONTROLLER"), createRun);
router.get("/runs", authorizeRoles("ADMIN", "CONTROLLER"), getRuns);
router.post("/runs/:id/optimize", authorizeRoles("ADMIN", "CONTROLLER"), optimizeRun);
router.get("/runs/:id/baseline", authorizeRoles("ADMIN", "CONTROLLER"), getRunBaseline);
router.get("/runs/:id/optimized", authorizeRoles("ADMIN", "CONTROLLER"), getRunOptimized);
router.get("/runs/:id/operational-plan", authorizeRoles("ADMIN", "CONTROLLER"), getRunOperationalPlan);
router.get("/runs/:id/comparison", authorizeRoles("ADMIN", "CONTROLLER"), getComparison);
router.get("/runs/:id", authorizeRoles("ADMIN", "CONTROLLER"), getRun);

export default router;
