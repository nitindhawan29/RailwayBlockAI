import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { getAiConfig } from "../src/config/ai.js";
import { validateFailureRiskResponse } from "../src/services/ai/failureRiskService.js";
import { validatePriorityResponse } from "../src/services/ai/priorityService.js";
import { runWithConcurrency } from "../src/services/ai/predictionBatchService.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
if (!demoPassword || !jwtSecret) {
  throw new Error(
    "DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 11 verification",
  );
}

const prefix = `S11TEST_${Date.now()}_`;
const taskIds = [];
const assetIds = [];
const sectionIds = [];
const stationIds = [];
let upstreamServer;
let backendServer;
let baseUrl;
let checks = 0;
let modes = { failure: "success", priority: "success" };
let receivedBodies = [];

const originalEnvironment = {
  AI_SERVICE_URL: process.env.AI_SERVICE_URL,
  AI_REQUEST_TIMEOUT_MS: process.env.AI_REQUEST_TIMEOUT_MS,
  AI_BATCH_CONCURRENCY: process.env.AI_BATCH_CONCURRENCY,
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
  if (req.method !== "POST") return json(res, 404, { detail: "not found" });
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  receivedBodies.push({ path: req.url, body });

  const isFailure = req.url === "/predict/model-2";
  const isPriority = req.url === "/predict/model-1";
  if (!isFailure && !isPriority) return json(res, 404, { detail: "not found" });
  const mode = isFailure ? modes.failure : modes.priority;

  if (mode === "timeout") {
    return setTimeout(() => {
      if (!res.destroyed) json(res, 200, { status: "late" });
    }, 250);
  }
  if (mode === "http500") return json(res, 500, { detail: "private trace" });
  if (isFailure) {
    const probability =
      mode === "negative" ? -0.1 : mode === "over" ? 1.1 : mode === "string" ? "0.5" : 0.72;
    return json(res, 200, {
      status: "success",
      model_name: "failure_risk_model",
      model_version: "failure-risk-v1",
      failureProbability30d: probability,
      riskClass: mode === "badClass" ? "UNKNOWN" : "HIGH",
      ...(mode === "badReasons" && { reasons: [{ feature: "x", contribution: "bad" }] }),
    });
  }

  const score =
    typeof mode === "number"
      ? mode
      : mode === "negative"
        ? -1
        : mode === "over"
          ? 101
          : mode === "string"
            ? "50"
            : 82;
  return json(res, 200, {
    status: "success",
    model_name: "priority_model",
    model_version: modes.priorityVersion || "priority-v1",
    priorityScore: score,
    priorityClass: mode === "badClass" ? "URGENT" : score >= 75 ? "CRITICAL" : score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW",
    ...(mode === "badReasons" && { reasons: [{ feature: "x" }] }),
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
const login = async (email) => {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password: demoPassword },
  });
  assert(response.status === 200, `${email} login failed`);
  return response.cookie.split(";", 1)[0];
};
const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(response.status === status, `${options?.method || "GET"} ${path} returns ${status}`);
  return response;
};
const futureDates = (offset = 5) => ({
  earliestStart: new Date(Date.now() + offset * 86400000),
  latestFinish: new Date(Date.now() + (offset + 1) * 86400000),
  dueDate: new Date(Date.now() + (offset + 2) * 86400000),
});
const overdueDates = () => ({
  earliestStart: new Date(Date.now() - 4 * 86400000),
  latestFinish: new Date(Date.now() - 3 * 86400000),
  dueDate: new Date(Date.now() - 2 * 86400000),
});

