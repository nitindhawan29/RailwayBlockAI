import prisma from "../src/config/prisma.js";

const main = async () => {
  try {
    console.log("Cleaning database...");
    await prisma.plannedBlockTask.deleteMany({});
    await prisma.plannedBlock.deleteMany({});
    await prisma.planningRun.deleteMany({});
    await prisma.maintenanceTask.deleteMany({});
    console.log("Successfully cleaned all maintenance and planning data.");
  } catch (error) {
    console.error("Error cleaning database:", error);
  } finally {
    await prisma.$disconnect();
  }
};

main();
