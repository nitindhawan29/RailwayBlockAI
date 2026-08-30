import express from "express";
import {
  createStation,
  getStations,
  getStationById,
  updateStation,
} from "../controllers/stationController.js";

const router = express.Router();

router.post("/", createStation);
router.get("/", getStations);
router.get("/:id", getStationById);
router.patch("/:id", updateStation);

export default router;