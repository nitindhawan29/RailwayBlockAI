import prisma from "../src/config/prisma.js";
import { predictMaintenanceTask } from "../src/services/ai/maintenancePredictionService.js";

async function main() {
  try {
    const user = await prisma.user.findFirst({ where: { role: "ADMIN" } });
    const asset = await prisma.asset.findFirst({ where: { isActive: true }, include: { section: true } });
    
    // Create fresh task
    const freshTask = await prisma.maintenanceTask.create({
      data: {
        taskId: `FRESH_TASK_${Date.now()}`,
        assetId: asset.id,
        sectionId: asset.sectionId,
        department: asset.department || "ENGINEERING",
        workType: "TRACK_INSPECTION",
        defectSeverity: "HIGH",
        dueDate: new Date(Date.now() + 86400000),
        earliestStart: new Date(Date.now() + 3600000),
        latestFinish: new Date(Date.now() + 86400000),
        requestedDurationMin: 90,
        requestedCrewSize: 3,
        machineRequired: "TRACK_MEASURING_CAR",
        requestedByUserId: user.id,
        status: "VALIDATED",
        validatedAt: new Date(),
        validatedByUserId: user.id,
        sourceSystem: "USER_REQUEST",
      },
    });

    console.log("Created fresh validated task:", freshTask.id, freshTask.taskId);

    // Predict task
    const prediction = await predictMaintenanceTask({ taskId: freshTask.id, trigger: "VALIDATION" });
    console.log("Prediction output:", prediction);

    // Query task back with predictions
    const queriedTask = await prisma.maintenanceTask.findUnique({
      where: { id: freshTask.id },
      include: {
        asset: true,
        section: true,
        predictions: {
          where: { status: { in: ["SUCCEEDED", "PARTIAL"] } },
          orderBy: [{ generatedAt: "desc" }],
          take: 1,
        },
      },
    });

    console.log("Queried task predictions:", queriedTask.predictions);
    console.log("priorityScore:", queriedTask.predictions[0]?.priorityScore);
    console.log("priorityClass:", queriedTask.predictions[0]?.priorityClass);

  } catch (err) {
    console.error("Test failed:", err);
  } finally {
    await prisma.$disconnect();
  }
}

main();
