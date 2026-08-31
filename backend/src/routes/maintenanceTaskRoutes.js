import express from "express";
import {
  createMaintenanceTask,
  getMaintenanceTaskById,
  getMaintenanceTasks,
  updateMaintenanceTask,
} from "../controllers/maintenanceTaskController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);

router.post("/", authorizeRoles("DEPARTMENT_USER"), createMaintenanceTask);
router.get("/", getMaintenanceTasks);
router.get("/:id", getMaintenanceTaskById);
router.patch(
  "/:id",
  authorizeRoles("ADMIN", "DEPARTMENT_USER"),
  updateMaintenanceTask,
);

export default router;
