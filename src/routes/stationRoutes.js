import express from "express";
import { createStation, getAllStations, getStationById, updateStation } from "../controllers/stationController.js";

const router = express.Router();
router.post("/", createStation);
router.get("/", getAllStations);
router.get("/:id", getStationById);
router.patch("/:id", updateStation);

export default router;