import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import {
  calculateOverlapMinutes,
  calculateWindowImpact,
  generateLowestImpactWindows,
  intervalsOverlap,
} from "../src/services/corridor/trafficImpactService.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 12 verification",
  );
}

const prefix = `S12TEST_${Date.now()}_`;
const stationIds = [];
const sectionIds = [];
const movementIds = [];
const forecastIds = [];
let backendServer;
let upstreamServer;
let baseUrl;
let checks = 0;
let aiCallCount = 0;
let upstreamMode = "scoreOnly";
let upstreamOverrides = {};
const receivedBodies = [];
const originalEnvironment = {
  AI_SERVICE_URL: process.env.AI_SERVICE_URL,
  AI_REQUEST_TIMEOUT_MS: process.env.AI_REQUEST_TIMEOUT_MS,
};

const restoreEnvironment = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const check = (condition, message) => {
  assert(condition, message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
};
const close = (server) =>
  server?.listening
    ? new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    : Promise.resolve();
const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const upstream = http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/predict/model-3") {
    return json(res, 404, { detail: "not found" });
  }
  aiCallCount += 1;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  receivedBodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));

  if (upstreamMode === "timeout") {
    return setTimeout(() => {
      if (!res.destroyed) json(res, 200, { status: "late" });
    }, 250);
  }
  if (upstreamMode === "http500") {
    return json(res, 500, { detail: "private Python traceback" });
  }

  return json(res, 200, {
    status: "success",
    model_name: "corridor_model",
    model_version: "corridor-v1",
    corridorAvailabilityScore: 88,
    ...upstreamOverrides,
  });
});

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
const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(
    response.status === status,
    `${options?.method || "GET"} ${path} returns ${status}`,
  );
  return response;
};
const login = async (email) => {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password: demoPassword },
  });
  assert(response.status === 200, `${email} login failed`);
  return response.cookie.split(";", 1)[0];
};
const latestAnalysis = (sectionId) =>
  prisma.corridorAnalysis.findFirst({
    where: { sectionId },
    include: { candidateWindows: true },
    orderBy: { id: "desc" },
  });

const planningStart = "2098-01-01T01:00:00.000Z";
const planningEnd = "2098-01-01T03:00:00.000Z";
const validCandidate = {
  startTime: "2098-01-01T01:00:00.000Z",
  endTime: "2098-01-01T02:00:00.000Z",
  availabilityScore: 92,
  trafficLoadScore: 11,
};

const createMovement = async (sectionId, suffix, entryTime, exitTime) => {
  const movement = await prisma.trainMovement.create({
    data: {
      movementId: `${prefix}PASS_${suffix}`,
      trainId: `${prefix}PASS_TRAIN_${suffix}`,
      trainClass: "TEST",
      priorityCategory: "NORMAL",
      sectionId,
      direction: "UP",
      entryTime: new Date(entryTime),
      exitTime: new Date(exitTime),
      source: "SYNTHETIC",
    },
  });
  movementIds.push(movement.id);
  return movement;
};
const createForecast = async (sectionId, suffix, entryTime, exitTime) => {
  const forecast = await prisma.freightForecast.create({
    data: {
      forecastId: `${prefix}FRT_${suffix}`,
      trainId: `${prefix}FRT_TRAIN_${suffix}`,
      sectionId,
      direction: "DN",
      entryTime: new Date(entryTime),
      exitTime: new Date(exitTime),
      confidence: 0.82,
      forecastGeneratedAt: new Date("2097-12-31T00:00:00.000Z"),
      source: "SYNTHETIC",
    },
  });
  forecastIds.push(forecast.id);
  return forecast;
};

