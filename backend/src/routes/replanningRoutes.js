import express from "express";
import {
  createRun,
  getComparison,
  getImpact,
  getRun,
} from "../controllers/replanningController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate, authorizeRoles("ADMIN", "CONTROLLER"));
router.post("/runs", createRun);
router.get("/runs/:replanId/impact", getImpact);
router.get("/runs/:replanId/comparison", getComparison);
router.get("/runs/:replanId", getRun);

export default router;
