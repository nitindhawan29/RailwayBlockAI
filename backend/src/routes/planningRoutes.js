import express from "express";
import {
  createPlanningRun,
  getPlanningRunById,
  getPlanningRunResult,
  getPlanningRuns,
  executePlanningRun
} from "../controllers/planningController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate, authorizeRoles("ADMIN", "CONTROLLER"));
router.post("/runs", createPlanningRun);
router.get("/runs", getPlanningRuns);
router.get("/runs/:id", getPlanningRunById);
router.get("/runs/:id/result", getPlanningRunResult);
router.post("/runs/:id/execute", executePlanningRun);

export default router;
