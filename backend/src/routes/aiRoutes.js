import express from "express";
import { getAiHealth, getAiStatus } from "../controllers/aiController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.get("/health", getAiHealth);
router.get(
  "/status",
  authenticate,
  authorizeRoles("ADMIN", "CONTROLLER"),
  getAiStatus,
);

export default router;
