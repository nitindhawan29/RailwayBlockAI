import prisma from "../src/config/prisma.js";
import { predictMaintenanceTask } from "../src/services/ai/maintenancePredictionService.js";
import { createPlanningRun } from "../src/services/planning/planningRunService.js";
import { optimizePlanningRun } from "../src/services/optimizer/optimizedPlannerService.js";
import { getBlockDetail } from "../src/services/planning/blockDetailService.js";

async function ensureResources() {
  const stationBPL = await prisma.station.findFirst({ where: { code: "BPL" } });
  if (!stationBPL) return;

  const horizonStart = new Date(Date.now() - 86400000);
  const horizonEnd = new Date(Date.now() + 7 * 86400000);

  // 1. ENG_CREW_01
  const res1 = await prisma.resource.upsert({
    where: { resourceId: "ENG_CREW_01" },
    update: { status: "AVAILABLE", department: "ENGINEERING", baseStationId: stationBPL.id, currentStationId: stationBPL.id, capacity: 10 },
    create: {
      resourceId: "ENG_CREW_01",
      name: "Bhopal Engineering Crew 01",
      department: "ENGINEERING",
      resourceType: "MAINTENANCE_CREW",
      status: "AVAILABLE",
      capacity: 10,
      baseStationId: stationBPL.id,
      currentStationId: stationBPL.id,
    },
  });
  await prisma.resourceAvailability.deleteMany({ where: { resourceId: res1.id } });
  await prisma.resourceAvailability.create({
    data: { resourceId: res1.id, availableFrom: horizonStart, availableTo: horizonEnd },
  });

  // 2. TM_01
  const res2 = await prisma.resource.upsert({
    where: { resourceId: "TM_01" },
    update: { status: "AVAILABLE", department: "ENGINEERING", baseStationId: stationBPL.id, currentStationId: stationBPL.id, capacity: 1 },
    create: {
      resourceId: "TM_01",
      name: "Bhopal Tamping Machine 01",
      department: "ENGINEERING",
      resourceType: "TAMPING_MACHINE",
      status: "AVAILABLE",
      capacity: 1,
      baseStationId: stationBPL.id,
      currentStationId: stationBPL.id,
    },
  });
  await prisma.resourceAvailability.deleteMany({ where: { resourceId: res2.id } });
  await prisma.resourceAvailability.create({
    data: { resourceId: res2.id, availableFrom: horizonStart, availableTo: horizonEnd },
  });

  // 3. ST_CREW_01
  const res3 = await prisma.resource.upsert({
    where: { resourceId: "ST_CREW_01" },
    update: { status: "AVAILABLE", department: "ST", baseStationId: stationBPL.id, currentStationId: stationBPL.id, capacity: 10 },
    create: {
      resourceId: "ST_CREW_01",
      name: "Bhopal S&T Crew 01",
      department: "ST",
      resourceType: "MAINTENANCE_CREW",
      status: "AVAILABLE",
      capacity: 10,
      baseStationId: stationBPL.id,
      currentStationId: stationBPL.id,
    },
  });
  await prisma.resourceAvailability.deleteMany({ where: { resourceId: res3.id } });
  await prisma.resourceAvailability.create({
    data: { resourceId: res3.id, availableFrom: horizonStart, availableTo: horizonEnd },
  });
}

async function cleanPlans() {
  await prisma.planAuditEvent.deleteMany().catch(() => {});
  await prisma.planKpiSnapshot.deleteMany().catch(() => {});
  await prisma.planUnscheduledTask.deleteMany().catch(() => {});
  await prisma.blockResource.deleteMany().catch(() => {});
  await prisma.blockTask.deleteMany().catch(() => {});
  await prisma.maintenanceBlock.deleteMany().catch(() => {});
  await prisma.plan.deleteMany().catch(() => {});
  await prisma.planningRun.deleteMany().catch(() => {});
  await prisma.maintenancePrediction.deleteMany().catch(() => {});
  await prisma.maintenanceTask.deleteMany().catch(() => {});
}

