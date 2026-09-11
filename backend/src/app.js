import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import healthRoutes from "./routes/healthRoutes.js";
import errorHandler from "./middleware/errorHandler.js";
import stationRoutes from "./routes/stationRoutes.js";
import sectionRoutes from "./routes/sectionRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import assetRoutes from "./routes/assetRoutes.js";
import maintenanceTaskRoutes from "./routes/maintenanceTaskRoutes.js";
import maintenancePredictionRoutes from "./routes/maintenancePredictionRoutes.js";
import trainMovementRoutes from "./routes/trainMovementRoutes.js";
import freightForecastRoutes from "./routes/freightForecastRoutes.js";
import resourceRoutes from "./routes/resourceRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import corridorRoutes from "./routes/corridorRoutes.js";
import resourceMatchingRoutes from "./routes/resourceMatchingRoutes.js";
import blockAnalysisRoutes from "./routes/blockAnalysisRoutes.js";
import planningRoutes from "./routes/planningRoutes.js";
import planRoutes from "./routes/planRoutes.js";
import blockRoutes from "./routes/blockRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import replanningRoutes from "./routes/replanningRoutes.js";
import executionRoutes from "./routes/executionRoutes.js";

const app = express();
const frontendOrigin = process.env.FRONTEND_URL || "http://localhost:5173";

app.use(
  cors({
    origin: frontendOrigin,
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());

app.get("/",(req,res) => {
    res.json({
        success: true,
        message: "SIH Railway Backend API"
    });
});

app.use("/api/v1/health", healthRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/stations", stationRoutes);
app.use("/api/v1/sections", sectionRoutes);
app.use("/api/v1/assets", assetRoutes);
app.use("/api/v1/maintenance/tasks", maintenanceTaskRoutes);
app.use("/api/v1/maintenance", maintenancePredictionRoutes);
app.use("/api/v1/train-movements", trainMovementRoutes);
app.use("/api/v1/freight-forecasts", freightForecastRoutes);
app.use("/api/v1/resources", resourceRoutes);
app.use("/api/v1/ai", aiRoutes);
app.use("/api/v1/corridor", corridorRoutes);
app.use("/api/v1/resource-matching", resourceMatchingRoutes);
app.use("/api/v1/block-analysis", blockAnalysisRoutes);
app.use("/api/v1/planning", planningRoutes);
app.use("/api/v1/plans", planRoutes);
app.use("/api/v1/blocks", blockRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/replanning", replanningRoutes);
app.use("/api/v1/execution", executionRoutes);

app.use((req,res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
});

app.use(errorHandler);

export default app;
