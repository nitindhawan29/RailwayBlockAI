import express from "express";
import {
  createTrainMovement,
  getTrainMovementById,
  getTrainMovements,
  updateTrainMovement,
} from "../controllers/trainMovementController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post("/", authorizeRoles("ADMIN"), createTrainMovement);
router.get("/", getTrainMovements);
router.get("/:id", getTrainMovementById);
router.patch("/:id", authorizeRoles("ADMIN"), updateTrainMovement);

export default router;
