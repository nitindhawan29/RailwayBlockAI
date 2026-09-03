import express from "express";
import {
  createResourceMatchAnalysis,
  getResourceMatchAnalysis,
} from "../controllers/resourceMatchingController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post(
  "/analyze",
  authorizeRoles("ADMIN", "CONTROLLER"),
  createResourceMatchAnalysis,
);
router.get(
  "/analyses/:id",
  authorizeRoles("ADMIN", "CONTROLLER"),
  getResourceMatchAnalysis,
);

export default router;
