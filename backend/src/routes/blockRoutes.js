import express from "express";
import { getBlock } from "../controllers/blockController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate, authorizeRoles("ADMIN", "CONTROLLER"));
router.get("/:blockId", getBlock);

export default router;
