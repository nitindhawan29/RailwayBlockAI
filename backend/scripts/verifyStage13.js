import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { validateResourceMatchingResponse } from "../src/services/ai/resourceMatchingService.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 13 verification",
  );
}

const prefix = `S13TEST_${Date.now()}_`;
const stationIds = [];
const sectionIds = [];
const assetIds = [];
const taskDatabaseIds = [];
const resourceIds = [];
const corridorAnalysisIds = [];
let backendServer;
let upstreamServer;
let baseUrl;
let checks = 0;
let aiCallCount = 0;
let upstreamMode = "default";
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

const compatiblePairs = (body) => {
  const pairs = [];
  body.requirements.forEach((requirement, requirementIndex) => {
    body.candidateResources
      .filter(
        (resource) =>
          resource.resourceType === requirement.resourceType &&
          (resource.department === requirement.department ||
            resource.department === null),
      )
      .forEach((resource) =>
        pairs.push({ requirementIndex, resourceId: resource.resourceId }),
      );
  });
  return pairs;
};

const upstream = http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/resources/match") {
    return json(res, 404, { detail: "not found" });
  }
  aiCallCount += 1;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  receivedBodies.push(body);

  if (upstreamMode === "timeout") {
    return setTimeout(() => {
      if (!res.destroyed) json(res, 200, { success: true });
    }, 250);
  }
  if (upstreamMode === "http500") {
    return json(res, 500, { detail: "private traceback" });
  }

  const pairs = compatiblePairs(body);
  const matches = pairs.map((pair, index) => ({
    ...pair,
    availabilityProbability: Math.max(0.1, 0.9 - index * 0.05),
    predictionClass: index === 0 ? "NOT_AVAILABLE" : "AVAILABLE",
  }));
  const response = {
    success: true,
    matches,
    unscoredResources: [],
    modelVersion: "resource-v1",
  };

  if (upstreamMode === "unsupported" && matches.length) {
    response.unscoredResources = [
      {
        requirementIndex: matches[0].requirementIndex,
        resourceId: matches[0].resourceId,
        reasonCode: "MODEL_INPUT_UNSUPPORTED",
      },
    ];
    response.matches = matches.slice(1);
  } else if (upstreamMode === "missingMatches") {
    delete response.matches;
  } else if (upstreamMode === "missingModel") {
    delete response.modelVersion;
  } else if (upstreamMode === "unknown" && matches.length) {
    response.matches[0].resourceId = `${prefix}UNKNOWN`;
  } else if (upstreamMode === "probability" && matches.length) {
    response.matches[0].availabilityProbability = 1.1;
  } else if (upstreamMode === "class" && matches.length) {
    response.matches[0].predictionClass = "MAYBE";
  } else if (upstreamMode === "duplicate" && matches.length) {
    response.matches.push({ ...matches[0] });
  }
  return json(res, 200, response);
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