try {
  const upstreamPort = await listen(upstream);
  upstreamServer = upstream;
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "1000";

  backendServer = http.createServer(app);
  baseUrl = `http://127.0.0.1:${await listen(backendServer)}`;

  const [adminCookie, controllerCookie, departmentCookie] = await Promise.all([
    login("admin@example.com"),
    login("controller@example.com"),
    login("engineering.user@example.com"),
  ]);
  const maintenanceBefore = await prisma.maintenanceTask.findMany({
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });

  const stations = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}BPA`, name: `${prefix}Bhopal A`, division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}BPB`, name: `${prefix}Bhopal B`, division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}DLA`, name: `${prefix}Delhi A`, division: "Delhi", zone: "NR" } }),
    prisma.station.create({ data: { code: `${prefix}DLB`, name: `${prefix}Delhi B`, division: "Delhi", zone: "NR" } }),
  ]);
  stationIds.push(...stations.map(({ id }) => id));
  const section = await prisma.section.create({
    data: { externalId: `${prefix}SEC_BPL`, name: `${prefix}Bhopal Section`, fromStationId: stations[0].id, toStationId: stations[1].id, distanceKm: 10 },
  });
  const noTrafficSection = await prisma.section.create({
    data: { externalId: `${prefix}SEC_EMPTY`, name: `${prefix}Empty Section`, fromStationId: stations[1].id, toStationId: stations[0].id, distanceKm: 12 },
  });
  const outsideSection = await prisma.section.create({
    data: { externalId: `${prefix}SEC_DELHI`, name: `${prefix}Delhi Section`, fromStationId: stations[2].id, toStationId: stations[3].id, distanceKm: 15 },
  });
  sectionIds.push(section.id, noTrafficSection.id, outsideSection.id);

  const passengerMovements = await Promise.all([
    createMovement(section.id, "A", "2098-01-01T00:50:00Z", "2098-01-01T01:20:00Z"),
    createMovement(section.id, "B", "2098-01-01T01:30:00Z", "2098-01-01T01:50:00Z"),
    createMovement(section.id, "C", "2098-01-01T02:50:00Z", "2098-01-01T03:30:00Z"),
    createMovement(section.id, "D", "2098-01-01T03:00:00Z", "2098-01-01T03:20:00Z"),
  ]);
  const freightMovements = await Promise.all([
    createForecast(section.id, "A", "2098-01-01T00:40:00Z", "2098-01-01T01:10:00Z"),
    createForecast(section.id, "B", "2098-01-01T01:40:00Z", "2098-01-01T02:20:00Z"),
    createForecast(section.id, "C", "2098-01-01T02:40:00Z", "2098-01-01T03:30:00Z"),
    createForecast(section.id, "D", "2098-01-01T03:00:00Z", "2098-01-01T03:20:00Z"),
  ]);

  const horizonStart = new Date(planningStart);
  const horizonEnd = new Date(planningEnd);
  check(intervalsOverlap(passengerMovements[0].entryTime, passengerMovements[0].exitTime, horizonStart, horizonEnd), "passenger overlap includes a movement entering before the horizon");
  check(intervalsOverlap(passengerMovements[1].entryTime, passengerMovements[1].exitTime, horizonStart, horizonEnd), "passenger overlap includes a movement fully inside the horizon");
  check(intervalsOverlap(passengerMovements[2].entryTime, passengerMovements[2].exitTime, horizonStart, horizonEnd), "passenger overlap includes a movement exiting after the horizon");
  check(!intervalsOverlap(passengerMovements[3].entryTime, passengerMovements[3].exitTime, horizonStart, horizonEnd), "passenger overlap excludes a movement touching the end boundary");
  check(!intervalsOverlap(freightMovements[3].entryTime, freightMovements[3].exitTime, horizonStart, horizonEnd), "freight overlap uses the same strict boundary rule");
  check(calculateOverlapMinutes("2098-01-01T00:50:00Z", "2098-01-01T01:20:30Z", planningStart, "2098-01-01T02:00:00Z") === 20.5, "overlap minutes use deterministic two-decimal precision");
  const directImpact = calculateWindowImpact(validCandidate, passengerMovements, freightMovements);
  check(directImpact.passengerTrainsAffected === 2 && directImpact.freightTrainsAffected === 2 && directImpact.totalTrainsAffected === 4 && directImpact.affectedTrainMinutes === 70, "traffic impact calculates authoritative passenger, freight, total, and train-minute values");
  const breakpointStarts = generateLowestImpactWindows({
    planningStart: horizonStart,
    planningEnd: horizonEnd,
    blockDurationMin: 60,
    passengerMovements,
    freightMovements,
    limit: 100,
  }).map(({ startTime }) => startTime.toISOString());
  check(
    breakpointStarts.includes("2098-01-01T01:30:00.000Z") &&
      breakpointStarts.includes("2098-01-01T01:50:00.000Z"),
    "candidate search evaluates occupancy-slope breakpoints before deterministic ranking",
  );

  const baseInput = {
    sectionId: section.id,
    blockDurationMin: 60,
    planningStart,
    planningEnd,
  };
  await expectStatus(401, "/api/v1/corridor/windows", { method: "POST", body: baseInput });
  await expectStatus(403, "/api/v1/corridor/windows", { method: "POST", cookie: departmentCookie, body: baseInput });
  await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, sectionId: undefined } });
  await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, sectionId: "abc" } });
  await expectStatus(404, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, sectionId: 2147483647 } });
  await expectStatus(403, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, sectionId: outsideSection.id } });
  for (const duration of [0, -1, 1.5]) {
    await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, blockDurationMin: duration } });
  }
  await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, planningStart: "not-a-date" } });
  await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, planningEnd: "03:00" } });
  await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, planningStart: planningEnd } });
  await expectStatus(400, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, blockDurationMin: 121 } });

  upstreamMode = "scoreOnly";
  upstreamOverrides = {};
  let response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  const controllerAnalysisId = response.body.data.analysisId;
  check(response.body.data.status === "SUCCEEDED" && response.body.data.modelVersion === "corridor-v1" && response.body.data.candidateWindows.length >= 1, "controller receives persisted deterministic candidates from the current score-only model");
  const received = receivedBodies.at(-1);
  check(received.passCount === 3 && received.freightCount === 3 && received.avgPassOcc === 30 && received.avgFreightOcc === 40, "strict horizon query and aggregate occupancy reach the AI contract");
  check(received.lengthKm === 10 && received.blockDurationMin === 60, "backend sends the remaining required Model 3 features");
  check(!Object.hasOwn(received, "totalTrains") && !Object.hasOwn(received, "totalOcc") && !Object.hasOwn(received, "dailyOcc") && !Object.hasOwn(received, "density"), "FastAPI retains ownership of its documented optional aggregate derivations");
  check(!Object.hasOwn(received, "passengerMovements") && !Object.hasOwn(received, "freightMovements"), "backend uses the actual aggregate Model 3 contract rather than fabricated movement arrays");
  let stored = await latestAnalysis(section.id);
  check(stored.status === "SUCCEEDED" && stored.candidateWindows.length === response.body.data.candidateWindows.length && stored.modelVersion === "corridor-v1", "analysis and candidate rows persist with model version history");
  check(stored.inputSnapshot.passengerMovementCount === 3 && stored.inputSnapshot.freightMovementCount === 3 && !JSON.stringify(stored.inputSnapshot).includes(`${prefix}PASS_TRAIN`), "inputSnapshot is compact and excludes complete train records");

  upstreamOverrides = { candidateWindows: [validCandidate] };
  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.data.candidateWindows.length === 1 && response.body.data.candidateWindows[0].passengerTrainsAffected === 2 && response.body.data.candidateWindows[0].freightTrainsAffected === 2 && response.body.data.candidateWindows[0].affectedTrainMinutes === 70, "one AI candidate is validated and enriched with deterministic traffic impact");

  upstreamOverrides = {
    recommendedStart: validCandidate.startTime,
    recommendedEnd: validCandidate.endTime,
    availabilityScore: 91,
    trafficLoadScore: -5,
  };
  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.data.candidateWindows.length === 1 && response.body.data.candidateWindows[0].availabilityScore === 91 && response.body.data.candidateWindows[0].trafficLoadScore === -5, "single recommendedStart/recommendedEnd output is normalized without inventing a trafficLoadScore range");

  const fiveCandidates = Array.from({ length: 5 }, (_, index) => ({
    startTime: new Date(Date.parse(planningStart) + index * 5 * 60000).toISOString(),
    endTime: new Date(Date.parse(planningStart) + (60 + index * 5) * 60000).toISOString(),
    availabilityScore: 90 - index,
  }));
  upstreamOverrides = { candidateWindows: fiveCandidates };
  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.data.candidateWindows.length === 5, "five future-model candidates work without controller, schema, or API redesign");

  upstreamOverrides = {
    candidateWindows: [
      validCandidate,
      { startTime: planningStart, endTime: "2098-01-01T01:30:00.000Z" },
    ],
  };
  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.data.candidateWindows.length === 1 && response.body.data.warnings.some((warning) => warning.includes("invalid and ignored")), "invalid candidates are filtered with a warning when another candidate remains valid");

  const invalidCases = [
    ["missing model version", { model_version: undefined, candidateWindows: [validCandidate] }],
    ["wrong model envelope", { model_name: "other_model" }],
    ["overall availability below zero", { corridorAvailabilityScore: -1 }],
    ["overall availability above one hundred", { corridorAvailabilityScore: 101 }],
    ["availability below zero", { candidateWindows: [{ ...validCandidate, availabilityScore: -1 }] }],
    ["availability above one hundred", { candidateWindows: [{ ...validCandidate, availabilityScore: 101 }] }],
    ["malformed time", { candidateWindows: [{ ...validCandidate, startTime: "bad" }] }],
    ["start not before end", { candidateWindows: [{ ...validCandidate, startTime: validCandidate.endTime }] }],
    ["candidate before horizon", { candidateWindows: [{ ...validCandidate, startTime: "2098-01-01T00:30:00.000Z" }] }],
    ["candidate after horizon", { candidateWindows: [{ ...validCandidate, endTime: "2098-01-01T03:30:00.000Z" }] }],
    ["candidate shorter than duration", { candidateWindows: [{ ...validCandidate, endTime: "2098-01-01T01:59:00.000Z" }] }],
  ];
  for (const [label, overrides] of invalidCases) {
    upstreamOverrides = overrides;
    response = await expectStatus(502, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
    check(response.body.code === "AI_BAD_RESPONSE", `${label} is normalized as AI_BAD_RESPONSE`);
    stored = await latestAnalysis(section.id);
    check(stored.status === "FAILED" && stored.errorCode === "AI_BAD_RESPONSE" && stored.candidateWindows.length === 0, `${label} persists a FAILED analysis without malformed candidates`);
  }

  upstreamOverrides = { candidateWindows: [validCandidate], model_version: "corridor-v2" };
  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.data.modelVersion === "corridor-v2", "replacement model version creates a separate successful analysis");
  const versionRows = await prisma.corridorAnalysis.findMany({ where: { sectionId: section.id, status: "SUCCEEDED", modelVersion: { in: ["corridor-v1", "corridor-v2"] } } });
  check(versionRows.some(({ modelVersion }) => modelVersion === "corridor-v1") && versionRows.some(({ modelVersion }) => modelVersion === "corridor-v2"), "corridor-v1 history remains after corridor-v2 analysis");

  upstreamOverrides = {};
  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: { ...baseInput, sectionId: noTrafficSection.id } });
  check(response.body.data.trafficMetrics.totalTrainCount === 0 && response.body.data.warnings.includes("NO_TRAFFIC_DATA") && response.body.data.candidateWindows.length >= 1, "zero traffic is accepted with empty aggregates and NO_TRAFFIC_DATA warning");

  response = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: adminCookie, body: { ...baseInput, sectionId: outsideSection.id } });
  const outsideAnalysisId = response.body.data.analysisId;
  check(response.body.data.section.id === outsideSection.id, "Admin can generate an analysis outside the Controller division");
  await expectStatus(403, `/api/v1/corridor/analyses/${outsideAnalysisId}`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/corridor/analyses/${outsideAnalysisId}`, { cookie: adminCookie });

  const callsBeforeGet = aiCallCount;
  response = await expectStatus(200, `/api/v1/corridor/analyses/${controllerAnalysisId}`, { cookie: controllerCookie });
  check(aiCallCount === callsBeforeGet && response.body.data.analysisId === controllerAnalysisId, "GET stored analysis returns persisted candidates without rerunning FastAPI");
  await expectStatus(401, `/api/v1/corridor/analyses/${controllerAnalysisId}`);
  await expectStatus(400, "/api/v1/corridor/analyses/not-an-id", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/corridor/analyses/2147483647", { cookie: controllerCookie });

  const closedServer = http.createServer();
  const closedPort = await listen(closedServer);
  await close(closedServer);
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${closedPort}`;
  response = await expectStatus(503, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.code === "AI_SERVICE_UNAVAILABLE" && !JSON.stringify(response.body).includes("ECONNREFUSED"), "offline AI returns a safe corridor-specific unavailable error");
  stored = await latestAnalysis(section.id);
  check(stored.status === "FAILED" && stored.errorCode === "AI_SERVICE_UNAVAILABLE", "offline AI persists FAILED analysis state");
  await expectStatus(200, "/api/v1/health");

  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "50";
  upstreamMode = "timeout";
  upstreamOverrides = {};
  response = await expectStatus(504, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
  check(response.body.code === "AI_TIMEOUT", "slow corridor AI is normalized to AI_TIMEOUT");
  stored = await latestAnalysis(section.id);
  check(stored.status === "FAILED" && stored.errorCode === "AI_TIMEOUT", "timeout persists FAILED analysis state");
  await expectStatus(200, "/api/v1/health");

  check(
    (await prisma.corridorAnalysis.count({
      where: { sectionId: { in: sectionIds }, status: "RUNNING" },
    })) === 0,
    "all known outcomes leave no permanently RUNNING analyses",
  );

  const maintenanceAfter = await prisma.maintenanceTask.findMany({
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });
  check(JSON.stringify(maintenanceAfter) === JSON.stringify(maintenanceBefore), "corridor analysis never changes MaintenanceTask status or rows");

  if (process.env.STAGE12_REAL_AI_URL) {
    process.env.AI_SERVICE_URL = process.env.STAGE12_REAL_AI_URL;
    process.env.AI_REQUEST_TIMEOUT_MS = "10000";
    upstreamMode = "scoreOnly";
    const realResponse = await expectStatus(201, "/api/v1/corridor/windows", { method: "POST", cookie: controllerCookie, body: baseInput });
    check(realResponse.body.data.status === "SUCCEEDED" && realResponse.body.data.modelVersion === "corridor-v1" && realResponse.body.data.corridorAvailabilityScore >= 0 && realResponse.body.data.corridorAvailabilityScore <= 100, "real Model 3 succeeds through backend persistence and deterministic candidate generation");
  }

  console.log(`Stage 12 verification passed (${checks} checks).`);
} finally {
  restoreEnvironment("AI_SERVICE_URL", originalEnvironment.AI_SERVICE_URL);
  restoreEnvironment(
    "AI_REQUEST_TIMEOUT_MS",
    originalEnvironment.AI_REQUEST_TIMEOUT_MS,
  );
  await Promise.all([close(backendServer), close(upstreamServer)]);
  if (sectionIds.length) {
    await prisma.corridorAnalysis.deleteMany({
      where: { sectionId: { in: sectionIds } },
    });
  }
  if (movementIds.length) {
    await prisma.trainMovement.deleteMany({ where: { id: { in: movementIds } } });
  }
  if (forecastIds.length) {
    await prisma.freightForecast.deleteMany({ where: { id: { in: forecastIds } } });
  }
  if (sectionIds.length) {
    await prisma.section.deleteMany({ where: { id: { in: sectionIds } } });
  }
  if (stationIds.length) {
    await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  }
  await prisma.$disconnect();
}
