import express from "express";
import {
  createCorridorWindows,
  getCorridorAnalysis,
} from "../controllers/corridorController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post(
  "/windows",
  authorizeRoles("ADMIN", "CONTROLLER"),
  createCorridorWindows,
);
router.get("/analyses/:id", getCorridorAnalysis);

export default router;
