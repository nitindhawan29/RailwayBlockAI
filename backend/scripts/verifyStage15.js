import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { allocateBaselineResources } from "../src/services/planning/baselineResourceAllocator.js";
import {
  compareCorridorCandidates,
  deriveBlockTypes,
  runBaselinePlanner,
} from "../src/services/planning/baselinePlannerService.js";
import {
  hasResourceConflict,
  hasSectionConflict,
  intervalFits,
  intervalsOverlap,
} from "../src/services/planning/planningConflictService.js";
import { persistBaselinePlan } from "../src/services/planning/planPersistenceService.js";
import {
  comparePlanningTasks,
  selectPlanningTasks,
} from "../src/services/planning/planningTaskSelector.js";
import {
  createPlanningRun,
  getBaselinePlan,
} from "../src/services/planning/planningRunService.js";
import { parsePlanningRunBody } from "../src/utils/planningValidation.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
const jwtSecret = process.env.JWT_SECRET;
if (!demoPassword || !jwtSecret) {
  throw new Error("DEMO_USER_PASSWORD and JWT_SECRET are required for Stage 15 verification");
}

const prefix = `S15TEST_${Date.now()}_`;
const stationIds = [];
const sectionIds = [];
const assetIds = [];
const taskIds = [];
const resourceIds = [];
const planningRunIds = [];
const planningRunPublicIds = [];
let checks = 0;
let backendServer;
let upstreamServer;
let baseUrl;
let corridorCalls = 0;
let resourceCalls = 0;
let durationCalls = 0;
let overrunCalls = 0;
const originalEnvironment = {
  AI_SERVICE_URL: process.env.AI_SERVICE_URL,
  AI_REQUEST_TIMEOUT_MS: process.env.AI_REQUEST_TIMEOUT_MS,
  PLANNING_MAX_TASKS_PER_RUN: process.env.PLANNING_MAX_TASKS_PER_RUN,
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const check = (condition, message) => {
  assert(condition, message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const restoreEnvironment = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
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
const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(response.status === status, `${options?.method || "GET"} ${path} returns ${status}`);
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

const upstream = http.createServer(async (req, res) => {
  if (req.method !== "POST") return json(res, 404, { detail: "not found" });
  const body = await readJson(req);
  if (req.url === "/predict/model-3") {
    corridorCalls += 1;
    return json(res, 200, {
      status: "success",
      model_name: "corridor_model",
      model_version: "corridor-v1",
      corridorAvailabilityScore: 88,
    });
  }
  if (req.url === "/resources/match") {
    resourceCalls += 1;
    const matches = [];
    body.requirements.forEach((requirement, requirementIndex) => {
      body.candidateResources
        .filter((resource) => resource.resourceType === requirement.resourceType)
        .forEach((resource, index) =>
          matches.push({
            requirementIndex,
            resourceId: resource.resourceId,
            availabilityProbability: 0.95 - index * 0.05,
            predictionClass: "AVAILABLE",
          }),
        );
    });
    return json(res, 200, {
      success: true,
      modelVersion: "resource-v1",
      matches,
      unscoredResources: [],
    });
  }
  if (req.url === "/predict/model-5") {
    durationCalls += 1;
    return json(res, 200, {
      status: "success",
      model_name: "duration_model",
      model_version: "duration-v1",
      predictedDurationMin: 75,
    });
  }
  if (req.url === "/predict/model-6") {
    overrunCalls += 1;
    return json(res, 200, {
      status: "success",
      model_name: "overrun_model",
      model_version: "overrun-v1",
      overrunProbability: 0.18,
      riskClass: "LOW",
    });
  }
  return json(res, 404, { detail: "not found" });
});

const createSection = async (from, to, suffix) => {
  const section = await prisma.section.create({
    data: {
      externalId: `${prefix}SEC_${suffix}`,
      name: `${prefix}Section ${suffix}`,
      fromStationId: from.id,
      toStationId: to.id,
      distanceKm: 12.5,
    },
  });
  sectionIds.push(section.id);
  return section;
};
const createAsset = async (section, suffix, department = "ENGINEERING") => {
  const asset = await prisma.asset.create({
    data: {
      assetId: `${prefix}ASSET_${suffix}`,
      department,
      assetType: "TEST",
      sectionId: section.id,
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
  severity = "HIGH",
  dueDate = "2097-01-02T00:00:00Z",
  earliestStart = "2097-01-01T00:00:00Z",
  latestFinish = "2097-01-02T00:00:00Z",
  requestedDurationMin = 60,
  requestedCrewSize = null,
  trafficBlockRequired = false,
  powerBlockRequired = false,
  disconnectionRequired = false,
  towerWagonRequired = false,
}) => {
  const task = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK_${suffix}`,
      assetId: asset.id,
      sectionId: asset.sectionId,
      department: asset.department,
      workType: "Stage 15 verification",
      defectSeverity: severity,
      dueDate: new Date(dueDate),
      earliestStart: new Date(earliestStart),
      latestFinish: new Date(latestFinish),
      requestedDurationMin,
      requestedCrewSize,
      trafficBlockRequired,
      powerBlockRequired,
      disconnectionRequired,
      towerWagonRequired,
      status,
      sourceSystem: "SYNTHETIC",
      ...(status === "VALIDATED" && { validatedAt: new Date() }),
    },
  });
  taskIds.push(task.id);
  return task;
};

const plannerTask = (overrides = {}) => ({
  id: overrides.id || 1,
  taskId: overrides.taskId || "TASK_1",
  sectionId: overrides.sectionId || 1,
  requestedDurationMin: overrides.requestedDurationMin || 60,
  effectiveStart: overrides.effectiveStart || new Date("2094-01-01T00:00:00Z"),
  effectiveEnd: overrides.effectiveEnd || new Date("2094-01-01T08:00:00Z"),
  priorityScore: Object.hasOwn(overrides, "priorityScore")
    ? overrides.priorityScore
    : 50,
  trafficBlockRequired: overrides.trafficBlockRequired || false,
  powerBlockRequired: overrides.powerBlockRequired || false,
  disconnectionRequired: overrides.disconnectionRequired || false,
  towerWagonRequired: overrides.towerWagonRequired || false,
});
const candidate = (id, start, end, extra = {}) => ({
  id,
  startTime: new Date(start),
  endTime: new Date(end),
  affectedTrainMinutes: 0,
  totalTrainsAffected: 0,
  availabilityScore: 90,
  ...extra,
});
const resourceMatch = (id, candidateResources) => ({
  id,
  requirements: [{ requirementIndex: 0, quantity: 1 }],
  candidates: candidateResources.map((item) => ({
    requirementIndex: 0,
    resourceId: item.id,
    resource: { id: item.id, resourceId: item.publicId || `R_${item.id}` },
    eligibleByRules: item.eligibleByRules ?? true,
    availabilityProbability: item.probability ?? null,
  })),
});
const blockAnalysis = (id, predictedDurationMin = 60, extra = {}) => ({
  id,
  predictedDurationMin,
  overrunProbability: 0.2,
  overrunRiskClass: "LOW",
  durationErrorCode: null,
  overrunErrorCode: null,
  ...extra,
});
const zeroTraffic = async () => ({
  passengerTrainsAffected: 0,
  freightTrainsAffected: 0,
  totalTrainsAffected: 0,
  affectedTrainMinutes: 0,
});

try {
  process.env.PLANNING_MAX_TASKS_PER_RUN = "200";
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
  const [admin, controller] = await Promise.all([
    prisma.user.findUnique({ where: { email: "admin@example.com" } }),
    prisma.user.findUnique({ where: { email: "controller@example.com" } }),
  ]);

  const weeklyBody = {
    planningType: "WEEKLY",
    startDate: "2100-01-01T00:00:00Z",
    endDate: "2100-01-08T00:00:00Z",
    strategy: "BALANCED",
    maxSolverTimeSeconds: 40,
  };
  check(parsePlanningRunBody(weeklyBody).horizonEnd instanceof Date, "exact seven-day WEEKLY boundary is valid");
  check(parsePlanningRunBody({ ...weeklyBody, planningType: "MONTHLY", endDate: "2100-02-01T00:00:00Z" }).planningType === "MONTHLY", "exact 31-day MONTHLY boundary is valid");
  await expectStatus(401, "/api/v1/planning/runs", { method: "POST", body: weeklyBody });
  await expectStatus(403, "/api/v1/planning/runs", { method: "POST", cookie: departmentCookie, body: weeklyBody });
  let response = await expectStatus(201, "/api/v1/planning/runs", { method: "POST", cookie: controllerCookie, body: weeklyBody });
  const emptyControllerRunId = response.body.data.runId;
  planningRunPublicIds.push(emptyControllerRunId);
  check(response.body.data.status === "SUCCEEDED" && response.body.data.baselinePlan.eligibleTasks === 0, "Controller can create an empty successful baseline run");
  response = await expectStatus(201, "/api/v1/planning/runs", { method: "POST", cookie: adminCookie, body: { ...weeklyBody, startDate: "2101-01-01T00:00:00Z", endDate: "2101-01-08T00:00:00Z" } });
  planningRunPublicIds.push(response.body.data.runId);
  check(response.body.data.status === "SUCCEEDED", "Admin can create a baseline run");

  const invalidRequests = [
    [{ ...weeklyBody, planningType: "DAILY" }, "invalid planningType"],
    [{ ...weeklyBody, strategy: "FASTEST" }, "invalid strategy"],
    [{ ...weeklyBody, startDate: "not-a-date" }, "malformed startDate"],
    [{ ...weeklyBody, startDate: "1" }, "non-ISO startDate"],
    [{ ...weeklyBody, endDate: "not-a-date" }, "malformed endDate"],
    [{ ...weeklyBody, endDate: weeklyBody.startDate }, "startDate equal to endDate"],
    [{ ...weeklyBody, endDate: "2099-12-31T00:00:00Z" }, "startDate after endDate"],
    [{ ...weeklyBody, endDate: "2100-01-08T00:00:00.001Z" }, "WEEKLY over seven days"],
    [{ ...weeklyBody, planningType: "MONTHLY", endDate: "2100-02-01T00:00:00.001Z" }, "MONTHLY over 31 days"],
    [{ ...weeklyBody, maxSolverTimeSeconds: 0 }, "invalid solver time"],
  ];
  for (const [body, label] of invalidRequests) {
    await expectStatus(400, "/api/v1/planning/runs", { method: "POST", cookie: controllerCookie, body });
    check(true, `${label} is rejected`);
  }
  await expectStatus(401, `/api/v1/planning/runs/${emptyControllerRunId}`);
  await expectStatus(403, `/api/v1/planning/runs/${emptyControllerRunId}`, { cookie: departmentCookie });
  await expectStatus(200, `/api/v1/planning/runs/${emptyControllerRunId}`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/planning/runs/${emptyControllerRunId}/baseline`, { cookie: controllerCookie });
  await expectStatus(400, "/api/v1/planning/runs/%20", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/planning/runs/missing-run", { cookie: controllerCookie });

  const stations = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}BPA`, name: "Bhopal A", division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}BPB`, name: "Bhopal B", division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}BPC`, name: "Bhopal C", division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}DLA`, name: "Delhi A", division: "Delhi", zone: "NR" } }),
    prisma.station.create({ data: { code: `${prefix}DLB`, name: "Delhi B", division: "Delhi", zone: "NR" } }),
  ]);
  stationIds.push(...stations.map(({ id }) => id));
  const mainSection = await createSection(stations[0], stations[1], "MAIN");
  const secondSection = await createSection(stations[1], stations[2], "SECOND");
  const outsideSection = await createSection(stations[3], stations[4], "OUTSIDE");
  const [mainAsset, secondAsset, outsideAsset] = await Promise.all([
    createAsset(mainSection, "MAIN"),
    createAsset(secondSection, "SECOND"),
    createAsset(outsideSection, "OUTSIDE"),
  ]);

  const priorityHigh = await createTask({ asset: mainAsset, suffix: "ORDER_P90", severity: "LOW" });
  const priorityLow = await createTask({ asset: mainAsset, suffix: "ORDER_P80", severity: "CRITICAL" });
  const missingCritical = await createTask({ asset: mainAsset, suffix: "ORDER_CRITICAL", severity: "CRITICAL", dueDate: "2096-12-01T00:00:00Z" });
  const overdueHigh = await createTask({ asset: mainAsset, suffix: "ORDER_HIGH_OVERDUE", severity: "HIGH", dueDate: "2096-12-01T00:00:00Z" });
  const futureHighA = await createTask({ asset: mainAsset, suffix: "ORDER_HIGH_A", severity: "HIGH", dueDate: "2097-01-03T00:00:00Z" });
  const futureHighB = await createTask({ asset: mainAsset, suffix: "ORDER_HIGH_B", severity: "HIGH", dueDate: "2097-01-03T00:00:00Z" });
  await prisma.maintenancePrediction.createMany({ data: [
    { maintenanceTaskId: priorityHigh.id, status: "SUCCEEDED", trigger: "MANUAL_REFRESH", priorityScore: 90, priorityModelVersion: "priority-v1" },
    { maintenanceTaskId: priorityLow.id, status: "SUCCEEDED", trigger: "MANUAL_REFRESH", priorityScore: 80, priorityModelVersion: "priority-v1" },
  ] });
  await createTask({ asset: mainAsset, suffix: "PENDING", status: "PENDING" });
  await createTask({ asset: mainAsset, suffix: "CANCELLED", status: "CANCELLED" });
  await createTask({ asset: mainAsset, suffix: "COMPLETED", status: "COMPLETED" });
  await createTask({ asset: mainAsset, suffix: "BEFORE", earliestStart: "2096-12-01T00:00:00Z", latestFinish: "2096-12-31T23:00:00Z" });
  await createTask({ asset: mainAsset, suffix: "AFTER", earliestStart: "2097-01-03T00:00:00Z", latestFinish: "2097-01-04T00:00:00Z" });
  const partialOverlap = await createTask({ asset: secondAsset, suffix: "PARTIAL", earliestStart: "2096-12-31T23:30:00Z", latestFinish: "2097-01-01T01:00:00Z" });
  await createTask({ asset: outsideAsset, suffix: "OUTSIDE" });

  const selectionHorizon = { horizonStart: new Date("2097-01-01T00:00:00Z"), horizonEnd: new Date("2097-01-03T00:00:00Z") };
  const selected = await selectPlanningTasks(controller, selectionHorizon);
  const selectedIds = selected.map((task) => task.taskId);
  check(selectedIds.includes(partialOverlap.taskId), "partially overlapping VALIDATED task is included");
  check(!selectedIds.some((id) => id.endsWith("PENDING") || id.endsWith("CANCELLED") || id.endsWith("COMPLETED")), "only VALIDATED status enters planning");
  check(!selectedIds.some((id) => id.endsWith("BEFORE") || id.endsWith("AFTER")), "tasks completely outside the horizon are excluded");
  check(!selectedIds.some((id) => id.endsWith("OUTSIDE")), "Controller division scope excludes outside tasks");
  check(selectedIds.indexOf(priorityHigh.taskId) < selectedIds.indexOf(priorityLow.taskId), "priorityScore sorts descending");
  check(selectedIds.indexOf(priorityLow.taskId) < selectedIds.indexOf(missingCritical.taskId), "tasks with priority predictions precede missing-priority fallback tasks");
  check(selectedIds.indexOf(missingCritical.taskId) < selectedIds.indexOf(overdueHigh.taskId), "CRITICAL severity precedes HIGH on fallback ordering");
  check(selectedIds.indexOf(overdueHigh.taskId) < selectedIds.indexOf(futureHighA.taskId), "overdue task precedes non-overdue severity tie");
  check(selectedIds.indexOf(futureHighA.taskId) < selectedIds.indexOf(futureHighB.taskId), "stable taskId breaks complete ordering ties");
  const selectedAgain = await selectPlanningTasks(controller, selectionHorizon);
  check(JSON.stringify(selectedIds) === JSON.stringify(selectedAgain.map((task) => task.taskId)), "task ordering is deterministic across repeated selection");
  check(selected.find((task) => task.id === partialOverlap.id).effectiveStart.getTime() === selectionHorizon.horizonStart.getTime(), "effective task start is clipped to the horizon");
  const adminSelected = await selectPlanningTasks(admin, selectionHorizon);
  check(adminSelected.some((task) => task.taskId.endsWith("OUTSIDE")), "Admin follows existing unrestricted scope semantics");

  const sortReference = new Date("2097-01-01T00:00:00Z");
  check(comparePlanningTasks({ ...priorityHigh, predictions: [{ priorityScore: 10 }] }, { ...priorityLow, predictions: [{ priorityScore: 5 }] }, sortReference) < 0, "ordering comparator prefers higher AI priority");
  const windows = [
    candidate(1, "2094-01-01T03:00:00Z", "2094-01-01T04:00:00Z", { affectedTrainMinutes: 5, totalTrainsAffected: 2, availabilityScore: 99 }),
    candidate(2, "2094-01-01T02:00:00Z", "2094-01-01T03:00:00Z", { affectedTrainMinutes: 3, totalTrainsAffected: 3, availabilityScore: 80 }),
    candidate(3, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z", { affectedTrainMinutes: 3, totalTrainsAffected: 2, availabilityScore: 90 }),
  ].sort(compareCorridorCandidates);
  check(windows.map(({ id }) => id).join(",") === "3,2,1", "corridor candidates sort by minutes, trains, availability, then start");
  check(intervalsOverlap(new Date(0), new Date(10), new Date(9), new Date(20)), "half-open overlap detects intersecting intervals");
  check(!intervalsOverlap(new Date(0), new Date(10), new Date(10), new Date(20)), "half-open overlap permits touching intervals");
  check(intervalFits(new Date(1), new Date(9), new Date(0), new Date(10)), "effective-window fit accepts contained interval");
  const conflictBlocks = [{ sectionId: 1, startTime: new Date(0), endTime: new Date(10), resources: [{ resourceId: 10 }] }];
  check(hasSectionConflict(conflictBlocks, 1, new Date(5), new Date(15)), "same-section overlap is detected");
  check(!hasSectionConflict(conflictBlocks, 2, new Date(5), new Date(15)), "different sections may overlap");
  check(hasResourceConflict(conflictBlocks, 10, new Date(5), new Date(15)), "overlapping resource assignment is detected");
  check(!deriveBlockTypes({ trafficBlockRequired: false, powerBlockRequired: true, disconnectionRequired: true, towerWagonRequired: true }).includes("TOWER_WAGON"), "tower wagon is excluded from blockTypes");

  let allocation = allocateBaselineResources({
    resourceMatchAnalysis: resourceMatch(1, [{ id: 10, probability: 0.91 }, { id: 11, probability: 0.82 }]),
    selectedBlocks: conflictBlocks,
    startTime: new Date(5),
    endTime: new Date(15),
  });
  check(allocation.ok && allocation.resources[0].resourceId === 11, "allocator skips a conflicting top resource and selects the next candidate");
  allocation = allocateBaselineResources({
    resourceMatchAnalysis: resourceMatch(1, [{ id: 10, probability: 0.91 }]),
    selectedBlocks: conflictBlocks,
    startTime: new Date(5),
    endTime: new Date(15),
  });
  check(!allocation.ok && allocation.reasonCode === "RESOURCE_CONFLICT", "allocator distinguishes plan-local RESOURCE_CONFLICT");
  allocation = allocateBaselineResources({
    resourceMatchAnalysis: resourceMatch(1, []), selectedBlocks: [], startTime: new Date(5), endTime: new Date(15),
  });
  check(!allocation.ok && allocation.reasonCode === "NO_AVAILABLE_RESOURCE", "allocator distinguishes missing resources");

  const firstTask = plannerTask({ requestedDurationMin: 60 });
  const firstCandidates = [
    candidate(101, "2094-01-01T00:00:00Z", "2094-01-01T01:00:00Z"),
    candidate(102, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z"),
    candidate(103, "2094-01-01T02:00:00Z", "2094-01-01T03:00:00Z"),
  ];
  const analyzedCandidates = [];
  let result = await runBaselinePlanner({ user: controller, tasks: [firstTask] }, { dependencies: {
    generateCorridorAnalysis: async () => ({ id: 1, corridorAvailabilityScore: 90, candidateWindows: firstCandidates }),
    generateResourceMatchAnalysis: async (_user, input) => input.corridorCandidateWindowId === 101 ? resourceMatch(101, []) : resourceMatch(input.corridorCandidateWindowId, [{ id: 20, probability: 0.9 }]),
    analyzeCandidateBlock: async (_user, input) => { analyzedCandidates.push(input.corridorCandidateWindowId); return blockAnalysis(input.corridorCandidateWindowId, 60); },
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.blocks.length === 1 && result.blocks[0].startTime.getTime() === firstCandidates[1].startTime.getTime(), "first feasible candidate is selected after an infeasible first window");
  check(analyzedCandidates.join(",") === "102", "planner stops before a later feasible candidate");

  let retryCorridorCalls = 0;
  const retryTask = plannerTask({ id: 2, taskId: "TASK_RETRY", requestedDurationMin: 120 });
  result = await runBaselinePlanner({ user: controller, tasks: [retryTask] }, { dependencies: {
    generateCorridorAnalysis: async (_user, input) => {
      retryCorridorCalls += 1;
      const start = "2094-01-01T00:00:00Z";
      const end = input.blockDurationMin === 120 ? "2094-01-01T02:00:00Z" : "2094-01-01T02:15:00Z";
      return { id: retryCorridorCalls, corridorAvailabilityScore: 90, candidateWindows: [candidate(200 + retryCorridorCalls, start, end)] };
    },
    generateResourceMatchAnalysis: async (_user, input) => resourceMatch(input.corridorCandidateWindowId, [{ id: 21, probability: 0.9 }]),
    analyzeCandidateBlock: async (_user, input) => blockAnalysis(input.corridorCandidateWindowId, 135),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(retryCorridorCalls === 2, "duration-adjusted corridor analysis retries exactly once");
  check(result.blocks[0].reservedDurationMin === 135 && result.blocks[0].endTime.toISOString() === "2094-01-01T02:15:00.000Z", "predicted duration becomes reservation and final end time");

  const sectionTaskA = plannerTask({ id: 3, taskId: "TASK_A", sectionId: 30, requestedDurationMin: 120 });
  const sectionTaskB = plannerTask({ id: 4, taskId: "TASK_B", sectionId: 30, requestedDurationMin: 120 });
  let sectionConflictResourceCalls = 0;
  result = await runBaselinePlanner({ user: controller, tasks: [sectionTaskA, sectionTaskB] }, { dependencies: {
    generateCorridorAnalysis: async (_user, input) => ({ id: input.sectionId + Math.random(), corridorAvailabilityScore: 90, candidateWindows: input.sectionId === 30 && sectionConflictResourceCalls === 0 ? [candidate(301, "2094-01-01T01:00:00Z", "2094-01-01T03:00:00Z")] : [candidate(302, "2094-01-01T02:00:00Z", "2094-01-01T04:00:00Z"), candidate(303, "2094-01-01T04:00:00Z", "2094-01-01T06:00:00Z")] }),
    generateResourceMatchAnalysis: async (_user, input) => { sectionConflictResourceCalls += 1; return resourceMatch(input.corridorCandidateWindowId, [{ id: 30 + input.corridorCandidateWindowId, probability: 0.9 }]); },
    analyzeCandidateBlock: async (_user, input) => blockAnalysis(input.corridorCandidateWindowId, 120),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.blocks.length === 2 && result.blocks[1].startTime.toISOString() === "2094-01-01T04:00:00.000Z", "same-section conflict rejects overlap and permits the next touching window");

  const differentA = plannerTask({ id: 5, taskId: "DIFF_A", sectionId: 40 });
  const differentB = plannerTask({ id: 6, taskId: "DIFF_B", sectionId: 41 });
  result = await runBaselinePlanner({ user: controller, tasks: [differentA, differentB] }, { dependencies: {
    generateCorridorAnalysis: async (_user, input) => ({ id: input.sectionId, corridorAvailabilityScore: 90, candidateWindows: [candidate(input.sectionId, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z")] }),
    generateResourceMatchAnalysis: async (_user, input) => resourceMatch(input.corridorCandidateWindowId, [{ id: input.corridorCandidateWindowId, probability: 0.9 }]),
    analyzeCandidateBlock: async (_user, input) => blockAnalysis(input.corridorCandidateWindowId),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.blocks.length === 2 && result.blocks[0].startTime.getTime() === result.blocks[1].startTime.getTime(), "different-section blocks may overlap without a shared resource");

  const resourceA = plannerTask({ id: 7, taskId: "RES_A", sectionId: 50 });
  const resourceB = plannerTask({ id: 8, taskId: "RES_B", sectionId: 51 });
  result = await runBaselinePlanner({ user: controller, tasks: [resourceA, resourceB] }, { dependencies: {
    generateCorridorAnalysis: async (_user, input) => ({ id: input.sectionId, corridorAvailabilityScore: 90, candidateWindows: [candidate(input.sectionId, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z")] }),
    generateResourceMatchAnalysis: async (_user, input) => resourceMatch(input.corridorCandidateWindowId, input.corridorCandidateWindowId === 50 ? [{ id: 60, probability: 0.91 }] : [{ id: 60, probability: 0.91 }, { id: 61, probability: 0.82 }]),
    analyzeCandidateBlock: async (_user, input) => blockAnalysis(input.corridorCandidateWindowId),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.blocks[1].resources[0].resourceId === 61, "resource double-book protection chooses a conflict-free alternative");
  result = await runBaselinePlanner({ user: controller, tasks: [resourceA, resourceB] }, { dependencies: {
    generateCorridorAnalysis: async (_user, input) => ({ id: input.sectionId, corridorAvailabilityScore: 90, candidateWindows: [candidate(input.sectionId, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z")] }),
    generateResourceMatchAnalysis: async (_user, input) => resourceMatch(input.corridorCandidateWindowId, [{ id: 60, probability: 0.91 }]),
    analyzeCandidateBlock: async (_user, input) => blockAnalysis(input.corridorCandidateWindowId),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.blocks.length === 1 && result.unscheduledTasks[0].reasonCode === "RESOURCE_CONFLICT", "planner persists RESOURCE_CONFLICT when no alternative resource exists");
  check(result.blocks.length + result.unscheduledTasks.length === 2, "every eligible task is represented exactly once as scheduled or unscheduled");

  result = await runBaselinePlanner({ user: controller, tasks: [plannerTask({ id: 13, taskId: "NO_RESOURCE" })] }, { dependencies: {
    generateCorridorAnalysis: async () => ({ id: 83, corridorAvailabilityScore: 90, candidateWindows: [candidate(83, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z")] }),
    generateResourceMatchAnalysis: async () => resourceMatch(83, []),
    analyzeCandidateBlock: async () => blockAnalysis(83),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.unscheduledTasks[0].reasonCode === "NO_AVAILABLE_RESOURCE", "planner persists NO_AVAILABLE_RESOURCE when Stage 13 has no usable candidate");

  let trafficInterval;
  result = await runBaselinePlanner({ user: controller, tasks: [plannerTask({ id: 9, taskId: "TRAFFIC", requestedDurationMin: 120 })] }, { dependencies: {
    generateCorridorAnalysis: async () => ({ id: 70, corridorAvailabilityScore: 90, candidateWindows: [candidate(70, "2094-01-01T01:00:00Z", "2094-01-01T04:00:00Z")] }),
    generateResourceMatchAnalysis: async () => resourceMatch(70, [{ id: 70, probability: 0.9 }]),
    analyzeCandidateBlock: async () => blockAnalysis(70, 132),
    calculateTrafficImpact: async (_sectionId, start, end) => { trafficInterval = [start, end]; return { passengerTrainsAffected: 2, freightTrainsAffected: 1, affectedTrainMinutes: 11 }; },
  } });
  check(trafficInterval[1].toISOString() === "2094-01-01T03:12:00.000Z", "traffic impact is recalculated for the shorter final interval");
  check(result.blocks[0].affectedTrainMinutes === 11, "recalculated traffic metrics are stored in the in-memory block");

  const noPriorityTask = plannerTask({ id: 10, taskId: "NO_PRIORITY", priorityScore: null });
  result = await runBaselinePlanner({ user: controller, tasks: [noPriorityTask] }, { dependencies: {
    generateCorridorAnalysis: async () => ({ id: 80, candidateWindows: [] }),
    generateResourceMatchAnalysis: async () => resourceMatch(80, []),
    analyzeCandidateBlock: async () => blockAnalysis(80),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.warnings.some((warning) => warning.code === "TASK_MISSING_PRIORITY_PREDICTION"), "missing priority emits a warning without dropping the task");
  check(result.unscheduledTasks[0].reasonCode === "NO_CORRIDOR_WINDOW", "no candidate persists NO_CORRIDOR_WINDOW intent");

  result = await runBaselinePlanner({ user: controller, tasks: [plannerTask({ id: 11, taskId: "DURATION_FAIL" })] }, { dependencies: {
    generateCorridorAnalysis: async () => ({ id: 81, candidateWindows: [candidate(81, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z")] }),
    generateResourceMatchAnalysis: async () => resourceMatch(81, [{ id: 81 }]),
    analyzeCandidateBlock: async () => blockAnalysis(81, null, { durationErrorCode: "AI_BAD_RESPONSE", durationErrorMessage: "bad" }),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.unscheduledTasks[0].reasonCode === "DURATION_ANALYSIS_FAILED" && result.technicalFailures.length > 0, "duration technical failure is explicit and marks partial intent");
  result = await runBaselinePlanner({ user: controller, tasks: [plannerTask({ id: 12, taskId: "DURATION_FIT", requestedDurationMin: 60, effectiveEnd: new Date("2094-01-01T02:00:00Z") })] }, { dependencies: {
    generateCorridorAnalysis: async () => ({ id: 82, candidateWindows: [candidate(82, "2094-01-01T01:00:00Z", "2094-01-01T02:00:00Z")] }),
    generateResourceMatchAnalysis: async () => resourceMatch(82, [{ id: 82 }]),
    analyzeCandidateBlock: async () => blockAnalysis(82, 90),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.unscheduledTasks[0].reasonCode === "DURATION_DOES_NOT_FIT", "unfittable prediction persists DURATION_DOES_NOT_FIT");
  result = await runBaselinePlanner({ user: controller, tasks: [plannerTask({ id: 14, taskId: "CORRIDOR_FAIL" })] }, { dependencies: {
    generateCorridorAnalysis: async () => { const error = new Error("mock corridor outage"); error.code = "AI_SERVICE_UNAVAILABLE"; error.expose = true; throw error; },
    generateResourceMatchAnalysis: async () => resourceMatch(84, []),
    analyzeCandidateBlock: async () => blockAnalysis(84),
    calculateTrafficImpact: zeroTraffic,
  } });
  check(result.unscheduledTasks[0].reasonCode === "CORRIDOR_ANALYSIS_FAILED" && result.technicalFailures.length === 1, "corridor technical failure is preserved and marks partial intent");

  const persistenceTask = selected[0];
  const resource = await prisma.resource.create({
    data: {
      resourceId: `${prefix}RESOURCE_PERSIST`,
      resourceType: "MAINTENANCE_CREW",
      department: "ENGINEERING",
      baseStationId: stations[0].id,
      skills: [],
      capacity: 10,
    },
  });
  resourceIds.push(resource.id);
  const persistenceRun = await prisma.planningRun.create({ data: {
    planningType: "WEEKLY", strategy: "BALANCED", horizonStart: new Date("2097-01-01T00:00:00Z"), horizonEnd: new Date("2097-01-02T00:00:00Z"), status: "RUNNING", createdByUserId: controller.id, startedAt: new Date(),
  } });
  planningRunIds.push(persistenceRun.id);
  const persistedPlan = await persistBaselinePlan(persistenceRun.id, {
    blocks: [{
      sectionId: persistenceTask.sectionId,
      startTime: new Date("2097-01-01T01:00:00Z"), endTime: new Date("2097-01-01T02:00:00Z"), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, overrunProbability: 0.1, overrunRiskClass: "LOW", corridorAvailabilityScore: 90, passengerTrainsAffected: 0, freightTrainsAffected: 0, affectedTrainMinutes: 0, corridorAnalysisId: null, resourceMatchAnalysisId: null, blockAnalysisId: null, tasks: [{ id: persistenceTask.id }], resources: [{ resourceId: resource.id, availabilityProbability: 0.9 }],
    }],
    unscheduledTasks: [{ task: { id: partialOverlap.id }, reasonCode: "NO_AVAILABLE_RESOURCE", reasonMessage: "none" }],
  });
  check(persistedPlan.kind === "BASELINE" && persistedPlan.plannerEngine === "BASELINE_HEURISTIC" && persistedPlan.plannerVersion === "baseline-v1" && persistedPlan.status === "DRAFT", "baseline plan metadata persists exactly");
  check(persistedPlan.blocks.length === 1 && persistedPlan.blocks[0].tasks.length === 1 && persistedPlan.unscheduled.length === 1, "Plan, MaintenanceBlock, BlockTask, BlockResource, and unscheduled task persist atomically");

  const succeededWithUnscheduled = await createPlanningRun(controller, {
    planningType: "WEEKLY", strategy: "BALANCED", horizonStart: new Date("2093-02-01T00:00:00Z"), horizonEnd: new Date("2093-02-02T00:00:00Z"),
  }, {
    selector: async () => [persistenceTask],
    planner: async () => ({ blocks: [], unscheduledTasks: [{ task: persistenceTask, reasonCode: "NO_AVAILABLE_RESOURCE", reasonMessage: "none" }], warnings: [], technicalFailures: [] }),
  });
  planningRunIds.push(succeededWithUnscheduled.id);
  check(succeededWithUnscheduled.status === "SUCCEEDED" && succeededWithUnscheduled.plans[0].unscheduled.length === 1, "legitimate infeasibility remains a SUCCEEDED run");

  const partialRun = await createPlanningRun(controller, {
    planningType: "WEEKLY", strategy: "BALANCED", horizonStart: new Date("2093-01-01T00:00:00Z"), horizonEnd: new Date("2093-01-02T00:00:00Z"),
  }, {
    selector: async () => [persistenceTask],
    planner: async () => ({ blocks: [], unscheduledTasks: [{ task: persistenceTask, reasonCode: "DURATION_ANALYSIS_FAILED", reasonMessage: "mock" }], warnings: [], technicalFailures: [{ taskId: persistenceTask.taskId, stage: "DURATION_ANALYSIS", reasonCode: "DURATION_ANALYSIS_FAILED", errorCode: "AI_BAD_RESPONSE" }] }),
  });
  planningRunIds.push(partialRun.id);
  check(partialRun.status === "PARTIAL" && partialRun.plans[0].unscheduled.length === 1, "technical per-task failure produces a persisted usable PARTIAL run");

  let fatalRunId;
  try {
    await createPlanningRun(controller, {
      planningType: "WEEKLY", strategy: "BALANCED", horizonStart: new Date("2092-01-01T00:00:00Z"), horizonEnd: new Date("2092-01-02T00:00:00Z"),
    }, { selector: async () => [], planner: async () => ({ blocks: [], unscheduledTasks: [], warnings: [], technicalFailures: [] }), persister: async () => { throw new Error("simulated persistence failure"); } });
  } catch {
    const fatal = await prisma.planningRun.findFirst({ where: { createdByUserId: controller.id, horizonStart: new Date("2092-01-01T00:00:00Z") }, orderBy: { id: "desc" } });
    fatalRunId = fatal.id;
    planningRunIds.push(fatal.id);
    check(fatal.status === "FAILED", "fatal persistence error finalizes PlanningRun as FAILED");
    check(await prisma.plan.count({ where: { planningRunId: fatal.id } }) === 0, "fatal persistence error leaves no partial Plan graph");
  }
  check(Boolean(fatalRunId), "fatal persistence failure was observed");

  let taskLimitError;
  try {
    await createPlanningRun(controller, {
      planningType: "WEEKLY", strategy: "BALANCED", horizonStart: new Date("2091-01-01T00:00:00Z"), horizonEnd: new Date("2091-01-02T00:00:00Z"),
    }, { selector: async () => [persistenceTask, partialOverlap], config: { maxTasksPerRun: 1 } });
  } catch (error) {
    taskLimitError = error;
    const limited = await prisma.planningRun.findFirst({ where: { createdByUserId: controller.id, horizonStart: new Date("2091-01-01T00:00:00Z") }, orderBy: { id: "desc" } });
    planningRunIds.push(limited.id);
    check(limited.status === "FAILED" && limited.errorCode === "PLANNING_TASK_LIMIT_EXCEEDED", "task safety limit fails the run with a controlled code");
  }
  check(taskLimitError?.status === 400, "task safety limit returns a controlled request error");

  const atomicRun = await prisma.planningRun.create({ data: {
    planningType: "WEEKLY", strategy: "BALANCED", horizonStart: new Date("2090-01-01T00:00:00Z"), horizonEnd: new Date("2090-01-02T00:00:00Z"), status: "RUNNING", createdByUserId: controller.id, startedAt: new Date(),
  } });
  planningRunIds.push(atomicRun.id);
  let atomicFailure = false;
  try {
    await persistBaselinePlan(atomicRun.id, {
      blocks: [{
        sectionId: persistenceTask.sectionId,
        startTime: new Date("2090-01-01T01:00:00Z"), endTime: new Date("2090-01-01T02:00:00Z"), blockTypes: [], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, overrunProbability: null, overrunRiskClass: null, corridorAvailabilityScore: null, passengerTrainsAffected: 0, freightTrainsAffected: 0, affectedTrainMinutes: 0, corridorAnalysisId: null, resourceMatchAnalysisId: null, blockAnalysisId: null, tasks: [{ id: persistenceTask.id }], resources: [{ resourceId: 2147483647, availabilityProbability: null }],
      }],
      unscheduledTasks: [],
    });
  } catch {
    atomicFailure = true;
  }
  check(atomicFailure && await prisma.plan.count({ where: { planningRunId: atomicRun.id } }) === 0, "nested Plan graph persistence rolls back atomically on child failure");

  const e2eTask = await createTask({
    asset: mainAsset,
    suffix: "E2E",
    dueDate: "2096-01-02T00:00:00Z",
    earliestStart: "2096-01-01T00:00:00Z",
    latestFinish: "2096-01-01T06:00:00Z",
    requestedDurationMin: 60,
    requestedCrewSize: 8,
    trafficBlockRequired: true,
    powerBlockRequired: true,
    towerWagonRequired: true,
  });
  await prisma.maintenancePrediction.create({ data: { maintenanceTaskId: e2eTask.id, status: "SUCCEEDED", trigger: "MANUAL_REFRESH", priorityScore: 95, priorityModelVersion: "priority-v1" } });
  const crew = await prisma.resource.create({ data: { resourceId: `${prefix}CREW`, resourceType: "MAINTENANCE_CREW", department: "ENGINEERING", baseStationId: stations[0].id, skills: [], capacity: 10, status: "AVAILABLE" } });
  const tower = await prisma.resource.create({ data: { resourceId: `${prefix}TOWER`, resourceType: "TOWER_WAGON", department: "ENGINEERING", baseStationId: stations[0].id, skills: [], capacity: 1, status: "AVAILABLE" } });
  resourceIds.push(crew.id, tower.id);
  await prisma.resourceAvailability.createMany({ data: [
    { resourceId: crew.id, availableFrom: new Date("2096-01-01T00:00:00Z"), availableTo: new Date("2096-01-01T06:00:00Z") },
    { resourceId: tower.id, availableFrom: new Date("2096-01-01T00:00:00Z"), availableTo: new Date("2096-01-01T06:00:00Z") },
  ] });
  const taskBefore = await prisma.maintenanceTask.findUnique({ where: { id: e2eTask.id }, select: { status: true } });
  const resourcesBefore = await prisma.resource.findMany({ where: { id: { in: [crew.id, tower.id] } }, select: { id: true, status: true }, orderBy: { id: "asc" } });
  const availabilityBefore = await prisma.resourceAvailability.count({ where: { resourceId: { in: [crew.id, tower.id] } } });
  const callsBefore = { corridorCalls, resourceCalls, durationCalls, overrunCalls };
  response = await expectStatus(201, "/api/v1/planning/runs", { method: "POST", cookie: controllerCookie, body: {
    planningType: "WEEKLY", startDate: "2096-01-01T00:00:00Z", endDate: "2096-01-01T06:00:00Z", strategy: "BALANCED", maxSolverTimeSeconds: 40,
  } });
  const e2eRunId = response.body.data.runId;
  planningRunPublicIds.push(e2eRunId);
  check(response.body.data.status === "SUCCEEDED" && response.body.data.baselinePlan.scheduledTasks === 1, "Node-to-mocked-AI-to-PostgreSQL planning E2E succeeds");
  check(corridorCalls - callsBefore.corridorCalls === 2, "real orchestration performs exactly one duration-adjusted corridor retry");
  check(resourceCalls > callsBefore.resourceCalls && durationCalls > callsBefore.durationCalls && overrunCalls > callsBefore.overrunCalls, "Stage 13 and Stage 14 internal services are called by the planner");
  response = await expectStatus(200, `/api/v1/planning/runs/${e2eRunId}/baseline`, { cookie: controllerCookie });
  const e2eBlock = response.body.data.blocks[0];
  check(e2eBlock.requestedDurationMin === 60 && e2eBlock.predictedDurationMin === 75 && e2eBlock.reservedDurationMin === 75, "API exposes requested, predicted, and reserved durations independently");
  check(new Date(e2eBlock.endTime).getTime() - new Date(e2eBlock.startTime).getTime() === 75 * 60_000, "persisted block interval equals predicted reservation duration");
  check(e2eBlock.taskIds.length === 1 && e2eBlock.taskIds[0] === e2eTask.taskId, "baseline persists exactly one task per block");
  check(e2eBlock.resourceIds.includes(crew.resourceId) && e2eBlock.resourceIds.includes(tower.resourceId), "plan-local resource assignments are exposed by public resource ID");
  check(e2eBlock.blockTypes.includes("TRAFFIC") && e2eBlock.blockTypes.includes("POWER") && !e2eBlock.blockTypes.includes("TOWER_WAGON"), "blockTypes contain only operational block requirements");
  check(e2eBlock.provenance.corridorAnalysisId && e2eBlock.provenance.resourceMatchAnalysisId && e2eBlock.provenance.blockAnalysisId, "Stage 12-14 provenance identifiers persist");
  const taskAfter = await prisma.maintenanceTask.findUnique({ where: { id: e2eTask.id }, select: { status: true } });
  const resourcesAfter = await prisma.resource.findMany({ where: { id: { in: [crew.id, tower.id] } }, select: { id: true, status: true }, orderBy: { id: "asc" } });
  const availabilityAfter = await prisma.resourceAvailability.count({ where: { resourceId: { in: [crew.id, tower.id] } } });
  check(taskBefore.status === "VALIDATED" && taskAfter.status === "VALIDATED", "baseline planning never transitions MaintenanceTask to PLANNED");
  check(JSON.stringify(resourcesBefore) === JSON.stringify(resourcesAfter), "Resource.status remains unchanged");
  check(availabilityBefore === availabilityAfter, "ResourceAvailability remains unchanged");
  const storedE2E = await getBaselinePlan(controller, e2eRunId);
  check(storedE2E.blocks.length === 1 && storedE2E.unscheduled.length === 0, "GET baseline reads stored plan without rerunning models");
  check(await prisma.plan.count({ where: { planningRunId: storedE2E.planningRunId, kind: "BASELINE" } }) === 1, "one BASELINE plan exists per PlanningRun");
  const optimizedCompatibility = await prisma.plan.create({ data: { planningRunId: storedE2E.planningRunId, kind: "OPTIMIZED", plannerEngine: "CP_SAT", status: "DRAFT", plannerVersion: "stage16-schema-check" } });
  check(Boolean(optimizedCompatibility.id), "same PlanningRun schema accepts a future OPTIMIZED plan");
  await prisma.plan.delete({ where: { id: optimizedCompatibility.id } });

  console.log(`Stage 15 verification passed (${checks} checks, mocked AI plus PostgreSQL persistence).`);
} finally {
  restoreEnvironment("AI_SERVICE_URL", originalEnvironment.AI_SERVICE_URL);
  restoreEnvironment("AI_REQUEST_TIMEOUT_MS", originalEnvironment.AI_REQUEST_TIMEOUT_MS);
  restoreEnvironment("PLANNING_MAX_TASKS_PER_RUN", originalEnvironment.PLANNING_MAX_TASKS_PER_RUN);
  await Promise.all([close(backendServer), close(upstreamServer)]);
  if (planningRunIds.length || planningRunPublicIds.length) {
    await prisma.planningRun.deleteMany({
      where: {
        OR: [
          ...(planningRunIds.length ? [{ id: { in: planningRunIds } }] : []),
          ...(planningRunPublicIds.length
            ? [{ runId: { in: planningRunPublicIds } }]
            : []),
        ],
      },
    });
  }
  if (sectionIds.length) {
    await prisma.candidateBlockAnalysis.deleteMany({ where: { sectionId: { in: sectionIds } } });
    await prisma.resourceMatchAnalysis.deleteMany({ where: { sectionId: { in: sectionIds } } });
    await prisma.corridorAnalysis.deleteMany({ where: { sectionId: { in: sectionIds } } });
  }
  if (resourceIds.length) {
    await prisma.resourceAvailability.deleteMany({ where: { resourceId: { in: resourceIds } } });
    await prisma.resource.deleteMany({ where: { id: { in: resourceIds } } });
  }
  if (taskIds.length) {
    await prisma.maintenancePrediction.deleteMany({ where: { maintenanceTaskId: { in: taskIds } } });
    await prisma.maintenanceTask.deleteMany({ where: { id: { in: taskIds } } });
  }
  if (assetIds.length) await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  if (sectionIds.length) await prisma.section.deleteMany({ where: { id: { in: sectionIds } } });
  if (stationIds.length) await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  await prisma.$disconnect();
}
