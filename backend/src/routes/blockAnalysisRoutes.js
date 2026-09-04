import express from "express";
import {
  createBlockAnalysis,
  getBlockAnalysis,
  refreshBlockAnalysis,
} from "../controllers/blockAnalysisController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post("/", authorizeRoles("ADMIN", "CONTROLLER"), createBlockAnalysis);
router.get("/:id", authorizeRoles("ADMIN", "CONTROLLER"), getBlockAnalysis);
router.post(
  "/:id/refresh",
  authorizeRoles("ADMIN", "CONTROLLER"),
  refreshBlockAnalysis,
);

export default router;
