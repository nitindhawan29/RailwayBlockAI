import express from "express";
import {
  createRun,
  getRun,
  getRunBaseline,
} from "../controllers/planningController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post("/runs", authorizeRoles("ADMIN", "CONTROLLER"), createRun);
router.get("/runs/:id/baseline", authorizeRoles("ADMIN", "CONTROLLER"), getRunBaseline);
router.get("/runs/:id", authorizeRoles("ADMIN", "CONTROLLER"), getRun);

export default router;
