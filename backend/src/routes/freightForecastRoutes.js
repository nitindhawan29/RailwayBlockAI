import express from "express";
import {
  createFreightForecast,
  getFreightForecastById,
  getFreightForecasts,
  updateFreightForecast,
} from "../controllers/freightForecastController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post("/", authorizeRoles("ADMIN"), createFreightForecast);
router.get("/", getFreightForecasts);
router.get("/:id", getFreightForecastById);
router.patch("/:id", authorizeRoles("ADMIN"), updateFreightForecast);

export default router;
