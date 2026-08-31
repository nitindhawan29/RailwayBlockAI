import express from "express";
import {
  cancelMaintenanceTask,
  createMaintenanceTask,
  getMaintenanceInboxSummary,
  getMaintenanceTaskById,
  getMaintenanceTasks,
  updateMaintenanceTask,
  validateMaintenanceTask,
} from "../controllers/maintenanceTaskController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);

router.post("/", authorizeRoles("DEPARTMENT_USER"), createMaintenanceTask);
router.get("/", getMaintenanceTasks);
router.get("/inbox/summary", getMaintenanceInboxSummary);
router.get("/:id", getMaintenanceTaskById);
router.patch(
  "/:id",
  authorizeRoles("ADMIN", "DEPARTMENT_USER"),
  updateMaintenanceTask,
);
router.post(
  "/:id/validate",
  authorizeRoles("ADMIN", "CONTROLLER"),
  validateMaintenanceTask,
);
router.post(
  "/:id/cancel",
  authorizeRoles("ADMIN", "DEPARTMENT_USER"),
  cancelMaintenanceTask,
);

export default router;
