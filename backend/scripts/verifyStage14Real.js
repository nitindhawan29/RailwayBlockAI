import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
if (!demoPassword) {
  throw new Error("DEMO_USER_PASSWORD is required for real Stage 14 verification");
}
if (!process.env.AI_SERVICE_URL) {
  throw new Error("AI_SERVICE_URL must point to the running FastAPI service");
}

const prefix = `S14REAL_${Date.now()}_`;
let server;
let baseUrl;
let stationIds = [];
let sectionId;
let assetId;
let taskDatabaseId;
let corridorAnalysisId;
let historicalBlockId;
let blockAnalysisId;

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
  const stations = await Promise.all([
    prisma.station.create({
      data: {
        code: `${prefix}A`,
        name: `${prefix}A`,
        division: "Stage14Real",
        zone: "TEST",
      },
    }),
    prisma.station.create({
      data: {
        code: `${prefix}B`,
        name: `${prefix}B`,
        division: "Stage14Real",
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
      distanceKm: 17.6,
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
      condition: "POOR",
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
      workType: "Stage 14 real-model verification",
      defectSeverity: "HIGH",
      dueDate: new Date("2098-01-03T00:00:00Z"),
      earliestStart: new Date("2098-01-01T00:00:00Z"),
      latestFinish: new Date("2098-01-02T00:00:00Z"),
      requestedDurationMin: 120,
      requestedCrewSize: 8,
      status: "VALIDATED",
      validatedAt: new Date(),
      sourceSystem: "SYNTHETIC",
    },
  });
  taskDatabaseId = task.id;
  const history = await prisma.historicalBlock.create({
    data: {
      blockId: `${prefix}BLOCK`,
      department: "TRD",
      sectionId,
      requestedDurationMin: 120,
      actualDurationMin: 130,
      blockOverrun: true,
      previousConditionPoor: true,
      assetFailedWithin30Days: false,
      trainsAffected: 0,
      blockDate: new Date("2097-01-01T00:00:00Z"),
      historicalFeatures: { historicalProductivity: 0.82 },
    },
  });
  historicalBlockId = history.id;
  const corridor = await prisma.corridorAnalysis.create({
    data: {
      sectionId,
      blockDurationMin: 120,
      planningStart: new Date("2098-01-01T00:00:00Z"),
      planningEnd: new Date("2098-01-01T06:00:00Z"),
      status: "SUCCEEDED",
      corridorAvailabilityScore: 90,
      modelVersion: "corridor-v1",
      inputSnapshot: { stage14Real: true },
    },
  });
  corridorAnalysisId = corridor.id;
  const window = await prisma.corridorCandidateWindow.create({
    data: {
      corridorAnalysisId,
      startTime: new Date("2098-01-01T01:00:00Z"),
      endTime: new Date("2098-01-01T03:30:00Z"),
      availabilityScore: 90,
      trafficLoadScore: 10,
      passengerTrainsAffected: 0,
      freightTrainsAffected: 0,
      totalTrainsAffected: 0,
      affectedTrainMinutes: 0,
    },
  });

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
  assert(
    aiStatus.body.data.models.duration?.loaded === true &&
      aiStatus.body.data.models.duration?.version === "duration-v1" &&
      aiStatus.body.data.models.overrun?.loaded === true &&
      aiStatus.body.data.models.overrun?.version === "overrun-v1",
    "Node AI status must report both Stage 14 models loaded",
  );

  const created = await request("/api/v1/block-analysis", {
    method: "POST",
    cookie,
    body: {
      taskIds: [task.taskId],
      corridorCandidateWindowId: window.id,
    },
  });
  assert(
    created.status === 201,
    `Real block analysis failed: ${JSON.stringify(created.body)}`,
  );
  blockAnalysisId = created.body.data.analysisId;
  const result = created.body.data;
  assert(result.status === "SUCCEEDED", "Both real models must succeed");
  assert(result.duration.modelVersion === "duration-v1", "Duration version must persist");
  assert(result.overrun.modelVersion === "overrun-v1", "Overrun version must persist");
  assert(
    Number.isInteger(result.duration.predictedDurationMin) &&
      result.duration.predictedDurationMin > 0,
    "Real predicted duration must be a positive integer",
  );
  assert(
    result.duration.durationDeltaMin ===
      result.duration.predictedDurationMin - 120,
    "Duration delta must be deterministic",
  );
  assert(
    result.duration.fitsWindow ===
      (result.duration.predictedDurationMin <= 150),
    "Window fit must be deterministic",
  );
  assert(
    result.duration.fitShortfallMin ===
      Math.max(0, result.duration.predictedDurationMin - 150),
    "Window shortfall must be deterministic",
  );
  assert(
    typeof result.overrun.probability === "number" &&
      result.overrun.probability >= 0 &&
      result.overrun.probability <= 1,
    "Real overrun probability must be in [0,1]",
  );
  assert(
    ["LOW", "MEDIUM", "HIGH"].includes(result.overrun.riskClass),
    "Real overrun class must use the frozen contract",
  );

  const persisted = await prisma.candidateBlockAnalysis.findUnique({
    where: { id: blockAnalysisId },
  });
  assert(persisted?.status === "SUCCEEDED", "Real analysis must persist");
  assert(
    persisted.inputSnapshot.duration.historicalProductivity === 0.82 &&
      persisted.inputSnapshot.duration.previousConditionPoor === 1,
    "Canonical history and asset condition must reach the stored model input",
  );

  process.env.AI_SERVICE_URL = "http://127.0.0.1:1";
  const stored = await request(`/api/v1/block-analysis/${blockAnalysisId}`, {
    cookie,
  });
  assert(stored.status === 200, "Stored GET must work with AI offline");
  assert(
    stored.body.data.duration.predictedDurationMin ===
      result.duration.predictedDurationMin,
    "Stored GET must preserve the real Duration result",
  );
  const taskAfter = await prisma.maintenanceTask.findUnique({
    where: { id: taskDatabaseId },
  });
  assert(taskAfter.status === "VALIDATED", "Stage 14 must not plan the task");

  console.log(
    "REAL_STAGE14_RESULT",
    JSON.stringify({
      analysisId: blockAnalysisId,
      status: result.status,
      requestedDurationMin: result.duration.requestedDurationMin,
      predictedDurationMin: result.duration.predictedDurationMin,
      durationDeltaMin: result.duration.durationDeltaMin,
      candidateWindowDurationMin: result.candidateWindow.windowDurationMin,
      durationFitsWindow: result.duration.fitsWindow,
      fitShortfallMin: result.duration.fitShortfallMin,
      overrunProbability: result.overrun.probability,
      overrunRiskClass: result.overrun.riskClass,
      durationModelVersion: result.duration.modelVersion,
      overrunModelVersion: result.overrun.modelVersion,
      nodeAiStatusVerified: true,
      storedGetVerifiedWithAiOffline: true,
      maintenanceTaskStatus: taskAfter.status,
    }),
  );
} finally {
  await close();
  if (sectionId) {
    await prisma.candidateBlockAnalysis.deleteMany({ where: { sectionId } });
  }
  if (historicalBlockId) {
    await prisma.historicalBlock.deleteMany({ where: { id: historicalBlockId } });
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
