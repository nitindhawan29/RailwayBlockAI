import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { validateDurationResponse } from "../src/services/ai/durationService.js";
import { validateOverrunResponse } from "../src/services/ai/overrunService.js";
import { BLOCK_MODEL_CONTRACT } from "../src/services/blockAnalysis/blockFeatureBuilder.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 14 verification",
  );
}

const prefix = `S14TEST_${Date.now()}_`;
const stationIds = [];
const sectionIds = [];
const assetIds = [];
const taskIds = [];
const corridorAnalysisIds = [];
const resourceMatchAnalysisIds = [];
const historicalBlockIds = [];
let backendServer;
let upstreamServer;
let baseUrl;
let checks = 0;
let durationMode = "default";
let overrunMode = "default";
let durationValue = 60;
let overrunValue = 0.18;
let durationVersion = "duration-v1";
let overrunVersion = "overrun-v1";
let durationCalls = 0;
let overrunCalls = 0;
const durationBodies = [];
const overrunBodies = [];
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
const readJson = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const durationResponse = () => {
  const body = {
    status: "success",
    model_name: "duration_model",
    model_version: durationVersion,
    predictedDurationMin: durationValue,
  };
  if (durationMode === "zero") body.predictedDurationMin = 0;
  if (durationMode === "negative") body.predictedDurationMin = -1;
  if (durationMode === "string") body.predictedDurationMin = "60";
  if (durationMode === "missingPrediction") delete body.predictedDurationMin;
  if (durationMode === "missingVersion") delete body.model_version;
  if (durationMode === "drivers") body.drivers = [{ feature: "crew_size", contribution: -2.5 }];
  if (durationMode === "badDrivers") body.drivers = ["private"];
  return body;
};

const overrunResponse = () => {
  const body = {
    status: "success",
    model_name: "overrun_model",
    model_version: overrunVersion,
    overrunProbability: overrunValue,
    riskClass: "LOW",
  };
  if (overrunMode === "negative") body.overrunProbability = -0.01;
  if (overrunMode === "aboveOne") body.overrunProbability = 1.01;
  if (overrunMode === "invalidClass") body.riskClass = "CRITICAL";
  if (overrunMode === "missingVersion") delete body.model_version;
  if (overrunMode === "reasons") body.reasons = [{ feature: "time_of_day", contribution: 0.1 }];
  if (overrunMode === "badReasons") body.reasons = [{ feature: "time_of_day" }];
  return body;
};

