import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const clearDatabase = async (req, res) => {
  try {
    const secret = req.query.secret;
    if (secret !== "render-reset-12345") {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    console.log("Clearing all production data...");
    await prisma.plannedResourceAssignment.deleteMany();
    await prisma.plannedBlockTask.deleteMany();
    await prisma.planningUnscheduledTask.deleteMany();
    await prisma.plannedBlock.deleteMany();
    await prisma.planningRun.deleteMany();
    
    await prisma.importError.deleteMany();
    await prisma.importJob.deleteMany();
    await prisma.historicalBlock.deleteMany();
    
    await prisma.maintenanceTask.deleteMany();
    await prisma.freightForecast.deleteMany();
    await prisma.trainMovement.deleteMany();
    
    await prisma.resourceAvailability.deleteMany();
    await prisma.resource.deleteMany();
    
    await prisma.asset.deleteMany();
    await prisma.section.deleteMany();
    await prisma.station.deleteMany();
    
    await prisma.user.deleteMany();
    await prisma.systemHealth.deleteMany();
    
    return res.json({ success: true, message: "Database cleared completely. Please run seeding now if needed." });
  } catch (error) {
    console.error("Error clearing DB:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

import { exec } from "child_process";
import util from "util";
const execPromise = util.promisify(exec);

export const seedDatabase = async (req, res) => {
  try {
    const secret = req.query.secret;
    if (secret !== "render-reset-12345") {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }
    
    const { stdout, stderr } = await execPromise("npx prisma db seed", { env: { ...process.env, DEMO_USER_PASSWORD: "admin123" } });
    return res.json({ success: true, message: "Database seeded!", stdout, stderr });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
