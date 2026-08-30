import express from "express";
import cors from "cors";
import healthRoutes from "./routes/healthRoutes.js";
import errorHandler from "./middleware/errorHandler.js";
import stationRoutes from "./routes/stationRoutes.js";
import sectionRoutes from "./routes/sectionRoutes.js";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/",(req,res) => {
    res.json({
        success: true,
        message: "SIH Railway Backend API"
    });
});

app.use("/api/v1/health", healthRoutes);
app.use("/api/v1/stations", stationRoutes);
app.use("/api/v1/sections", sectionRoutes);

app.use((req,res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
});

app.use(errorHandler);

export default app;