const upstream = http.createServer(async (req, res) => {
  if (req.method !== "POST") return json(res, 404, { detail: "not found" });
  if (req.url === "/predict/model-5") {
    durationCalls += 1;
    durationBodies.push(await readJson(req));
    if (durationMode === "timeout") {
      return setTimeout(() => {
        if (!res.destroyed) json(res, 200, durationResponse());
      }, 250);
    }
    if (durationMode === "http500") {
      return json(res, 500, { detail: "private duration failure" });
    }
    return json(res, 200, durationResponse());
  }
  if (req.url === "/predict/model-6") {
    overrunCalls += 1;
    overrunBodies.push(await readJson(req));
    if (overrunMode === "timeout") {
      return setTimeout(() => {
        if (!res.destroyed) json(res, 200, overrunResponse());
      }, 250);
    }
    if (overrunMode === "http500") {
      return json(res, 500, { detail: "private overrun failure" });
    }
    return json(res, 200, overrunResponse());
  }
  return json(res, 404, { detail: "not found" });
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
      distanceKm: suffix === "MAIN" ? 17.6 : 10,
    },
  });
  sectionIds.push(section.id);
  return section;
};
const createAsset = async (sectionId, department, suffix, condition = "FAIR") => {
  const asset = await prisma.asset.create({
    data: {
      assetId: `${prefix}ASSET_${suffix}`,
      name: `${prefix}Asset ${suffix}`,
      department,
      assetType: "TEST",
      sectionId,
      condition,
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
  requestedDurationMin = 60,
  requestedCrewSize = 8,
}) => {
  const task = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK_${suffix}`,
      assetId: asset.id,
      sectionId: asset.sectionId,
      department: asset.department,
      workType: "Stage 14 verification",
      defectSeverity: "HIGH",
      dueDate: new Date("2098-01-03T00:00:00Z"),
      earliestStart: new Date("2098-01-01T00:00:00Z"),
      latestFinish: new Date("2098-01-02T00:00:00Z"),
      requestedDurationMin,
      requestedCrewSize,
      status,
      sourceSystem: "SYNTHETIC",
      ...(status === "VALIDATED" && { validatedAt: new Date() }),
    },
  });
  taskIds.push(task.id);
  return task;
};
const createWindow = async (sectionId, suffix, start, end) => {
  const corridor = await prisma.corridorAnalysis.create({
    data: {
      sectionId,
      blockDurationMin: 60,
      planningStart: new Date("2098-01-01T00:00:00Z"),
      planningEnd: new Date("2098-01-01T06:00:00Z"),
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
      startTime: new Date(start),
      endTime: new Date(end),
      availabilityScore: 90,
      trafficLoadScore: 10,
      passengerTrainsAffected: 0,
      freightTrainsAffected: 0,
      totalTrainsAffected: 0,
      affectedTrainMinutes: 0,
    },
  });
};
const createResourceMatch = async ({
  sectionId,
  candidate,
  tasks,
  status = "SUCCEEDED",
  requiredStart = candidate.startTime,
  requiredEnd = candidate.endTime,
}) => {
  const analysis = await prisma.resourceMatchAnalysis.create({
    data: {
      sectionId,
      corridorCandidateWindowId: candidate.id,
      requiredStart,
      requiredEnd,
      status,
      requirements: [],
      taskIdsSnapshot: tasks.map((task) => task.taskId),
      allRequirementsSatisfied: true,
      modelVersion: "resource-v1",
      inputSnapshot: { fixture: true },
    },
  });
  resourceMatchAnalysisIds.push(analysis.id);
  return analysis;
};
const latestAnalysis = (sectionId) =>
  prisma.candidateBlockAnalysis.findFirst({
    where: { sectionId },
    orderBy: { id: "desc" },
  });
const resetModels = () => {
  durationMode = "default";
  overrunMode = "default";
  durationValue = 60;
  overrunValue = 0.18;
  durationVersion = "duration-v1";
  overrunVersion = "overrun-v1";
};
const directRejects = (validator, body) => {
  try {
    validator(body);
    return false;
  } catch (error) {
    return error.code === "AI_BAD_RESPONSE";
  }
};

try {
  console.log(
    "STAGE14_AI_CONTRACT",
    JSON.stringify({
      duration: {
        endpoint: "/predict/model-5",
        required: ["department", "requestedDurationMin"],
        optional: ["previousConditionPoor", "crewSize", "numberOfTasks", "timeOfDay", "historicalProductivity", "lengthKm", "lineType", "electrified"],
        outputs: ["status", "model_name", "model_version", "predictedDurationMin"],
        modelVersion: "duration-v1",
      },
      overrun: {
        endpoint: "/predict/model-6",
        required: ["department", "requestedDurationMin"],
        optional: ["previousConditionPoor", "crewSize", "numberOfTasks", "timeOfDay", "historicalProductivity", "lengthKm", "lineType", "electrified"],
        outputs: ["status", "model_name", "model_version", "overrunProbability", "riskClass"],
        modelVersion: "overrun-v1",
        dependsOnDuration: false,
      },
    }),
  );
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
  const taskStatesBefore = await prisma.maintenanceTask.findMany({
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
  const otherSection = await createSection(stations[1].id, stations[2].id, "OTHER");
  const outsideSection = await createSection(stations[3].id, stations[4].id, "OUTSIDE");
  const asset = await createAsset(section.id, "ENGINEERING", "MAIN");
  const poorAsset = await createAsset(section.id, "ENGINEERING", "POOR", "POOR");
  const stAsset = await createAsset(section.id, "ST", "ST");
  const otherAsset = await createAsset(otherSection.id, "ENGINEERING", "OTHER");
  const outsideAsset = await createAsset(outsideSection.id, "ENGINEERING", "OUTSIDE");
  const task = await createTask({ asset, suffix: "MAIN" });
  const poorTask = await createTask({ asset: poorAsset, suffix: "POOR", requestedCrewSize: null });
  const stTask = await createTask({ asset: stAsset, suffix: "ST" });
  const secondTask = await createTask({ asset, suffix: "SECOND" });
  const otherTask = await createTask({ asset: otherAsset, suffix: "OTHER" });
  const outsideTask = await createTask({ asset: outsideAsset, suffix: "OUTSIDE" });
  const pendingTask = await createTask({ asset, suffix: "PENDING", status: "PENDING" });
  const cancelledTask = await createTask({ asset, suffix: "CANCELLED", status: "CANCELLED" });
  const longWindow = await createWindow(section.id, "LONG", "2098-01-01T01:00:00Z", "2098-01-01T02:30:00Z");
  const exactWindow = await createWindow(section.id, "EXACT", "2098-01-01T01:00:00Z", "2098-01-01T02:00:00Z");
  const shortWindow = await createWindow(section.id, "SHORT", "2098-01-01T01:00:00Z", "2098-01-01T01:45:00Z");
  const otherWindow = await createWindow(otherSection.id, "OTHER", "2098-01-01T01:00:00Z", "2098-01-01T02:00:00Z");
  const outsideWindow = await createWindow(outsideSection.id, "OUTSIDE", "2098-01-01T01:00:00Z", "2098-01-01T02:00:00Z");

  for (const [suffix, date, productivity] of [
    ["OLD", "2096-01-01T00:00:00Z", 0.66],
    ["NEW", "2097-01-01T00:00:00Z", 0.73],
  ]) {
    const block = await prisma.historicalBlock.create({
      data: {
        blockId: `${prefix}BLOCK_${suffix}`,
        department: "ENGINEERING",
        sectionId: section.id,
        requestedDurationMin: 60,
        actualDurationMin: 65,
        blockOverrun: true,
        previousConditionPoor: false,
        assetFailedWithin30Days: false,
        trainsAffected: 0,
        blockDate: new Date(date),
        historicalFeatures: { historicalProductivity: productivity },
      },
    });
    historicalBlockIds.push(block.id);
  }

  const validResourceMatch = await createResourceMatch({ sectionId: section.id, candidate: longWindow, tasks: [task] });
  const wrongSectionResourceMatch = await createResourceMatch({ sectionId: otherSection.id, candidate: otherWindow, tasks: [otherTask] });
  const wrongTimeResourceMatch = await createResourceMatch({ sectionId: section.id, candidate: longWindow, tasks: [task], requiredStart: new Date("2098-01-01T01:01:00Z") });
  const wrongTaskResourceMatch = await createResourceMatch({ sectionId: section.id, candidate: longWindow, tasks: [secondTask] });
  const failedResourceMatch = await createResourceMatch({ sectionId: section.id, candidate: longWindow, tasks: [task], status: "FAILED" });

  const input = { taskIds: [task.taskId], corridorCandidateWindowId: longWindow.id };
  await expectStatus(401, "/api/v1/block-analysis", { method: "POST", body: input });
  await expectStatus(403, "/api/v1/block-analysis", { method: "POST", cookie: departmentCookie, body: input });
  await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [] } });
  await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [task.taskId, task.taskId] } });
  await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, extra: true } });
  await expectStatus(404, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [`${prefix}MISSING`] } });
  await expectStatus(404, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, corridorCandidateWindowId: 2147483647 } });
  await expectStatus(409, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [pendingTask.taskId] } });
  await expectStatus(409, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [cancelledTask.taskId] } });
  let response = await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [task.taskId, otherTask.taskId] } });
  check(response.body.code === "TASK_SECTION_MISMATCH", "mixed-section tasks use a controlled domain error");
  response = await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId], corridorCandidateWindowId: otherWindow.id } });
  check(response.body.code === "TASK_WINDOW_SECTION_MISMATCH", "task/window Section mismatch is controlled");
  response = await expectStatus(422, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [task.taskId, secondTask.taskId] } });
  check(response.body.code === "MODEL_GROUP_CONTEXT_UNSUPPORTED", "same-department multi-task candidates are not given fabricated aggregates");
  response = await expectStatus(422, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, taskIds: [task.taskId, stTask.taskId] } });
  check(response.body.code === "MODEL_GROUP_CONTEXT_UNSUPPORTED", "cross-department v1 candidates are explicitly unsupported");
  await expectStatus(403, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [outsideTask.taskId], corridorCandidateWindowId: outsideWindow.id } });

  await expectStatus(404, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, resourceMatchAnalysisId: 2147483647 } });
  for (const resourceMatchAnalysisId of [wrongSectionResourceMatch.id, wrongTimeResourceMatch.id, wrongTaskResourceMatch.id, failedResourceMatch.id]) {
    response = await expectStatus(400, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, resourceMatchAnalysisId } });
    check(response.body.code === "RESOURCE_MATCH_CONTEXT_MISMATCH", `unrelated ResourceMatchAnalysis ${resourceMatchAnalysisId} is rejected`);
  }

  resetModels();
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { ...input, resourceMatchAnalysisId: validResourceMatch.id } });
  const firstAnalysisId = response.body.data.analysisId;
  check(response.body.data.status === "SUCCEEDED", "Controller can generate a successful analysis");
  check(response.body.data.resourceMatchAnalysis.id === validResourceMatch.id, "matching optional ResourceMatchAnalysis is retained as advisory context");
  check(response.body.data.duration.requestedDurationMin === 60 && response.body.data.duration.predictedDurationMin === 60, "requested and predicted durations are returned independently");
  check(response.body.data.duration.durationDeltaMin === 0, "duration delta is predicted minus requested");
  check(response.body.data.candidateWindow.windowDurationMin === 90 && response.body.data.duration.fitsWindow === true && response.body.data.duration.fitShortfallMin === 0, "prediction below window fits with zero shortfall");
  check(response.body.data.overrun.probability === 0.18 && response.body.data.overrun.riskClass === "LOW", "overrun probability and FastAPI class are preserved");
  check(response.body.data.duration.modelVersion === "duration-v1" && response.body.data.overrun.modelVersion === "overrun-v1", "both model versions are persisted and exposed");
  check(durationCalls === 1 && overrunCalls === 1, "independent Duration and Overrun models are each called once");
  const features = durationBodies.at(-1);
  check(JSON.stringify(features) === JSON.stringify(overrunBodies.at(-1)), "both v1 models receive the same frozen canonical feature contract");
  check(features.department === "Engineering" && features.requestedDurationMin === 60 && features.crewSize === 8, "department, requested duration, and crew size come from the task");
  check(features.numberOfTasks === 1 && features.timeOfDay === 6, "numberOfTasks and Asia/Kolkata candidate-start hour are derived by the backend");
  check(features.historicalProductivity === 0.73, "latest valid same-section/same-department historical productivity is used");
  check(features.lengthKm === 17.6 && features.lineType === "Double" && features.electrified === "Yes", "Section distance and explicit FastAPI section defaults are frozen");
  check(!Object.hasOwn(overrunBodies.at(-1), "predictedDurationMin"), "Overrun input does not depend on Duration output");
  const stored = await prisma.candidateBlockAnalysis.findUnique({ where: { id: firstAnalysisId } });
  check(stored.status === "SUCCEEDED" && stored.inputSnapshot.featureSources.historicalBlockId === historicalBlockIds.at(-1), "analysis and feature provenance snapshot persist");

  resetModels();
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [poorTask.taskId], corridorCandidateWindowId: longWindow.id } });
  const poorFeatures = durationBodies.at(-1);
  check(poorFeatures.previousConditionPoor === 1, "POOR asset condition maps to previousConditionPoor=1");
  check(poorFeatures.crewSize === BLOCK_MODEL_CONTRACT.defaults.crewSize, "missing requested crew uses the explicit FastAPI crew default");

  resetModels();
  durationValue = 50;
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId], corridorCandidateWindowId: exactWindow.id } });
  check(response.body.data.duration.predictedDurationMin === 50 && response.body.data.duration.durationDeltaMin === -10, "prediction below requested duration is accepted");
  durationValue = 70;
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId], corridorCandidateWindowId: exactWindow.id } });
  check(response.body.data.duration.predictedDurationMin === 70 && response.body.data.duration.durationDeltaMin === 10, "prediction above requested duration is accepted");
  durationValue = 60;
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId], corridorCandidateWindowId: exactWindow.id } });
  check(response.body.data.duration.fitsWindow === true && response.body.data.duration.fitShortfallMin === 0, "exact window fit is accepted");
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: { taskIds: [task.taskId], corridorCandidateWindowId: shortWindow.id } });
  check(response.body.data.duration.fitsWindow === false && response.body.data.duration.fitShortfallMin === 15, "prediction above window is successful with exact shortfall");

  for (const mode of ["zero", "negative", "string", "missingPrediction", "missingVersion", "badDrivers"]) {
    resetModels();
    durationMode = mode;
    response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: input });
    check(response.body.data.status === "PARTIAL" && response.body.data.duration === null && response.body.data.overrun !== null, `${mode} Duration response preserves successful Overrun as PARTIAL`);
    check(response.body.data.errors.duration.code === "AI_BAD_RESPONSE", `${mode} Duration response records AI_BAD_RESPONSE`);
  }
  check(directRejects(validateDurationResponse, { status: "success", model_name: "duration_model", model_version: "v", predictedDurationMin: Number.NaN }), "NaN Duration response is rejected");
  check(directRejects(validateDurationResponse, { status: "success", model_name: "duration_model", model_version: "v", predictedDurationMin: Number.POSITIVE_INFINITY }), "Infinity Duration response is rejected");
  const fractional = validateDurationResponse({ status: "success", model_name: "duration_model", model_version: "v2", predictedDurationMin: 60.6, drivers: [{ feature: "crew", contribution: 1 }] });
  check(fractional.predictedDurationMin === 61 && fractional.durationDrivers.length === 1, "fractional Duration uses documented nearest-minute rounding and valid drivers are retained");

  for (const [mode, expected] of [["default", 0], ["default", 1]]) {
    resetModels();
    overrunMode = mode;
    overrunValue = expected;
    response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: input });
    check(response.body.data.overrun.probability === expected, `Overrun probability ${expected} is accepted`);
  }
  for (const mode of ["negative", "aboveOne", "invalidClass", "missingVersion", "badReasons"]) {
    resetModels();
    overrunMode = mode;
    response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: input });
    check(response.body.data.status === "PARTIAL" && response.body.data.duration !== null && response.body.data.overrun === null, `${mode} Overrun response preserves successful Duration as PARTIAL`);
    check(response.body.data.errors.overrun.code === "AI_BAD_RESPONSE", `${mode} Overrun response records AI_BAD_RESPONSE`);
  }

  resetModels();
  durationMode = "badDrivers";
  overrunMode = "badReasons";
  response = await expectStatus(502, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: input });
  check(response.body.code === "AI_BAD_RESPONSE", "both malformed models return controlled AI_BAD_RESPONSE");
  let failed = await latestAnalysis(section.id);
  check(failed.status === "FAILED" && failed.durationErrorCode === "AI_BAD_RESPONSE" && failed.overrunErrorCode === "AI_BAD_RESPONSE", "both model failures persist model-specific FAILED evidence");

  resetModels();
  durationMode = "drivers";
  overrunMode = "reasons";
  response = await expectStatus(201, "/api/v1/block-analysis", { method: "POST", cookie: adminCookie, body: { taskIds: [outsideTask.taskId], corridorCandidateWindowId: outsideWindow.id } });
  const outsideAnalysisId = response.body.data.analysisId;
  check(response.body.data.status === "SUCCEEDED", "Admin can analyze outside Controller scope");
  check(durationBodies.at(-1).historicalProductivity === 0.8, "missing history uses only the explicit FastAPI historical-productivity default");
  check(response.body.data.duration.drivers.length === 1 && response.body.data.overrun.reasons.length === 1, "valid optional driver/reason arrays persist");
  await expectStatus(403, `/api/v1/block-analysis/${outsideAnalysisId}`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/block-analysis/${outsideAnalysisId}`, { cookie: adminCookie });

  resetModels();
  const callsBeforeGet = durationCalls + overrunCalls;
  response = await expectStatus(200, `/api/v1/block-analysis/${firstAnalysisId}`, { cookie: controllerCookie });
  check(durationCalls + overrunCalls === callsBeforeGet && response.body.data.analysisId === firstAnalysisId, "GET reads stored analysis without rerunning AI");
  await expectStatus(401, `/api/v1/block-analysis/${firstAnalysisId}`);
  await expectStatus(403, `/api/v1/block-analysis/${firstAnalysisId}`, { cookie: departmentCookie });
  await expectStatus(400, "/api/v1/block-analysis/bad", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/block-analysis/2147483647", { cookie: controllerCookie });

  durationVersion = "duration-v2-mock";
  overrunVersion = "overrun-v2-mock";
  response = await expectStatus(201, `/api/v1/block-analysis/${firstAnalysisId}/refresh`, { method: "POST", cookie: controllerCookie });
  const refreshId = response.body.data.analysisId;
  check(refreshId !== firstAnalysisId && response.body.data.duration.modelVersion === "duration-v2-mock" && response.body.data.overrun.modelVersion === "overrun-v2-mock", "refresh creates new v2-mock history without changing the public API");
  const oldResponse = await expectStatus(200, `/api/v1/block-analysis/${firstAnalysisId}`, { cookie: controllerCookie });
  check(oldResponse.body.data.duration.modelVersion === "duration-v1" && oldResponse.body.data.overrun.modelVersion === "overrun-v1", "old analysis retains old model-version evidence");
  await expectStatus(400, `/api/v1/block-analysis/${firstAnalysisId}/refresh`, { method: "POST", cookie: controllerCookie, body: { change: true } });

  const closedServer = http.createServer();
  const closedPort = await listen(closedServer);
  await close(closedServer);
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${closedPort}`;
  response = await expectStatus(503, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: input });
  check(response.body.code === "AI_SERVICE_UNAVAILABLE" && !JSON.stringify(response.body).includes("ECONNREFUSED"), "offline AI returns a safe controlled failure");
  failed = await latestAnalysis(section.id);
  check(failed.status === "FAILED" && failed.durationErrorCode === "AI_SERVICE_UNAVAILABLE" && failed.overrunErrorCode === "AI_SERVICE_UNAVAILABLE", "offline failure persists for both independent models");
  response = await expectStatus(200, "/api/v1/health");
  check(response.body.success === true, "backend health remains available after AI failure");

  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "50";
  resetModels();
  durationMode = "timeout";
  overrunMode = "timeout";
  response = await expectStatus(504, "/api/v1/block-analysis", { method: "POST", cookie: controllerCookie, body: input });
  check(response.body.code === "AI_TIMEOUT", "dual AI timeout returns controlled AI_TIMEOUT");
  failed = await latestAnalysis(section.id);
  check(failed.status === "FAILED" && failed.durationErrorCode === "AI_TIMEOUT" && failed.overrunErrorCode === "AI_TIMEOUT", "timeout evidence persists for both models");
  check((await prisma.candidateBlockAnalysis.count({ where: { sectionId: { in: sectionIds }, status: "RUNNING" } })) === 0, "all outcomes leave no permanently RUNNING analysis");

  const createdStates = await prisma.maintenanceTask.findMany({
    where: { id: { in: taskIds } },
    select: { status: true },
  });
  check(createdStates.filter(({ status }) => status === "VALIDATED").length === createdStates.length - 2, "Stage 14 never transitions fixture tasks to PLANNED");
  const priorStates = await prisma.maintenanceTask.findMany({
    where: { id: { in: taskStatesBefore.map(({ id }) => id) } },
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });
  check(JSON.stringify(priorStates) === JSON.stringify(taskStatesBefore), "pre-existing MaintenanceTask statuses remain unchanged");
  check(BLOCK_MODEL_CONTRACT.dependency === "INDEPENDENT", "verification freezes Duration/Overrun execution as independent");

  console.log(`Stage 14 verification passed (${checks} checks, mocked AI).`);
} finally {
  restoreEnvironment("AI_SERVICE_URL", originalEnvironment.AI_SERVICE_URL);
  restoreEnvironment("AI_REQUEST_TIMEOUT_MS", originalEnvironment.AI_REQUEST_TIMEOUT_MS);
  await Promise.all([close(backendServer), close(upstreamServer)]);
  if (sectionIds.length) {
    await prisma.candidateBlockAnalysis.deleteMany({ where: { sectionId: { in: sectionIds } } });
  }
  if (resourceMatchAnalysisIds.length) {
    await prisma.resourceMatchAnalysis.deleteMany({ where: { id: { in: resourceMatchAnalysisIds } } });
  }
  if (historicalBlockIds.length) {
    await prisma.historicalBlock.deleteMany({ where: { id: { in: historicalBlockIds } } });
  }
  if (taskIds.length) {
    await prisma.maintenanceTask.deleteMany({ where: { id: { in: taskIds } } });
  }
  if (assetIds.length) await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  if (corridorAnalysisIds.length) {
    await prisma.corridorAnalysis.deleteMany({ where: { id: { in: corridorAnalysisIds } } });
  }
  if (sectionIds.length) await prisma.section.deleteMany({ where: { id: { in: sectionIds } } });
  if (stationIds.length) await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  await prisma.$disconnect();
}