const createTask = async ({
  asset,
  requester,
  controller,
  status = "VALIDATED",
  taskSuffix = String(taskIds.length),
  taskMarker = "TASK",
  workType = asset.department === "TRD" ? "OHE adjustment" : "Track tamping",
  defectSeverity = "HIGH",
  dates = futureDates(),
}) => {
  const task = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}${taskMarker}_${taskSuffix}`,
      assetId: asset.id,
      sectionId: asset.sectionId,
      department: asset.department,
      workType,
      defectSeverity,
      ...dates,
      requestedDurationMin: 60,
      requestedCrewSize: 2,
      towerWagonRequired: asset.department === "TRD",
      status,
      sourceSystem: "SYNTHETIC",
      requestedByUserId: requester.id,
      ...(status === "VALIDATED" && {
        validatedAt: new Date(),
        validatedByUserId: controller.id,
      }),
      ...(status === "CANCELLED" && {
        cancelledAt: new Date(),
        cancellationReason: "Stage 11 fixture",
      }),
    },
  });
  taskIds.push(task.id);
  return task;
};

const expectAiBadResponse = (callback, message) => {
  let rejected = false;
  try {
    callback();
  } catch (error) {
    rejected = error.code === "AI_BAD_RESPONSE";
  }
  check(rejected, message);
};

const createPrediction = (task, data) =>
  prisma.maintenancePrediction.create({
    data: {
      maintenanceTaskId: task.id,
      trigger: "MANUAL_REFRESH",
      status: "SUCCEEDED",
      failureProbability30d: 0.5,
      failureRiskClass: "MEDIUM",
      failureModelVersion: "failure-risk-v1",
      priorityScore: 50,
      priorityClass: "HIGH",
      priorityModelVersion: "priority-v1",
      inputSnapshot: { fixture: true },
      ...data,
    },
  });

try {
  const upstreamPort = await listen(upstream);
  upstreamServer = upstream;
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AI_REQUEST_TIMEOUT_MS = "1000";
  process.env.AI_BATCH_CONCURRENCY = "2";

  backendServer = http.createServer(app);
  const backendPort = await listen(backendServer);
  baseUrl = `http://127.0.0.1:${backendPort}`;

  check(getAiConfig().batchConcurrency === 2, "AI batch concurrency configuration is applied");
  let badConcurrency = false;
  try {
    getAiConfig({ AI_BATCH_CONCURRENCY: "0" });
  } catch (error) {
    badConcurrency = error.status === 500;
  }
  check(badConcurrency, "invalid AI batch concurrency is rejected");

  const validFailure = {
    status: "success",
    model_name: "failure_risk_model",
    model_version: "failure-risk-v1",
    failureProbability30d: 0.5,
    riskClass: "MEDIUM",
  };
  check(validateFailureRiskResponse(validFailure).failureProbability30d === 0.5, "valid Failure Risk response is accepted");
  for (const [value, name] of [[-0.01, "negative"], [1.01, "over-one"], ["0.5", "non-number"]]) {
    expectAiBadResponse(
      () => validateFailureRiskResponse({ ...validFailure, failureProbability30d: value }),
      `${name} Failure Risk probability is rejected`,
    );
  }
  expectAiBadResponse(() => validateFailureRiskResponse({ ...validFailure, riskClass: "UNKNOWN" }), "invalid Failure Risk class is rejected");
  expectAiBadResponse(() => validateFailureRiskResponse({ ...validFailure, reasons: [{ feature: "x", contribution: "bad" }] }), "malformed Failure Risk reasons are rejected");

  const validPriority = {
    status: "success",
    model_name: "priority_model",
    model_version: "priority-v1",
    priorityScore: 50,
    priorityClass: "HIGH",
  };
  check(validatePriorityResponse({ ...validPriority, priorityScore: 0, priorityClass: "LOW" }).priorityScore === 0, "Priority score zero is accepted");
  check(validatePriorityResponse({ ...validPriority, priorityScore: 100, priorityClass: "CRITICAL" }).priorityScore === 100, "Priority score one hundred is accepted");
  for (const [value, name] of [[-1, "negative"], [101, "over-one-hundred"], ["50", "non-number"]]) {
    expectAiBadResponse(() => validatePriorityResponse({ ...validPriority, priorityScore: value }), `${name} Priority score is rejected`);
  }
  expectAiBadResponse(() => validatePriorityResponse({ ...validPriority, priorityClass: "URGENT" }), "invalid Priority class is rejected");
  check(validatePriorityResponse(validPriority).priorityReasons === null, "absent optional Priority reasons are accepted");
  expectAiBadResponse(() => validatePriorityResponse({ ...validPriority, reasons: [{ feature: "x" }] }), "malformed Priority reasons are rejected");

  await expectStatus(401, "/api/v1/maintenance/priority-board");
  await expectStatus(401, "/api/v1/maintenance/tasks/1/predictions/latest");
  const [adminCookie, controllerCookie, engineeringCookie] = await Promise.all([
    login("admin@example.com"),
    login("controller@example.com"),
    login("engineering.user@example.com"),
  ]);
  const users = Object.fromEntries(
    (await prisma.user.findMany({
      where: { email: { in: ["admin@example.com", "controller@example.com", "engineering.user@example.com"] } },
    })).map((user) => [user.email, user]),
  );
  const admin = users["admin@example.com"];
  const controller = users["controller@example.com"];
  const engineeringUser = users["engineering.user@example.com"];

  const stationA = await prisma.station.create({ data: { code: `${prefix}A`, name: `${prefix}A`, division: "Bhopal", zone: "WCR" } });
  const stationB = await prisma.station.create({ data: { code: `${prefix}B`, name: `${prefix}B`, division: "Bhopal", zone: "WCR" } });
  const stationC = await prisma.station.create({ data: { code: `${prefix}C`, name: `${prefix}C`, division: "Delhi", zone: "NR" } });
  const stationD = await prisma.station.create({ data: { code: `${prefix}D`, name: `${prefix}D`, division: "Delhi", zone: "NR" } });
  stationIds.push(stationA.id, stationB.id, stationC.id, stationD.id);
  const section = await prisma.section.create({ data: { externalId: `${prefix}SEC`, name: `${prefix}Bhopal Section`, fromStationId: stationA.id, toStationId: stationB.id, distanceKm: 12.4 } });
  const otherSection = await prisma.section.create({ data: { externalId: `${prefix}OTHER_SEC`, name: `${prefix}Delhi Section`, fromStationId: stationC.id, toStationId: stationD.id, distanceKm: 20 } });
  sectionIds.push(section.id, otherSection.id);
  const baseAssetData = { assetType: "TRACK", condition: "FAIR", inspectionScore: 80, commissionedAt: new Date("2015-01-01T00:00:00Z"), lastMaintenanceAt: new Date("2026-01-01T00:00:00Z"), sourceSystem: "SYNTHETIC", isActive: true };
  const asset = await prisma.asset.create({ data: { ...baseAssetData, assetId: `${prefix}ENG`, name: `${prefix}Engineering Asset`, department: "ENGINEERING", sectionId: section.id } });
  const trdAsset = await prisma.asset.create({ data: { ...baseAssetData, assetId: `${prefix}TRD`, name: `${prefix}TRD Asset`, department: "TRD", sectionId: section.id, assetType: "OHE" } });
  const missingAsset = await prisma.asset.create({ data: { ...baseAssetData, assetId: `${prefix}MISSING`, name: `${prefix}Missing Asset`, department: "ENGINEERING", sectionId: section.id, commissionedAt: null, lastMaintenanceAt: null } });
  const otherAsset = await prisma.asset.create({ data: { ...baseAssetData, assetId: `${prefix}OTHER`, name: `${prefix}Other Asset`, department: "ENGINEERING", sectionId: otherSection.id } });
  assetIds.push(asset.id, trdAsset.id, missingAsset.id, otherAsset.id);

  const validTask = await createTask({ asset, requester: engineeringUser, controller, taskMarker: "VALID" });
  let response = await expectStatus(200, `/api/v1/maintenance/tasks/${validTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  check(response.body.data.status === "SUCCEEDED", "VALIDATED task receives a successful prediction");
  const saved = await prisma.maintenancePrediction.findFirst({ where: { maintenanceTaskId: validTask.id }, orderBy: { id: "desc" } });
  check(saved.status === "SUCCEEDED" && saved.inputSnapshot.failureRisk.assetAge > 0, "successful prediction and non-sensitive input snapshot are persisted");
  check(receivedBodies.some(({ path, body }) => path === "/predict/model-2" && body.assetAge > 0), "backend sends canonical Failure Risk features");
  check(receivedBodies.some(({ path, body }) => path === "/predict/model-1" && body.workType === "Track tamping"), "backend sends canonical Priority features");

  const pendingTask = await createTask({ asset, requester: engineeringUser, controller, status: "PENDING", taskMarker: "PENDING" });
  await expectStatus(409, `/api/v1/maintenance/tasks/${pendingTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  const cancelledTask = await createTask({ asset, requester: engineeringUser, controller, status: "CANCELLED", taskMarker: "CANCELLED" });
  await expectStatus(409, `/api/v1/maintenance/tasks/${cancelledTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  const missingTask = await createTask({ asset: missingAsset, requester: engineeringUser, controller, taskMarker: "MISSING", workType: "" });
  response = await expectStatus(422, `/api/v1/maintenance/tasks/${missingTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  check(response.body.code === "AI_FEATURE_MISSING", "missing required model features return AI_FEATURE_MISSING");
  check((await prisma.maintenancePrediction.findFirst({ where: { maintenanceTaskId: missingTask.id } })).status === "FAILED", "missing-feature attempt is persisted FAILED");

  const offlineTask = await createTask({ asset, requester: engineeringUser, controller, taskMarker: "OFFLINE" });
  const closedServer = http.createServer();
  const closedPort = await listen(closedServer);
  await close(closedServer);
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${closedPort}`;
  response = await expectStatus(503, `/api/v1/maintenance/tasks/${offlineTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  check(response.body.code === "AI_SERVICE_UNAVAILABLE", "offline AI returns controlled unavailable error");
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;

  const timeoutTask = await createTask({ asset, requester: engineeringUser, controller, taskMarker: "TIMEOUT" });
  modes = { failure: "timeout", priority: "timeout" };
  process.env.AI_REQUEST_TIMEOUT_MS = "40";
  response = await expectStatus(504, `/api/v1/maintenance/tasks/${timeoutTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  check(response.body.code === "AI_TIMEOUT", "AI timeout is controlled");
  process.env.AI_REQUEST_TIMEOUT_MS = "1000";

  const partialTask = await createTask({ asset, requester: engineeringUser, controller, taskMarker: "PARTIAL" });
  modes = { failure: "success", priority: "http500" };
  response = await expectStatus(200, `/api/v1/maintenance/tasks/${partialTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  check(response.body.data.status === "PARTIAL" && response.body.data.failureProbability30d === 0.72 && response.body.data.priorityScore === null, "partial Failure success is preserved when Priority fails");
  const partialRow = await prisma.maintenancePrediction.findFirst({ where: { maintenanceTaskId: partialTask.id }, orderBy: { id: "desc" } });
  check(partialRow.status === "PARTIAL" && partialRow.errorCode === "AI_REQUEST_FAILED", "partial attempt stores controlled error");
  modes = { failure: "success", priority: "success", priorityVersion: "priority-v2" };
  await expectStatus(200, `/api/v1/maintenance/tasks/${partialTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  const partialHistory = await prisma.maintenancePrediction.findMany({ where: { maintenanceTaskId: partialTask.id }, orderBy: { id: "asc" } });
  check(partialHistory.length === 2 && partialHistory[0].status === "PARTIAL" && partialHistory[1].status === "SUCCEEDED", "refresh preserves PARTIAL history and creates a new SUCCEEDED row");

  for (const failureMode of ["negative", "over", "string", "badClass", "badReasons"]) {
    const task = await createTask({ asset, requester: engineeringUser, controller, taskMarker: `BADF_${failureMode}` });
    modes = { failure: failureMode, priority: "http500" };
    response = await expectStatus(502, `/api/v1/maintenance/tasks/${task.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
    check(response.body.code === "AI_BAD_RESPONSE", `Failure mode ${failureMode} is persisted and returned as AI_BAD_RESPONSE`);
  }
  for (const priorityMode of [0, 100, "negative", "over", "string", "badClass", "badReasons"]) {
    const task = await createTask({ asset, requester: engineeringUser, controller, taskMarker: `BADP_${String(priorityMode)}` });
    modes = { failure: "success", priority: priorityMode };
    response = await expectStatus(200, `/api/v1/maintenance/tasks/${task.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
    if (priorityMode === 0 || priorityMode === 100) {
      check(response.body.data.status === "SUCCEEDED" && response.body.data.priorityScore === priorityMode, `Priority boundary ${priorityMode} succeeds`);
    } else {
      const row = await prisma.maintenancePrediction.findFirst({ where: { maintenanceTaskId: task.id }, orderBy: { id: "desc" } });
      check(row.status === "PARTIAL" && row.errorCode === "AI_BAD_RESPONSE", `Priority mode ${priorityMode} is controlled as PARTIAL`);
    }
  }

  modes = { failure: "success", priority: "success" };
  const validationTask = await createTask({ asset, requester: engineeringUser, controller, status: "PENDING", taskMarker: "VALIDATION_OK" });
  response = await expectStatus(200, `/api/v1/maintenance/tasks/${validationTask.id}/validate`, { method: "POST", cookie: controllerCookie, body: {} });
  check(response.body.data.status === "VALIDATED" && response.body.data.latestPrediction?.priorityScore === 82, "validation triggers prediction after committing VALIDATED status");
  const validationOfflineTask = await createTask({ asset, requester: engineeringUser, controller, status: "PENDING", taskMarker: "VALIDATION_OFFLINE" });
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${closedPort}`;
  response = await expectStatus(200, `/api/v1/maintenance/tasks/${validationOfflineTask.id}/validate`, { method: "POST", cookie: controllerCookie, body: {} });
  check(response.body.data.status === "VALIDATED" && response.body.data.latestPrediction === null, "AI failure never rolls back successful validation");
  check((await prisma.maintenancePrediction.findFirst({ where: { maintenanceTaskId: validationOfflineTask.id } })).status === "FAILED", "offline validation persists FAILED attempt");
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;

  await expectStatus(403, `/api/v1/maintenance/tasks/${validTask.id}/ai/refresh`, { method: "POST", cookie: engineeringCookie });
  await expectStatus(403, "/api/v1/maintenance/predictions/refresh", { method: "POST", cookie: engineeringCookie, body: { taskIds: [validTask.id] } });
  const otherTask = await createTask({ asset: otherAsset, requester: engineeringUser, controller, taskMarker: "OTHER" });
  await expectStatus(403, `/api/v1/maintenance/tasks/${otherTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
  await expectStatus(200, `/api/v1/maintenance/tasks/${otherTask.id}/ai/refresh`, { method: "POST", cookie: adminCookie });

  const batchTasks = [];
  for (let index = 0; index < 5; index += 1) {
    batchTasks.push(await createTask({ asset, requester: engineeringUser, controller, taskMarker: "BATCH", taskSuffix: String(index) }));
  }
  response = await expectStatus(200, "/api/v1/maintenance/predictions/refresh", { method: "POST", cookie: controllerCookie, body: { taskIds: batchTasks.map(({ id }) => id) } });
  check(response.body.data.total === 5 && response.body.data.succeeded === 5, "five-task batch succeeds with correct summary");
  response = await expectStatus(200, "/api/v1/maintenance/predictions/refresh", { method: "POST", cookie: controllerCookie, body: { taskIds: [batchTasks[0].id, pendingTask.id] } });
  check(response.body.data.succeeded === 1 && response.body.data.failed === 1, "one invalid batch task does not terminate another task");
  response = await expectStatus(200, "/api/v1/maintenance/predictions/refresh", { method: "POST", cookie: controllerCookie, body: { taskIds: [batchTasks[0].id, cancelledTask.id, otherTask.id] } });
  check(
    response.body.data.succeeded === 1 &&
      response.body.data.failed === 2 &&
      response.body.data.outcomes.some(({ errorCode }) => errorCode === "PREDICTION_NOT_ELIGIBLE") &&
      response.body.data.outcomes.some(({ errorCode }) => errorCode === "FORBIDDEN"),
    "batch applies eligibility and authorization to every task",
  );
  await expectStatus(400, "/api/v1/maintenance/predictions/refresh", { method: "POST", cookie: controllerCookie, body: { taskIds: Array.from({ length: 101 }, (_, index) => index + 1) } });
  let active = 0;
  let maxActive = 0;
  const poolResults = await runWithConcurrency([1, 2, 3, 4, 5], 2, async (value) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active -= 1;
    return value;
  });
  check(maxActive === 2 && poolResults.every(({ status }) => status === "fulfilled"), "worker pool enforces configured concurrency and completes every job");

  const boardTasks = [];
  const boardSpecs = [
    ["A", 80, 0.5, futureDates(5), "HIGH"],
    ["B", 80, 0.7, futureDates(4), "HIGH"],
    ["C", 80, 0.7, futureDates(3), "CRITICAL"],
    ["D", null, 0.9, overdueDates(), "HIGH"],
    ["E", 50, 0.4, futureDates(6), "MEDIUM"],
    ["F", 75, 0.4, futureDates(7), "LOW"],
    ["G", 70, 0.2, futureDates(8), "LOW"],
    ["H", 70, 0.2, futureDates(8), "LOW"],
  ];
  for (const [suffix, priorityScore, probability, dates, severity] of boardSpecs) {
    const task = await createTask({ asset, requester: engineeringUser, controller, taskMarker: "BOARD", taskSuffix: suffix, dates, defectSeverity: severity });
    boardTasks.push(task);
    if (suffix === "D") {
      await createPrediction(task, { priorityScore: 99, priorityClass: "CRITICAL", generatedAt: new Date(Date.now() - 2000) });
      await createPrediction(task, { status: "PARTIAL", priorityScore: null, priorityClass: null, failureProbability30d: probability, failureRiskClass: "HIGH", generatedAt: new Date(Date.now() - 1000) });
    } else if (suffix === "E") {
      await createPrediction(task, { priorityScore: 99, priorityClass: "CRITICAL", generatedAt: new Date(Date.now() - 2000) });
      await createPrediction(task, { priorityScore, priorityClass: "HIGH", failureProbability30d: probability, priorityModelVersion: "priority-v2", generatedAt: new Date(Date.now() - 1000) });
    } else {
      await createPrediction(task, { priorityScore, priorityClass: priorityScore >= 75 ? "CRITICAL" : "HIGH", failureProbability30d: probability });
    }
  }
  const boardSearch = encodeURIComponent(`${prefix}BOARD`);
  response = await expectStatus(200, `/api/v1/maintenance/priority-board?search=${boardSearch}&limit=20`, { cookie: controllerCookie });
  const boardItems = response.body.data.items;
  check(boardItems[0].taskId.endsWith("BOARD_C") && boardItems[1].taskId.endsWith("BOARD_B") && boardItems[2].taskId.endsWith("BOARD_A"), "board sorts priority, risk, then due date");
  check(boardItems.findIndex(({ taskId }) => taskId.endsWith("BOARD_G")) < boardItems.findIndex(({ taskId }) => taskId.endsWith("BOARD_H")), "board uses taskId as a stable final tie-break");
  check(boardItems.at(-1).taskId.endsWith("BOARD_D") && boardItems.at(-1).ai.priorityScore === null, "board sorts null priority last without mixing older attempt fields");
  check(boardItems.find(({ taskId }) => taskId.endsWith("BOARD_E")).ai.priorityScore === 50 && boardItems.find(({ taskId }) => taskId.endsWith("BOARD_E")).ai.priorityModelVersion === "priority-v2", "board uses latest v2 score 50 instead of stale v1 score 99");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&priorityClass=CRITICAL`, { cookie: controllerCookie })).body.data.items.every((item) => item.ai.priorityClass === "CRITICAL"), "priorityClass filter applies to latest attempt");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&riskClass=HIGH`, { cookie: controllerCookie })).body.data.items.every((item) => item.ai.failureRiskClass === "HIGH"), "riskClass filter works");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&defectSeverity=CRITICAL`, { cookie: controllerCookie })).body.data.items.length === 1, "defectSeverity filter works");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&department=ENGINEERING`, { cookie: controllerCookie })).body.data.items.length === 8, "department filter works within access scope");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&sectionId=${section.id}`, { cookie: controllerCookie })).body.data.items.length === 8, "sectionId filter works");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&workType=tamping`, { cookie: controllerCookie })).body.data.items.length === 8, "workType filter works");
  check((await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&overdue=true`, { cookie: controllerCookie })).body.data.items.length === 1, "overdue filter works");
  response = await request(`/api/v1/maintenance/priority-board?search=${boardSearch}&page=2&limit=2`, { cookie: controllerCookie });
  check(response.body.data.items.length === 2 && response.body.data.pagination.total === 8 && response.body.data.pagination.totalPages === 4, "board pagination is stable and correctly counted");
  await expectStatus(403, "/api/v1/maintenance/priority-board?department=TRD", { cookie: engineeringCookie });
  await expectStatus(403, `/api/v1/maintenance/priority-board?sectionId=${otherSection.id}`, { cookie: controllerCookie });

  response = await expectStatus(200, `/api/v1/maintenance/tasks/${boardTasks[4].id}`, { cookie: controllerCookie });
  check(response.body.data.latestPrediction.priorityScore === 50, "task detail exposes the latest usable attempt");
  response = await expectStatus(200, `/api/v1/maintenance/tasks/${boardTasks[4].id}/predictions/latest`, { cookie: controllerCookie });
  check(response.body.data.priorityModelVersion === "priority-v2" && response.body.data.priorityScore === 50, "latest prediction endpoint preserves model replacement history");
  response = await expectStatus(200, `/api/v1/maintenance/tasks/${boardTasks[3].id}/predictions/latest`, { cookie: controllerCookie });
  check(response.body.data.status === "PARTIAL" && response.body.data.priorityScore === null, "latest endpoint never backfills values from an older attempt");
  await expectStatus(403, `/api/v1/maintenance/tasks/${otherTask.id}/predictions/latest`, { cookie: controllerCookie });

  if (process.env.STAGE11_REAL_AI_URL) {
    process.env.AI_SERVICE_URL = process.env.STAGE11_REAL_AI_URL;
    response = await expectStatus(200, "/api/v1/ai/health", { cookie: controllerCookie });
    check(response.body.data.aiService === "healthy" && response.body.data.modelsLoaded === true, "real FastAPI health response is adapted by the backend");
    response = await expectStatus(200, "/api/v1/ai/status", { cookie: controllerCookie });
    check(response.body.data.models.priority.loaded === true && response.body.data.models.failure_risk.loaded === true, "real FastAPI model assets are exposed through backend status");
    const realTask = await createTask({ asset, requester: engineeringUser, controller, taskMarker: "REAL_AI" });
    response = await expectStatus(200, `/api/v1/maintenance/tasks/${realTask.id}/ai/refresh`, { method: "POST", cookie: controllerCookie });
    check(response.body.data.status === "SUCCEEDED" && response.body.data.failureProbability30d >= 0 && response.body.data.failureProbability30d <= 1, "real FastAPI prediction succeeds through backend persistence");
    response = await request(`/api/v1/maintenance/priority-board?search=${encodeURIComponent(`${prefix}REAL_AI`)}`, { cookie: controllerCookie });
    check(response.body.data.items[0]?.ai?.priorityModelVersion === "priority-v1", "real persisted prediction is exposed on Priority Board");
  }

  console.log(`Stage 11 verification passed (${checks} checks).`);
} finally {
  process.env.AI_SERVICE_URL = originalEnvironment.AI_SERVICE_URL ?? "";
  process.env.AI_REQUEST_TIMEOUT_MS = originalEnvironment.AI_REQUEST_TIMEOUT_MS ?? "";
  process.env.AI_BATCH_CONCURRENCY = originalEnvironment.AI_BATCH_CONCURRENCY ?? "";
  await Promise.all([close(backendServer), close(upstreamServer)]);
  if (taskIds.length) {
    await prisma.maintenanceTask.deleteMany({ where: { id: { in: taskIds } } });
  }
  if (assetIds.length) {
    await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  }
  if (sectionIds.length) {
    await prisma.section.deleteMany({ where: { id: { in: sectionIds } } });
  }
  if (stationIds.length) {
    await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  }
  await prisma.$disconnect();
}
