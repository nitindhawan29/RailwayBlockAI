import express from "express";
import {
  getDepartment,
  getOperations,
} from "../controllers/dashboardController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.get("/operations", authorizeRoles("ADMIN", "CONTROLLER"), getOperations);
router.get("/department", authorizeRoles("DEPARTMENT_USER"), getDepartment);

export default router;