const createSection = async (fromStationId, toStationId, suffix) => {
  const section = await prisma.section.create({
    data: {
      externalId: `${prefix}SEC_${suffix}`,
      name: `${prefix}Section ${suffix}`,
      fromStationId,
      toStationId,
      distanceKm: 10,
    },
  });
  sectionIds.push(section.id);
  return section;
};
const createAsset = async (sectionId, department, suffix) => {
  const asset = await prisma.asset.create({
    data: {
      assetId: `${prefix}ASSET_${suffix}`,
      name: `${prefix}Asset ${suffix}`,
      department,
      assetType: "TEST",
      sectionId,
      condition: "FAIR",
      sourceSystem: "SYNTHETIC",
    },
  });
  assetIds.push(asset.id);
  return asset;
};
const createTask = async ({
  asset,
  suffix,
  status = "VALIDATED",
  requestedCrewSize = null,
  machineRequired = null,
  towerWagonRequired = false,
  powerBlockRequired = false,
  disconnectionRequired = false,
}) => {
  const task = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK_${suffix}`,
      assetId: asset.id,
      sectionId: asset.sectionId,
      department: asset.department,
      workType: "Stage 13 verification",
      defectSeverity: "HIGH",
      dueDate: new Date("2098-01-03T00:00:00Z"),
      earliestStart: new Date("2098-01-01T00:00:00Z"),
      latestFinish: new Date("2098-01-02T00:00:00Z"),
      requestedDurationMin: 60,
      requestedCrewSize,
      machineRequired,
      towerWagonRequired,
      powerBlockRequired,
      disconnectionRequired,
      status,
      sourceSystem: "SYNTHETIC",
      ...(status === "VALIDATED" && { validatedAt: new Date() }),
    },
  });
  taskDatabaseIds.push(task.id);
  return task;
};
const createWindow = async (sectionId, suffix) => {
  const corridor = await prisma.corridorAnalysis.create({
    data: {
      sectionId,
      blockDurationMin: 60,
      planningStart: new Date("2098-01-01T00:00:00Z"),
      planningEnd: new Date("2098-01-01T04:00:00Z"),
      status: "SUCCEEDED",
      corridorAvailabilityScore: 90,
      modelVersion: "corridor-v1",
      inputSnapshot: { fixture: suffix },
    },
  });
  corridorAnalysisIds.push(corridor.id);
  return prisma.corridorCandidateWindow.create({
    data: {
      corridorAnalysisId: corridor.id,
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
};
const createResource = async ({
  baseStationId,
  suffix,
  resourceType,
  department = "ENGINEERING",
  capacity = 1,
  status = "AVAILABLE",
  isActive = true,
  availableFrom = "2098-01-01T01:00:00Z",
  availableTo = "2098-01-01T02:00:00Z",
  currentStationId = baseStationId,
}) => {
  const resource = await prisma.resource.create({
    data: {
      resourceId: `${prefix}RES_${suffix}`,
      name: `${prefix}Resource ${suffix}`,
      resourceType,
      department,
      baseStationId,
      currentStationId,
      skills: ["TEST_SKILL"],
      capacity,
      status,
      isActive,
      source: "SYNTHETIC",
      availability: {
        create: {
          availableFrom: new Date(availableFrom),
          availableTo: new Date(availableTo),
        },
      },
    },
  });
  resourceIds.push(resource.id);
  return resource;
};
const latestAnalysis = (sectionId) =>
  prisma.resourceMatchAnalysis.findFirst({
    where: { sectionId },
    include: { candidates: true },
    orderBy: { id: "desc" },
  });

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
  const tasksBefore = await prisma.maintenanceTask.findMany({
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });

  const stations = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}BPA`, name: "Bhopal A", division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}BPB`, name: "Bhopal B", division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}BPC`, name: "Bhopal C", division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}DLA`, name: "Delhi A", division: "Delhi", zone: "NR" } }),
    prisma.station.create({ data: { code: `${prefix}DLB`, name: "Delhi B", division: "Delhi", zone: "NR" } }),
  ]);
  stationIds.push(...stations.map(({ id }) => id));
  const section = await createSection(stations[0].id, stations[1].id, "MAIN");
  const sameDivisionSection = await createSection(stations[1].id, stations[2].id, "OTHER");
  const outsideSection = await createSection(stations[3].id, stations[4].id, "OUTSIDE");
  const asset = await createAsset(section.id, "ENGINEERING", "MAIN");
  const stAsset = await createAsset(section.id, "ST", "ST");
  const otherAsset = await createAsset(sameDivisionSection.id, "ENGINEERING", "OTHER");
  const outsideAsset = await createAsset(outsideSection.id, "ENGINEERING", "OUTSIDE");
  const task = await createTask({ asset, suffix: "MAIN", requestedCrewSize: 4, machineRequired: "TAMPING_MACHINE", towerWagonRequired: true, powerBlockRequired: true, disconnectionRequired: true });
  const pendingTask = await createTask({ asset, suffix: "PENDING", status: "PENDING", requestedCrewSize: 1 });
  const noResourceTask = await createTask({ asset: stAsset, suffix: "NO_RESOURCE", machineRequired: "BCM" });
  const noRequirementTask = await createTask({ asset, suffix: "NO_REQUIREMENT", machineRequired: "NONE", powerBlockRequired: true, disconnectionRequired: true });
  const secondTask = await createTask({ asset, suffix: "SECOND", requestedCrewSize: 2 });
  const otherTask = await createTask({ asset: otherAsset, suffix: "OTHER", requestedCrewSize: 1 });
  const outsideTask = await createTask({ asset: outsideAsset, suffix: "OUTSIDE", requestedCrewSize: 1 });
  const unknownMachineTask = await createTask({ asset, suffix: "UNKNOWN_MACHINE", machineRequired: "CRANE" });
  const window = await createWindow(section.id, "MAIN");
  const otherWindow = await createWindow(sameDivisionSection.id, "OTHER");
  const outsideWindow = await createWindow(outsideSection.id, "OUTSIDE");

  const eligibleCrew = await createResource({ baseStationId: stations[0].id, suffix: "CREW_OK", resourceType: "MAINTENANCE_CREW", capacity: 4 });
  await createResource({ baseStationId: stations[0].id, suffix: "CREW_LOW", resourceType: "MAINTENANCE_CREW", capacity: 3 });
  await createResource({ baseStationId: stations[0].id, suffix: "CREW_INACTIVE", resourceType: "MAINTENANCE_CREW", capacity: 8, isActive: false });
  await createResource({ baseStationId: stations[0].id, suffix: "CREW_OOS", resourceType: "MAINTENANCE_CREW", capacity: 8, status: "OUT_OF_SERVICE" });
  await createResource({ baseStationId: stations[0].id, suffix: "CREW_PARTIAL", resourceType: "MAINTENANCE_CREW", capacity: 8, availableFrom: "2098-01-01T01:15:00Z" });
  await createResource({ baseStationId: stations[0].id, suffix: "CREW_WRONG_DEPT", resourceType: "MAINTENANCE_CREW", department: "TRD", capacity: 8 });
  await createResource({ baseStationId: stations[3].id, suffix: "CREW_OUTSIDE_SCOPE", resourceType: "MAINTENANCE_CREW", department: null, capacity: 8 });
  const machine = await createResource({ baseStationId: stations[0].id, suffix: "MACHINE_OK", resourceType: "TAMPING_MACHINE", department: null });

  const input = { taskIds: [task.taskId], corridorCandidateWindowId: window.id };
  await expectStatus(401, "/api/v1/resource-matching/analyze", { method: "POST", body: input });
  await expectStatus(403, "/api/v1/resource-matching/analyze", { method: "POST", cookie: departmentCookie, body: input });
  await expectStatus(400, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(400, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [] } });
  await expectStatus(400, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [task.taskId, task.taskId] } });
  await expectStatus(400, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, corridorCandidateWindowId: "bad" } });
  await expectStatus(404, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [`${prefix}MISSING`] } });
  await expectStatus(404, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, corridorCandidateWindowId: 2147483647 } });
  await expectStatus(409, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [pendingTask.taskId] } });
  await expectStatus(409, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [task.taskId, otherTask.taskId] } });
  await expectStatus(409, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId], corridorCandidateWindowId: otherWindow.id } });
  await expectStatus(422, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [unknownMachineTask.taskId] } });
  await expectStatus(403, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { taskIds: [outsideTask.taskId], corridorCandidateWindowId: outsideWindow.id } });

  upstreamMode = "default";
  let response = await expectStatus(201, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: input });
  check(response.body.data.status === "PARTIAL" && response.body.data.allRequirementsSatisfied === false, "missing tower wagon produces a deterministic PARTIAL result");
  check(response.body.data.requirements.length === 3 && response.body.data.requirements[0].minimumCapacity === 4, "task fields map to independent crew, machine, and tower requirements");
  check(!response.body.data.requirements.some((requirement) => ["POWER_BLOCK", "DISCONNECTION"].includes(requirement.resourceType)), "power block and disconnection flags do not become Resources");
  const partialCandidates = response.body.data.candidates;
  check(partialCandidates.find((candidate) => candidate.resource.resourceId.endsWith("CREW_OK")).eligibleByRules, "exact interval coverage and crew capacity are hard-eligible");
  check(partialCandidates.find((candidate) => candidate.resource.resourceId.endsWith("CREW_LOW")).reasons.includes("INSUFFICIENT_CAPACITY"), "insufficient crew capacity is hard-ineligible");
  check(partialCandidates.find((candidate) => candidate.resource.resourceId.endsWith("CREW_INACTIVE")).reasons.includes("RESOURCE_INACTIVE"), "inactive resource is hard-ineligible");
  check(partialCandidates.find((candidate) => candidate.resource.resourceId.endsWith("CREW_OOS")).reasons.includes("OUT_OF_SERVICE"), "OUT_OF_SERVICE resource is hard-ineligible");
  check(partialCandidates.find((candidate) => candidate.resource.resourceId.endsWith("CREW_PARTIAL")).reasons.includes("AVAILABILITY_NOT_COVERED"), "partial interval coverage is hard-ineligible");
  check(!partialCandidates.some((candidate) => candidate.resource.resourceId.endsWith("CREW_WRONG_DEPT")), "wrong department resource is excluded from the requirement candidate set");
  check(!partialCandidates.some((candidate) => candidate.resource.resourceId.endsWith("CREW_OUTSIDE_SCOPE")), "Controller resource scope excludes another division");
  const submitted = receivedBodies.at(-1);
  check(submitted.section.sectionId === section.id && submitted.requiredStart === "2098-01-01T01:00:00.000Z" && submitted.requiredEnd === "2098-01-01T02:00:00.000Z", "canonical section and candidate-window interval reach FastAPI");
  check(submitted.candidateResources.length === 2 && submitted.candidateResources.some((resource) => resource.resourceId === eligibleCrew.resourceId) && submitted.candidateResources.some((resource) => resource.resourceId === machine.resourceId), "only hard-eligible resources reach FastAPI");
  check(response.body.data.allRequirementsSatisfied === false && partialCandidates.find((candidate) => candidate.resource.resourceId === eligibleCrew.resourceId).predictionClass === "NOT_AVAILABLE", "AI NOT_AVAILABLE remains advisory and does not alter hard-rule satisfaction");

  const callsBeforeNoResource = aiCallCount;
  response = await expectStatus(201, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { taskIds: [noResourceTask.taskId], corridorCandidateWindowId: window.id } });
  check(response.body.data.status === "PARTIAL" && response.body.data.warnings.includes("NO_ELIGIBLE_RESOURCES"), "no available Resource is a valid PARTIAL business result");
  check(aiCallCount === callsBeforeNoResource, "no-resource result does not make an empty AI request");

  const callsBeforeNoRequirement = aiCallCount;
  response = await expectStatus(201, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { taskIds: [noRequirementTask.taskId], corridorCandidateWindowId: window.id } });
  check(response.body.data.status === "SUCCEEDED" && response.body.data.requirements.length === 0 && response.body.data.warnings.includes("NO_RESOURCE_REQUIREMENTS"), "NONE machine and non-resource flags produce a successful empty requirement set");
  check(aiCallCount === callsBeforeNoRequirement, "empty requirement set does not call AI");

  await createResource({ baseStationId: stations[0].id, suffix: "TOWER_OK", resourceType: "TOWER_WAGON", department: "ENGINEERING" });
  upstreamMode = "unsupported";
  response = await expectStatus(201, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: input });
  const successfulAnalysisId = response.body.data.analysisId;
  check(response.body.data.status === "SUCCEEDED" && response.body.data.allRequirementsSatisfied === true, "all hard requirements satisfied produces SUCCEEDED");
  const unscored = response.body.data.candidates.find((candidate) => candidate.reasons.includes("MODEL_INPUT_UNSUPPORTED"));
  check(unscored?.eligibleByRules === true && unscored.availabilityProbability === null && unscored.predictionClass === null, "MODEL_INPUT_UNSUPPORTED preserves hard eligibility with null AI fields");
  check(response.body.data.modelVersion === "resource-v1" && response.body.data.warnings.includes("MODEL_INPUT_UNSUPPORTED"), "model version and unsupported warning are exposed");
  const persisted = await prisma.resourceMatchAnalysis.findUnique({ where: { id: successfulAnalysisId }, include: { candidates: true } });
  check(persisted.status === "SUCCEEDED" && persisted.candidates.some((candidate) => candidate.eligibleByRules && candidate.reasons.includes("MODEL_INPUT_UNSUPPORTED")), "analysis, candidates, hard eligibility, and unscored reason persist");

  upstreamMode = "default";
  response = await expectStatus(201, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId, secondTask.taskId], corridorCandidateWindowId: window.id } });
  check(response.body.data.requirements.length === 4 && response.body.data.requirements.filter((requirement) => requirement.resourceType === "MAINTENANCE_CREW").length === 2, "multiple tasks preserve independent explicit requirements without crew aggregation");

  const callsBeforeGet = aiCallCount;
  response = await expectStatus(200, `/api/v1/resource-matching/analyses/${successfulAnalysisId}`, { cookie: controllerCookie });
  check(aiCallCount === callsBeforeGet && response.body.data.analysisId === successfulAnalysisId, "GET returns stored analysis without rerunning AI");
  await expectStatus(401, `/api/v1/resource-matching/analyses/${successfulAnalysisId}`);
  await expectStatus(403, `/api/v1/resource-matching/analyses/${successfulAnalysisId}`, { cookie: departmentCookie });
  await expectStatus(400, "/api/v1/resource-matching/analyses/bad", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/resource-matching/analyses/2147483647", { cookie: controllerCookie });

  response = await expectStatus(201, "/api/v1/resource-matching/analyze", { method: "POST", cookie: adminCookie, body: { taskIds: [outsideTask.taskId], corridorCandidateWindowId: outsideWindow.id } });
  const outsideAnalysisId = response.body.data.analysisId;
  check(response.body.data.section.id === outsideSection.id, "Admin can analyze a Section outside Controller scope");
  await expectStatus(403, `/api/v1/resource-matching/analyses/${outsideAnalysisId}`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/resource-matching/analyses/${outsideAnalysisId}`, { cookie: adminCookie });

  for (const mode of ["missingMatches", "missingModel", "unknown", "probability", "class", "duplicate"]) {
    upstreamMode = mode;
    response = await expectStatus(502, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: input });
    check(response.body.code === "AI_BAD_RESPONSE", `${mode} AI response is normalized to AI_BAD_RESPONSE`);
    const failed = await latestAnalysis(section.id);
    check(failed.status === "FAILED" && failed.errorCode === "AI_BAD_RESPONSE" && failed.candidates.length === 0, `${mode} persists FAILED without untrusted candidates`);
  }

  const directContext = {
    requirementCount: 1,
    submittedResourceIds: new Set([eligibleCrew.resourceId]),
  };
  let directRejected = false;
  try {
    validateResourceMatchingResponse({ success: true, matches: [], unscoredResources: [{ requirementIndex: 0, resourceId: eligibleCrew.resourceId, reasonCode: "OTHER" }], modelVersion: "resource-v1" }, directContext);
  } catch (error) {
    directRejected = error.code === "AI_BAD_RESPONSE";
  }
  check(directRejected, "unrecognized unscored reason code is rejected");

  const closedServer = http.createServer();
  const closedPort = await listen(closedServer);
  await close(closedServer);
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${closedPort}`;
  response = await expectStatus(503, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: input });
  check(response.body.code === "AI_SERVICE_UNAVAILABLE" && !JSON.stringify(response.body).includes("ECONNREFUSED"), "offline AI returns a safe controlled error");
  check((await latestAnalysis(section.id)).status === "FAILED" && (await latestAnalysis(section.id)).errorCode === "AI_SERVICE_UNAVAILABLE", "offline AI persists FAILED state");

  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "50";
  upstreamMode = "timeout";
  response = await expectStatus(504, "/api/v1/resource-matching/analyze", { method: "POST", cookie: controllerCookie, body: input });
  check(response.body.code === "AI_TIMEOUT", "AI timeout returns controlled AI_TIMEOUT");
  check((await latestAnalysis(section.id)).status === "FAILED" && (await latestAnalysis(section.id)).errorCode === "AI_TIMEOUT", "AI timeout persists FAILED state");
  check((await prisma.resourceMatchAnalysis.count({ where: { sectionId: { in: sectionIds }, status: "RUNNING" } })) === 0, "all outcomes leave no permanently RUNNING analyses");

  const createdTaskStates = await prisma.maintenanceTask.findMany({
    where: { id: { in: taskDatabaseIds } },
    select: { status: true },
  });
  check(createdTaskStates.filter(({ status }) => status === "PENDING").length === 1 && createdTaskStates.filter(({ status }) => status === "VALIDATED").length === createdTaskStates.length - 1, "resource matching never changes MaintenanceTask status");
  const priorTaskStates = await prisma.maintenanceTask.findMany({
    where: { id: { in: tasksBefore.map(({ id }) => id) } },
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });
  check(JSON.stringify(priorTaskStates) === JSON.stringify(tasksBefore), "pre-existing MaintenanceTasks remain unchanged");

  console.log(`Stage 13 verification passed (${checks} checks).`);
} finally {
  restoreEnvironment("AI_SERVICE_URL", originalEnvironment.AI_SERVICE_URL);
  restoreEnvironment("AI_REQUEST_TIMEOUT_MS", originalEnvironment.AI_REQUEST_TIMEOUT_MS);
  await Promise.all([close(backendServer), close(upstreamServer)]);
  if (sectionIds.length) {
    await prisma.resourceMatchAnalysis.deleteMany({ where: { sectionId: { in: sectionIds } } });
  }
  if (resourceIds.length) {
    await prisma.resourceAvailability.deleteMany({ where: { resourceId: { in: resourceIds } } });
    await prisma.resource.deleteMany({ where: { id: { in: resourceIds } } });
  }
  if (taskDatabaseIds.length) {
    await prisma.maintenanceTask.deleteMany({ where: { id: { in: taskDatabaseIds } } });
  }
  if (assetIds.length) await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  if (corridorAnalysisIds.length) {
    await prisma.corridorAnalysis.deleteMany({ where: { id: { in: corridorAnalysisIds } } });
  }
  if (sectionIds.length) await prisma.section.deleteMany({ where: { id: { in: sectionIds } } });
  if (stationIds.length) await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  await prisma.$disconnect();
}
