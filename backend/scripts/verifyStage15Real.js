import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
if (!demoPassword) throw new Error("DEMO_USER_PASSWORD is required for real Stage 15 verification");
if (!process.env.AI_SERVICE_URL) throw new Error("AI_SERVICE_URL must point to the running FastAPI service");

const prefix = `S15REAL_${Date.now()}_`;
let server;
let baseUrl;
let planningRunId;
let sectionId;
let assetId;
let taskDatabaseId;
let availabilityId;
let stationIds = [];

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const request = async (path, { method = "GET", cookie, body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie && { cookie }),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie: response.headers.getSetCookie?.()[0] || response.headers.get("set-cookie"),
  };
};
const close = () =>
  server?.listening
    ? new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    : Promise.resolve();

try {
  const importedResource = await prisma.resource.findUnique({
    where: { resourceId: "RES_00003" },
  });
  assert(importedResource, "Imported Resource RES_00003 is required");
  assert(
    importedResource.resourceType === "TOWER_WAGON" &&
      importedResource.department === "TRD" &&
      importedResource.isActive &&
      importedResource.status !== "OUT_OF_SERVICE",
    "RES_00003 must retain its imported hard-eligibility fields",
  );

  const stations = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}A`, name: `${prefix}A`, division: "Stage15Real", zone: "TEST" } }),
    prisma.station.create({ data: { code: `${prefix}B`, name: `${prefix}B`, division: "Stage15Real", zone: "TEST" } }),
  ]);
  stationIds = stations.map(({ id }) => id);
  const section = await prisma.section.create({ data: {
    externalId: `${prefix}SEC`, name: `${prefix}Section`, fromStationId: stations[0].id, toStationId: stations[1].id, distanceKm: 17.6,
  } });
  sectionId = section.id;
  const asset = await prisma.asset.create({ data: {
    assetId: `${prefix}ASSET`, department: "TRD", assetType: "OHE", sectionId, condition: "POOR", sourceSystem: "SYNTHETIC",
  } });
  assetId = asset.id;
  const task = await prisma.maintenanceTask.create({ data: {
    taskId: `${prefix}TASK`, assetId, sectionId, department: "TRD", workType: "Stage 15 real baseline verification", defectSeverity: "HIGH", dueDate: new Date("2098-01-03T00:00:00Z"), earliestStart: new Date("2098-01-01T00:00:00Z"), latestFinish: new Date("2098-01-01T06:00:00Z"), requestedDurationMin: 120, requestedCrewSize: null, powerBlockRequired: true, towerWagonRequired: true, status: "VALIDATED", validatedAt: new Date(), sourceSystem: "SYNTHETIC",
  } });
  taskDatabaseId = task.id;
  const availability = await prisma.resourceAvailability.create({ data: {
    resourceId: importedResource.id,
    availableFrom: new Date("2098-01-01T00:00:00Z"),
    availableTo: new Date("2098-01-01T06:00:00Z"),
    note: `${prefix}temporary full-horizon coverage`,
  } });
  availabilityId = availability.id;

  server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const login = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email: "admin@example.com", password: demoPassword },
  });
  assert(login.status === 200, "Admin login failed");
  const cookie = login.cookie.split(";", 1)[0];

  const aiStatus = await request("/api/v1/ai/status", { cookie });
  assert(aiStatus.status === 200, "Node AI status endpoint failed");
  for (const [name, version] of [["corridor", "corridor-v1"], ["resource", "resource-v1"], ["duration", "duration-v1"], ["overrun", "overrun-v1"]]) {
    assert(aiStatus.body.data.models[name]?.loaded === true, `${name} model must be loaded`);
    assert(aiStatus.body.data.models[name]?.version === version, `${name} model version must be ${version}`);
  }

  const resourceBefore = await prisma.resource.findUnique({ where: { id: importedResource.id }, select: { status: true, isActive: true } });
  const availabilityCountBefore = await prisma.resourceAvailability.count({ where: { resourceId: importedResource.id } });
  const created = await request("/api/v1/planning/runs", {
    method: "POST",
    cookie,
    body: {
      planningType: "WEEKLY",
      startDate: "2098-01-01T00:00:00Z",
      endDate: "2098-01-01T06:00:00Z",
      strategy: "BALANCED",
      maxSolverTimeSeconds: 40,
    },
  });
  assert(created.status === 201, `Real baseline planning failed: ${JSON.stringify(created.body)}`);
  assert(created.body.data.status === "SUCCEEDED", "Real baseline run must SUCCEED");
  assert(created.body.data.baselinePlan.scheduledTasks === 1, "Real baseline must schedule its task");
  const runId = created.body.data.runId;
  const storedRun = await prisma.planningRun.findUnique({ where: { runId } });
  planningRunId = storedRun.id;

  const baseline = await request(`/api/v1/planning/runs/${runId}/baseline`, { cookie });
  assert(baseline.status === 200, "Real baseline GET failed");
  const block = baseline.body.data.blocks[0];
  assert(block.taskIds.length === 1 && block.taskIds[0] === task.taskId, "Real plan must keep one task per block");
  assert(block.resourceIds.includes("RES_00003"), "Real resource-v1 candidate must be assigned plan-locally");
  assert(block.requestedDurationMin === 120, "Requested duration must persist");
  assert(Number.isInteger(block.predictedDurationMin) && block.predictedDurationMin > 0, "Real predicted duration must be a positive integer");
  assert(block.reservedDurationMin === block.predictedDurationMin, "Real reservation must equal predicted duration");
  assert(new Date(block.endTime).getTime() - new Date(block.startTime).getTime() === block.reservedDurationMin * 60_000, "Real final interval must use reserved duration");
  assert(block.blockTypes.includes("POWER") && !block.blockTypes.includes("TOWER_WAGON"), "Tower wagon must remain a Resource rather than block type");

  const [corridor, resourceMatch, blockAnalysis] = await Promise.all([
    prisma.corridorAnalysis.findUnique({ where: { id: block.provenance.corridorAnalysisId } }),
    prisma.resourceMatchAnalysis.findUnique({ where: { id: block.provenance.resourceMatchAnalysisId } }),
    prisma.candidateBlockAnalysis.findUnique({ where: { id: block.provenance.blockAnalysisId } }),
  ]);
  assert(corridor.modelVersion === "corridor-v1", "Real corridor provenance must retain corridor-v1");
  assert(resourceMatch.modelVersion === "resource-v1", "Real resource provenance must retain resource-v1");
  assert(blockAnalysis.durationModelVersion === "duration-v1" && blockAnalysis.overrunModelVersion === "overrun-v1", "Real block provenance must retain Stage 14 model versions");

  const taskAfter = await prisma.maintenanceTask.findUnique({ where: { id: taskDatabaseId }, select: { status: true } });
  const resourceAfter = await prisma.resource.findUnique({ where: { id: importedResource.id }, select: { status: true, isActive: true } });
  const availabilityCountAfter = await prisma.resourceAvailability.count({ where: { resourceId: importedResource.id } });
  assert(taskAfter.status === "VALIDATED", "Real baseline must not transition MaintenanceTask");
  assert(JSON.stringify(resourceAfter) === JSON.stringify(resourceBefore), "Real baseline must not mutate Resource state");
  assert(availabilityCountAfter === availabilityCountBefore, "Real baseline must not mutate ResourceAvailability");

  process.env.AI_SERVICE_URL = "http://127.0.0.1:1";
  const offlineGet = await request(`/api/v1/planning/runs/${runId}/baseline`, { cookie });
  assert(offlineGet.status === 200 && offlineGet.body.data.blocks[0].predictedDurationMin === block.predictedDurationMin, "Stored baseline GET must work with FastAPI offline");

  console.log("REAL_STAGE15_RESULT", JSON.stringify({
    runId,
    planId: baseline.body.data.planId,
    status: created.body.data.status,
    taskId: task.taskId,
    resourceId: "RES_00003",
    requestedDurationMin: block.requestedDurationMin,
    predictedDurationMin: block.predictedDurationMin,
    reservedDurationMin: block.reservedDurationMin,
    overrunProbability: block.overrunProbability,
    overrunRiskClass: block.overrunRiskClass,
    corridorModelVersion: corridor.modelVersion,
    resourceModelVersion: resourceMatch.modelVersion,
    durationModelVersion: blockAnalysis.durationModelVersion,
    overrunModelVersion: blockAnalysis.overrunModelVersion,
    nodeAiStatusVerified: true,
    storedGetVerifiedWithAiOffline: true,
    maintenanceTaskStatus: taskAfter.status,
    resourceStatus: resourceAfter.status,
  }));
} finally {
  await close();
  if (planningRunId) await prisma.planningRun.deleteMany({ where: { id: planningRunId } });
  if (sectionId) {
    await prisma.candidateBlockAnalysis.deleteMany({ where: { sectionId } });
    await prisma.resourceMatchAnalysis.deleteMany({ where: { sectionId } });
    await prisma.corridorAnalysis.deleteMany({ where: { sectionId } });
  }
  if (availabilityId) await prisma.resourceAvailability.deleteMany({ where: { id: availabilityId } });
  if (taskDatabaseId) await prisma.maintenanceTask.deleteMany({ where: { id: taskDatabaseId } });
  if (assetId) await prisma.asset.deleteMany({ where: { id: assetId } });
  if (sectionId) await prisma.section.deleteMany({ where: { id: sectionId } });
  if (stationIds.length) await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  await prisma.$disconnect();
}
