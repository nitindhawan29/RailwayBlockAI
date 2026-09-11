import express from "express";
import { getBlock } from "../controllers/blockController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";
import {
  completeBlock,
  completeTask,
  getBlock as getBlockExecution,
  getEvents,
  getFeedback,
  startBlock,
} from "../controllers/executionController.js";

const router = express.Router();

router.use(authenticate);
router.post("/:blockId/execution/start", authorizeRoles("ADMIN", "CONTROLLER"), startBlock);
router.patch("/:blockId/execution/tasks/:taskId", authorizeRoles("ADMIN", "CONTROLLER", "DEPARTMENT_USER"), completeTask);
router.post("/:blockId/execution/complete", authorizeRoles("ADMIN", "CONTROLLER"), completeBlock);
router.get("/:blockId/execution/feedback", authorizeRoles("ADMIN", "CONTROLLER"), getFeedback);
router.get("/:blockId/execution/events", authorizeRoles("ADMIN", "CONTROLLER"), getEvents);
router.get("/:blockId/execution", authorizeRoles("ADMIN", "CONTROLLER"), getBlockExecution);
router.get("/:blockId", authorizeRoles("ADMIN", "CONTROLLER"), getBlock);

export default router;
