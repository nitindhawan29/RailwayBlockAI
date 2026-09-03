import express from "express";
import {
  getLatestMaintenancePrediction,
  getMaintenancePriorityBoard,
  refreshMaintenancePredictions,
  refreshMaintenanceTaskPrediction,
} from "../controllers/maintenancePredictionController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.get("/priority-board", getMaintenancePriorityBoard);
router.post(
  "/predictions/refresh",
  authorizeRoles("ADMIN", "CONTROLLER"),
  refreshMaintenancePredictions,
);
router.post(
  "/tasks/:id/ai/refresh",
  authorizeRoles("ADMIN", "CONTROLLER"),
  refreshMaintenanceTaskPrediction,
);
router.get("/tasks/:id/predictions/latest", getLatestMaintenancePrediction);

export default router;
