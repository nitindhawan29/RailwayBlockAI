import express from "express";
import { listFeedback } from "../controllers/executionController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate, authorizeRoles("ADMIN", "CONTROLLER"));
router.get("/feedback", listFeedback);

export default router;