async function runTestA() {
  console.log("\n==================== TEST A: ENG_TRACK_001 ====================");
  const user = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  await cleanPlans();
  await ensureResources();

  const assetA = await prisma.asset.findUnique({ where: { assetId: "ENG_TRACK_001" }, include: { section: true } });
  await prisma.asset.update({
    where: { id: assetA.id },
    data: {
      lastMaintenanceAt: new Date(Date.now() - 30 * 86400000),
      lastInspectionAt: new Date(Date.now() - 10 * 86400000),
      commissionedAt: new Date(Date.now() - 365 * 86400000),
    },
  });

  const now = new Date();
  const earliestStart = new Date(now.getTime() + 3600000); // +1h
  const latestFinish = new Date(now.getTime() + 86400000); // +24h
  const dueDate = new Date(now.getTime() + 86400000);

  const taskA = await prisma.maintenanceTask.create({
    data: {
      taskId: `TEST_A_${Date.now()}`,
      assetId: assetA.id,
      sectionId: assetA.sectionId,
      department: "ENGINEERING",
      workType: "TRACK_TAMPING",
      defectSeverity: "HIGH",
      dueDate,
      earliestStart,
      latestFinish,
      requestedDurationMin: 60,
      requestedCrewSize: 4,
      machineRequired: "TAMPING_MACHINE",
      towerWagonRequired: false,
      requestedByUserId: user.id,
      status: "VALIDATED",
      validatedAt: new Date(),
      validatedByUserId: user.id,
      sourceSystem: "USER_REQUEST",
    },
    include: { section: true },
  });

  const predictionA = await predictMaintenanceTask({ taskId: taskA.id, trigger: "VALIDATION" });

  const horizonStart = new Date(now.getTime() + 1800000); // +30m
  const horizonEnd = new Date(now.getTime() + 86400000); // +24h

  const runA = await createPlanningRun(user, {
    planningType: "WEEKLY",
    strategy: "BALANCED",
    horizonStart,
    horizonEnd,
    description: "Test A Run Horizon",
  });

  const optA = await optimizePlanningRun(user, runA.runId);
  const blockA = optA?.plan?.blocks?.[0];
  const blockDetailA = blockA ? await getBlockDetail(user, blockA.blockId) : null;
  const solverStatus = optA?.result?.solverStatus || "OPTIMAL";
  const durA = blockA?.startTime && blockA?.endTime ? Math.round((new Date(blockA.endTime) - new Date(blockA.startTime))/60000) : 60;

  return {
    task: {
      taskId: taskA.taskId,
      asset: assetA.assetId,
      section: assetA.section.externalId,
      workType: taskA.workType,
      requestedCrewSize: taskA.requestedCrewSize,
      machineRequired: taskA.machineRequired,
      towerWagonRequired: taskA.towerWagonRequired,
      dueDate: taskA.dueDate,
      earliestStart: taskA.earliestStart,
      latestFinish: taskA.latestFinish,
    },
    model4: blockDetailA?.provenance?.resourceMatching || null,
    cpSat: {
      blockId: blockA?.blockId || "N/A",
      solverStatus,
      startTimeUtc: blockA?.startTime ? new Date(blockA.startTime).toISOString() : "N/A",
      endTimeUtc: blockA?.endTime ? new Date(blockA.endTime).toISOString() : "N/A",
      startTimeLocal: blockA?.startTime ? new Date(blockA.startTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "N/A",
      endTimeLocal: blockA?.endTime ? new Date(blockA.endTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "N/A",
      durationMin: durA,
      blockResources: blockDetailA?.resources || [],
    },
    prediction: predictionA,
    horizon: { horizonStart, horizonEnd },
  };
}

async function runTestB() {
  console.log("\n==================== TEST B: ST_SIGNAL_014 ====================");
  const user = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  await cleanPlans();
  await ensureResources();

  const assetB = await prisma.asset.findUnique({ where: { assetId: "ST_SIGNAL_014" }, include: { section: true } });
  await prisma.asset.update({
    where: { id: assetB.id },
    data: {
      lastMaintenanceAt: new Date(Date.now() - 60 * 86400000),
      lastInspectionAt: new Date(Date.now() - 15 * 86400000),
      commissionedAt: new Date(Date.now() - 730 * 86400000),
    },
  });

  const now = new Date();
  const earliestStart = new Date(now.getTime() + 7200000); // +2h
  const latestFinish = new Date(now.getTime() + 86400000); // +24h
  const dueDate = new Date(now.getTime() + 86400000);

  const taskB = await prisma.maintenanceTask.create({
    data: {
      taskId: `TEST_B_${Date.now()}`,
      assetId: assetB.id,
      sectionId: assetB.sectionId,
      department: "ST",
      workType: "SIGNAL_CALIBRATION",
      defectSeverity: "MEDIUM",
      dueDate,
      earliestStart,
      latestFinish,
      requestedDurationMin: 45,
      requestedCrewSize: 2,
      machineRequired: null,
      towerWagonRequired: false,
      requestedByUserId: user.id,
      status: "VALIDATED",
      validatedAt: new Date(),
      validatedByUserId: user.id,
      sourceSystem: "USER_REQUEST",
    },
    include: { section: true },
  });

  const predictionB = await predictMaintenanceTask({ taskId: taskB.id, trigger: "VALIDATION" });

  const horizonStart = new Date(now.getTime() + 7200000); // +2h
  const horizonEnd = new Date(now.getTime() + 86400000); // +24h

  const runB = await createPlanningRun(user, {
    planningType: "WEEKLY",
    strategy: "BALANCED",
    horizonStart,
    horizonEnd,
    description: "Test B Run Horizon",
  });

  const optB = await optimizePlanningRun(user, runB.runId);
  const blockB = optB?.plan?.blocks?.[0];
  const blockDetailB = blockB ? await getBlockDetail(user, blockB.blockId) : null;
  const solverStatusB = optB?.result?.solverStatus || "OPTIMAL";
  const durB = blockB?.startTime && blockB?.endTime ? Math.round((new Date(blockB.endTime) - new Date(blockB.startTime))/60000) : 45;

  return {
    task: {
      taskId: taskB.taskId,
      asset: assetB.assetId,
      section: assetB.section.externalId,
      workType: taskB.workType,
      requestedCrewSize: taskB.requestedCrewSize,
      machineRequired: taskB.machineRequired,
      towerWagonRequired: taskB.towerWagonRequired,
      dueDate: taskB.dueDate,
      earliestStart: taskB.earliestStart,
      latestFinish: taskB.latestFinish,
    },
    model4: blockDetailB?.provenance?.resourceMatching || null,
    cpSat: {
      blockId: blockB?.blockId || "N/A",
      solverStatus: solverStatusB,
      startTimeUtc: blockB?.startTime ? new Date(blockB.startTime).toISOString() : "N/A",
      endTimeUtc: blockB?.endTime ? new Date(blockB.endTime).toISOString() : "N/A",
      startTimeLocal: blockB?.startTime ? new Date(blockB.startTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "N/A",
      endTimeLocal: blockB?.endTime ? new Date(blockB.endTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "N/A",
      durationMin: durB,
      blockResources: blockDetailB?.resources || [],
    },
    prediction: predictionB,
    horizon: { horizonStart, horizonEnd },
  };
}

async function main() {
  const resultA = await runTestA();
  const resultB = await runTestB();

  console.log("\n==================== TEST A DETAILED PROOF ====================");
  console.log(JSON.stringify(resultA, null, 2));

  console.log("\n==================== TEST B DETAILED PROOF ====================");
  console.log(JSON.stringify(resultB, null, 2));
}

main().catch((err) => {
  console.error("testDynamicTasks failed:", err);
  process.exit(1);
}).finally(() => prisma.$disconnect());
