import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
if (!demoPassword) {
  throw new Error("DEMO_USER_PASSWORD is required for real Stage 13 verification");
}
if (!process.env.AI_SERVICE_URL) {
  throw new Error("AI_SERVICE_URL must point to the running FastAPI service");
}

const prefix = `S13REAL_${Date.now()}_`;
let server;
let baseUrl;
let stationIds = [];
let sectionId;
let assetId;
let taskDatabaseId;
let corridorAnalysisId;
let resourceAvailabilityId;
let resourceMatchAnalysisId;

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
    cookie:
      response.headers.getSetCookie?.()[0] || response.headers.get("set-cookie"),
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
    include: { baseStation: true, currentStation: true },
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
    prisma.station.create({
      data: {
        code: `${prefix}A`,
        name: `${prefix}A`,
        division: "Stage13Real",
        zone: "TEST",
      },
    }),
    prisma.station.create({
      data: {
        code: `${prefix}B`,
        name: `${prefix}B`,
        division: "Stage13Real",
        zone: "TEST",
      },
    }),
  ]);
  stationIds = stations.map(({ id }) => id);
  const section = await prisma.section.create({
    data: {
      externalId: `${prefix}SEC`,
      name: `${prefix}Section`,
      fromStationId: stations[0].id,
      toStationId: stations[1].id,
      distanceKm: 10,
    },
  });
  sectionId = section.id;
  const asset = await prisma.asset.create({
    data: {
      assetId: `${prefix}ASSET`,
      name: `${prefix}Asset`,
      department: "TRD",
      assetType: "OHE",
      sectionId,
      condition: "FAIR",
      sourceSystem: "SYNTHETIC",
    },
  });
  assetId = asset.id;
  const task = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK`,
      assetId,
      sectionId,
      department: "TRD",
      workType: "Tower wagon inspection",
      defectSeverity: "HIGH",
      dueDate: new Date("2098-01-03T00:00:00Z"),
      earliestStart: new Date("2098-01-01T00:00:00Z"),
      latestFinish: new Date("2098-01-02T00:00:00Z"),
      requestedDurationMin: 60,
      requestedCrewSize: null,
      machineRequired: null,
      towerWagonRequired: true,
      status: "VALIDATED",
      validatedAt: new Date(),
      sourceSystem: "SYNTHETIC",
    },
  });
  taskDatabaseId = task.id;
  const corridor = await prisma.corridorAnalysis.create({
    data: {
      sectionId,
      blockDurationMin: 60,
      planningStart: new Date("2098-01-01T00:00:00Z"),
      planningEnd: new Date("2098-01-01T04:00:00Z"),
      status: "SUCCEEDED",
      corridorAvailabilityScore: 90,
      modelVersion: "corridor-v1",
      inputSnapshot: { stage13Real: true },
    },
  });
  corridorAnalysisId = corridor.id;
  const window = await prisma.corridorCandidateWindow.create({
    data: {
      corridorAnalysisId,
      startTime: new Date("2098-01-01T01:00:00Z"),
      endTime: new Date("2098-01-01T02:00:00Z"),
      availabilityScore: 90,
      trafficLoadScore: 10,
      passengerTrainsAffected: 0,
      freightTrainsAffected: 0,
      totalTrainsAffected: 0,
      affectedTrainMinutes: 0,
    },
  });
  const availability = await prisma.resourceAvailability.create({
    data: {
      resourceId: importedResource.id,
      availableFrom: window.startTime,
      availableTo: window.endTime,
      note: `${prefix}temporary exact-coverage fixture`,
    },
  });
  resourceAvailabilityId = availability.id;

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

  const created = await request("/api/v1/resource-matching/analyze", {
    method: "POST",
    cookie,
    body: {
      taskIds: [task.taskId],
      corridorCandidateWindowId: window.id,
    },
  });
  assert(
    created.status === 201,
    `Real resource analysis failed: ${JSON.stringify(created.body)}`,
  );
  resourceMatchAnalysisId = created.body.data.analysisId;
  const scoredCandidate = created.body.data.candidates.find(
    (candidate) => candidate.resource.resourceId === "RES_00003",
  );
  assert(created.body.data.status === "SUCCEEDED", "Real analysis must SUCCEED");
  assert(created.body.data.allRequirementsSatisfied, "Hard requirement must be satisfied");
  assert(created.body.data.modelVersion === "resource-v1", "Model version must persist");
  assert(scoredCandidate?.eligibleByRules, "RES_00003 must be hard-eligible");
  assert(
    typeof scoredCandidate.availabilityProbability === "number" &&
      scoredCandidate.availabilityProbability >= 0 &&
      scoredCandidate.availabilityProbability <= 1,
    "Real probability must be in [0,1]",
  );
  assert(
    ["AVAILABLE", "NOT_AVAILABLE"].includes(scoredCandidate.predictionClass),
    "Real prediction class must be canonical",
  );

  const persisted = await prisma.resourceMatchAnalysis.findUnique({
    where: { id: resourceMatchAnalysisId },
    include: { candidates: true },
  });
  assert(
    persisted?.status === "SUCCEEDED" && persisted.candidates.length > 0,
    "Analysis and candidates must be persisted",
  );

  process.env.AI_SERVICE_URL = "http://127.0.0.1:1";
  const stored = await request(
    `/api/v1/resource-matching/analyses/${resourceMatchAnalysisId}`,
    { cookie },
  );
  assert(stored.status === 200, "Stored GET must work with AI endpoint offline");
  assert(
    stored.body.data.candidates.find(
      (candidate) => candidate.resource.resourceId === "RES_00003",
    )?.availabilityProbability === scoredCandidate.availabilityProbability,
    "Stored GET must return the persisted real score",
  );

  const taskAfter = await prisma.maintenanceTask.findUnique({
    where: { id: taskDatabaseId },
  });
  assert(taskAfter.status === "VALIDATED", "Resource matching must not plan the task");
  const resourceAfter = await prisma.resource.findUnique({
    where: { id: importedResource.id },
  });
  assert(
    resourceAfter.status === importedResource.status &&
      resourceAfter.isActive === importedResource.isActive,
    "Resource matching must not reserve or alter the Resource",
  );

  console.log("REAL_STAGE13_RESULT", JSON.stringify({
    analysisId: resourceMatchAnalysisId,
    status: created.body.data.status,
    allRequirementsSatisfied: created.body.data.allRequirementsSatisfied,
    resourceId: scoredCandidate.resource.resourceId,
    availabilityProbability: scoredCandidate.availabilityProbability,
    predictionClass: scoredCandidate.predictionClass,
    modelVersion: created.body.data.modelVersion,
    storedGetVerifiedWithAiOffline: true,
    maintenanceTaskStatus: taskAfter.status,
    resourceStatus: resourceAfter.status,
  }));
} finally {
  await close();
  if (sectionId) {
    await prisma.resourceMatchAnalysis.deleteMany({
      where: { sectionId },
    });
  }
  if (resourceAvailabilityId) {
    await prisma.resourceAvailability.deleteMany({
      where: { id: resourceAvailabilityId },
    });
  }
  if (taskDatabaseId) {
    await prisma.maintenanceTask.deleteMany({ where: { id: taskDatabaseId } });
  }
  if (assetId) await prisma.asset.deleteMany({ where: { id: assetId } });
  if (corridorAnalysisId) {
    await prisma.corridorAnalysis.deleteMany({ where: { id: corridorAnalysisId } });
  }
  if (sectionId) await prisma.section.deleteMany({ where: { id: sectionId } });
  if (stationIds.length) {
    await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  }
  await prisma.$disconnect();
}
