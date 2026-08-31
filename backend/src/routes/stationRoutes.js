import express from "express";
import {
  createStation,
  getStations,
  getStationById,
  updateStation,
} from "../controllers/stationController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);

router.post("/", authorizeRoles("ADMIN"), createStation);
router.get("/", getStations);
router.get("/:id", getStationById);
router.patch("/:id", authorizeRoles("ADMIN"), updateStation);

export default router;
