import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import stationRoutes from "./routes/stationRoutes.js";
import sectionRoutes from "./routes/sectionRoutes.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({ success: true, message: "SIH RailwayBlockAI Backend API" });
});

app.use("/api/v1/stations", stationRoutes);
app.use("/api/v1/sections", sectionRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ success: false, message: err.message || "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

export default app;