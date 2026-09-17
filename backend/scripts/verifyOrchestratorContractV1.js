import "dotenv/config";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { once } from "node:events";
import axios, { AxiosError } from "axios";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { getOrchestratorConfig } from "../src/config/orchestrator.js";
import { createOrchestratorClient } from "../src/services/orchestrator/orchestratorClient.js";
import { validatePlanningResponse } from "../src/services/orchestrator/planningContractValidation.js";
import {
  buildPlanningRequest,
  loadPlanningSnapshot,
} from "../src/services/orchestrator/planningRequestMapper.js";

const required = ["DATABASE_URL", "JWT_SECRET", "DEMO_USER_PASSWORD", "ML_ORCHESTRATOR_API_KEY"];
for (const name of required) {
  if (!process.env[name]) throw new Error(`${name} is required for orchestrator verification`);
}

let checks = 0;
let server;
const check = (condition, message) => {
  if (!condition) throw new Error(message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const listen = async (target) => {
  target.listen(0, "127.0.0.1");
  await once(target, "listening");
  return target.address().port;
};
const close = (target) => target?.listening
  ? new Promise((resolve, reject) => target.close((error) => error ? reject(error) : resolve()))
  : Promise.resolve();
const request = async (baseUrl, pathname, { cookie, method = "GET", body } = {}) => {
  const response = await fetch(`${baseUrl}${pathname}`, {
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

const seedPlanningTasks = async () => {
  const [admin, controller, assets] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { email: "admin@example.com" } }),
    prisma.user.findUniqueOrThrow({ where: { email: "controller@example.com" } }),
    prisma.asset.findMany({
      where: { assetId: { in: ["ENG_TRACK_001", "ENG_BRIDGE_003", "ST_SIGNAL_014", "TRD_OHE_021"] } },
    }),
  ]);
  const byId = new Map(assets.map((asset) => [asset.assetId, asset]));
  check(byId.size === 4, "seed contains ENGINEERING, ST, and TRD planning assets across multiple sections");

  const specifications = [
    ["E2E_PLAN_ENG", "ENG_TRACK_001", "ENGINEERING", "TRACK_TAMPING", "HIGH", 4, "TAMPING_MACHINE", false],
    ["E2E_PLAN_ENG_BRIDGE", "ENG_BRIDGE_003", "ENGINEERING", "BRIDGE_MAINTENANCE", "MEDIUM", 2, null, false],
    ["E2E_PLAN_ST", "ST_SIGNAL_014", "ST", "SIGNAL_MAINTENANCE", "MEDIUM", 3, null, false],
    ["E2E_PLAN_TRD", "TRD_OHE_021", "TRD", "OHE_MAINTENANCE", "CRITICAL", 4, null, true],
  ];
  for (const [taskId, assetId, department, workType, defectSeverity, crew, machine, tower] of specifications) {
    const asset = byId.get(assetId);
    const data = {
      assetId: asset.id,
      sectionId: asset.sectionId,
      department,
      workType,
      defectSeverity,
      dueDate: new Date("2026-09-03T00:00:00.000Z"),
      earliestStart: new Date("2026-09-01T18:30:00.000Z"),
      latestFinish: new Date("2026-09-02T00:30:00.000Z"),
      requestedDurationMin: 60,
      requestedCrewSize: crew,
      trafficBlockRequired: true,
      machineRequired: machine,
      disconnectionRequired: department !== "ENGINEERING",
      powerBlockRequired: department === "TRD",
      towerWagonRequired: tower,
      remarks: "Orchestrator V1 E2E verification fixture",
      status: "VALIDATED",
      sourceSystem: "SYNTHETIC",
      requestedByUserId: admin.id,
      validatedAt: new Date("2026-09-01T12:00:00.000Z"),
      validatedByUserId: controller.id,
    };
    await prisma.maintenanceTask.upsert({
      where: { taskId },
      update: data,
      create: { taskId, ...data },
    });
  }
  return { admin, controller };
};

const orchestratorFetch = async (config, requestBody, overrides = {}) => {
  const response = await fetch(`${config.baseUrl}/api/v1/orchestrate`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${overrides.apiKey ?? config.apiKey}`,
      "content-type": "application/json",
      "x-contract-version": overrides.contractVersion ?? "1.0",
      "x-request-id": overrides.requestId ?? requestBody.requestId,
    },
    body: JSON.stringify(requestBody),
  });
  return { status: response.status, body: await response.json() };
};

try {
  const config = getOrchestratorConfig();
  check(config.timeoutMs === Number(process.env.ML_ORCHESTRATOR_TIMEOUT_MS || 120000), "configuration parses orchestrator timeout");
  let rejected = false;
  try {
    getOrchestratorConfig({ ML_ORCHESTRATOR_API_KEY: "", ML_ORCHESTRATOR_BASE_URL: "file:///bad" });
  } catch (error) {
    rejected = error.code === "ORCHESTRATOR_CONFIGURATION_ERROR";
  }
  check(rejected, "invalid or secretless orchestrator configuration is rejected");

  const client = createOrchestratorClient(config);
  const health = await client.health();
  check(health.status === "READY", "real orchestrator health is READY");
  check(health.components.length === 8 && health.components.every((item) => item.status === "READY"), "all six models, CP-SAT, and orchestrator report READY");

  const { admin } = await seedPlanningTasks();
  const planningStart = new Date("2026-09-01T18:30:00.000Z");
  const planningEnd = new Date("2026-09-02T00:30:00.000Z");
  const snapshot = await loadPlanningSnapshot({ user: admin, planningStart, planningEnd });
  const canonicalRequest = buildPlanningRequest(snapshot);
  check(canonicalRequest.maintenanceTasks.length >= 3 && canonicalRequest.resources.length >= 5, "Node maps canonical database data into the complete frozen V1 request");
  check(new Set(canonicalRequest.maintenanceTasks.map((task) => task.department)).size === 3, "mapped request includes ENGINEERING, ST, and TRD work");

  let response = await orchestratorFetch(config, canonicalRequest, { apiKey: "definitely-wrong" });
  check(response.status === 401 && response.body.error?.code === "AUTHENTICATION_FAILED", "Bearer authentication is mandatory and safely mapped");
  response = await orchestratorFetch(config, canonicalRequest, { contractVersion: "0.9" });
  check(response.status === 422 && response.body.error?.code === "INVALID_INPUT", "X-Contract-Version is enforced");
  response = await orchestratorFetch(config, canonicalRequest, { requestId: randomUUID() });
  check(response.status === 400 && response.body.error?.code === "INVALID_INPUT", "X-Request-Id must match the request body");

  const first = await orchestratorFetch(config, canonicalRequest);
  check(first.status === 200 && first.body.status === "SUCCESS", "real six-model plus CP-SAT orchestration returns SUCCESS");
  check(first.body.components.length === 7 && first.body.components.every((item) => item.status === "SUCCEEDED"), "Models 1-6 and CP-SAT all execute successfully");
  check(!first.body.warnings.some((warning) => warning.code === "FALLBACK_USED"), "real model execution completes without fallback warnings");
  check(first.body.recommendedBlocks.every((block) => block.resourceAssignments.length > 0), "SUCCESS blocks contain resource assignments");
  const requiredCrew = new Map(canonicalRequest.maintenanceTasks.map((task) => [task.taskId, task.requestedCrewSize]));
  check(first.body.recommendedBlocks.every((block) => block.maintenanceTaskIds.every((taskId) =>
    !requiredCrew.get(taskId) || block.resourceAssignments.some((item) => item.role === "CREW" && item.units >= requiredCrew.get(taskId)),
  )), "scheduled tasks satisfy requested crew sizes");
  const taskById = new Map(canonicalRequest.maintenanceTasks.map((task) => [task.taskId, task]));
  const resourceById = new Map(canonicalRequest.resources.map((resource) => [resource.resourceId, resource]));
  check(first.body.recommendedBlocks.every((block) => block.maintenanceTaskIds.every((taskId) => {
    const task = taskById.get(taskId);
    return !task.machineRequired || block.resourceAssignments.some((item) =>
      item.role === "MACHINE" && resourceById.get(item.resourceId)?.resourceType === task.machineRequired,
    );
  })), "scheduled machine requirements have matching machine assignments");
  check(first.body.recommendedBlocks.every((block) => block.maintenanceTaskIds.every((taskId) => {
    const task = taskById.get(taskId);
    return !task.towerWagonRequired || block.resourceAssignments.some((item) =>
      item.role === "TOWER_WAGON" && resourceById.get(item.resourceId)?.resourceType === "TOWER_WAGON",
    );
  })), "scheduled tower-wagon requirements have matching assignments");

  const invalidResponses = [
    ["wrong response requestId", (body) => { body.requestId = randomUUID(); }],
    ["wrong response schemaVersion", (body) => { body.schemaVersion = "2.0"; }],
    ["invalid response section reference", (body) => { body.recommendedBlocks[0].sectionId = 2147483647; }],
    ["invalid response task reference", (body) => { body.recommendedBlocks[0].maintenanceTaskIds[0] = "UNKNOWN_TASK"; }],
    ["invalid response resource reference", (body) => { body.recommendedBlocks[0].resourceAssignments[0].resourceId = "UNKNOWN_RESOURCE"; }],
    ["negative block duration", (body) => { body.recommendedBlocks[0].durationMin = -1; }],
    ["invalid block chronology", (body) => { body.recommendedBlocks[0].endTime = body.recommendedBlocks[0].startTime; }],
    ["response summary mismatch", (body) => { body.summary.totalMaintenanceTasks += 1; }],
    ["scheduled and unscheduled mismatch", (body) => { body.unscheduledTasks.push({ maintenanceTaskId: body.recommendedBlocks[0].maintenanceTaskIds[0], reasonCode: "CONSTRAINT_CONFLICT", message: "invalid duplicate disposition" }); }],
    ["malformed optimizer", (body) => { body.optimizer.solver = "OTHER"; }],
    ["malformed warning", (body) => { body.warnings.push({ code: "UNKNOWN", message: "bad warning", component: null, entityRefs: [] }); }],
  ];
  for (const [description, mutate] of invalidResponses) {
    const body = structuredClone(first.body);
    mutate(body);
    let rejectedResponse = false;
    try { validatePlanningResponse(body, canonicalRequest); }
    catch (error) { rejectedResponse = error.code === "INVALID_INPUT"; }
    check(rejectedResponse, `strict validator rejects ${description}`);
  }
  const repeated = await orchestratorFetch(config, canonicalRequest);
  check(repeated.status === 200 && JSON.stringify(repeated.body) === JSON.stringify(first.body), "same request ID and body return the idempotent cached response");

  const infeasible = structuredClone(canonicalRequest);
  infeasible.requestId = randomUUID();
  infeasible.requestedAt = new Date().toISOString();
  infeasible.resources = [];
  response = await orchestratorFetch(config, infeasible);
  check(response.status === 200 && response.body.status === "NO_FEASIBLE_SOLUTION", "infeasibility is a validated HTTP 200 business result");

  const badAuthClient = createOrchestratorClient({ ...config, apiKey: "wrong-key" });
  let authMapped = false;
  try { await badAuthClient.orchestrate({ ...canonicalRequest, requestId: randomUUID() }); }
  catch (error) { authMapped = error.code === "AUTHENTICATION_FAILED" && error.status === 502; }
  check(authMapped, "orchestrator authentication failures map to a safe Node error");

  const malformedClient = createOrchestratorClient(config, {
    transport: { post: async () => ({ data: { unexpected: true } }) },
  });
  let malformedMapped = false;
  try { await malformedClient.orchestrate({ ...canonicalRequest, requestId: randomUUID() }); }
  catch (error) { malformedMapped = error.code === "INVALID_INPUT" && error.status === 502; }
  check(malformedMapped, "malformed HTTP 200 orchestrator output is rejected before persistence");

  const offlineClient = createOrchestratorClient(config, {
    transport: { post: async () => { throw new AxiosError("offline", "ECONNREFUSED"); } },
    sleep: async () => {},
  });
  let offlineMapped = false;
  try { await offlineClient.orchestrate({ ...canonicalRequest, requestId: randomUUID() }); }
  catch (error) { offlineMapped = error.code === "DEPENDENCY_FAILED" && error.status === 503; }
  check(offlineMapped, "offline orchestrator is retried once and mapped to a safe dependency failure");

  let nonRetryableCalls = 0;
  const nonRetryableEnvelope = {
    schemaVersion: "1.0",
    requestId: canonicalRequest.requestId,
    status: "ERROR",
    generatedAt: new Date().toISOString(),
    error: {
      code: "MODEL_EXECUTION_FAILED",
      message: "controlled model failure",
      component: "MODEL_2",
      retryable: false,
      details: [],
    },
  };
  const nonRetryableClient = createOrchestratorClient(config, {
    transport: {
      post: async () => {
        nonRetryableCalls += 1;
        throw new AxiosError("model failure", "ERR_BAD_RESPONSE", {}, {}, {
          status: 503,
          statusText: "Service Unavailable",
          headers: {},
          config: {},
          data: nonRetryableEnvelope,
        });
      },
    },
    sleep: async () => {},
  });
  try { await nonRetryableClient.orchestrate(canonicalRequest); } catch {}
  check(nonRetryableCalls === 1, "non-retryable model failure is never retried");

  let calls = 0;
  let capturedHeaders;
  const transient = new AxiosError("timeout", "ECONNABORTED");
  const transport = {
    post: async (_url, body, options) => {
      calls += 1;
      capturedHeaders = options.headers;
      if (calls === 1) throw transient;
      return { data: { ...first.body, requestId: body.requestId } };
    },
    get: async () => ({ data: health }),
  };
  const retryRequest = { ...canonicalRequest, requestId: randomUUID() };
  await createOrchestratorClient(config, { transport, sleep: async () => {} }).orchestrate(retryRequest);
  check(calls === 2, "one and only one retry occurs for a transient timeout");
  check(capturedHeaders.Authorization === `Bearer ${config.apiKey}` && capturedHeaders["X-Contract-Version"] === "1.0" && capturedHeaders["X-Request-Id"] === retryRequest.requestId, "client sends Bearer auth and exact contract/correlation headers");

  server = http.createServer(app);
  const port = await listen(server);
  const baseUrl = `http://127.0.0.1:${port}`;
  const login = await request(baseUrl, "/api/v1/auth/login", {
    method: "POST",
    body: { email: "admin@example.com", password: process.env.DEMO_USER_PASSWORD },
  });
  check(login.status === 200, "demo ADMIN authenticates through the real Node API");
  const cookie = login.cookie.split(";", 1)[0];

  response = await request(baseUrl, "/api/v1/ai/health");
  check(response.status === 200 && response.body.data.service === "railway-ml-orchestrator" && response.body.data.aiService === "ready", "legacy-compatible Node AI health normalizes the real orchestrator health contract");
  response = await request(baseUrl, "/api/v1/ai/status", { cookie });
  check(response.status === 200 && Object.keys(response.body.data.models).length === 6 && Object.values(response.body.data.models).every((model) => model.loaded), "Node AI status derives all six model states from canonical /health");

  response = await request(baseUrl, "/api/v1/planning/runs", {
    method: "POST",
    body: { planningWindow: { start: planningStart.toISOString(), end: planningEnd.toISOString() } },
  });
  check(response.status === 401, "unauthenticated planning execution is rejected");
  const departmentLogin = await request(baseUrl, "/api/v1/auth/login", {
    method: "POST",
    body: { email: "engineering.user@example.com", password: process.env.DEMO_USER_PASSWORD },
  });
  const departmentCookie = departmentLogin.cookie.split(";", 1)[0];
  response = await request(baseUrl, "/api/v1/planning/runs", {
    cookie: departmentCookie,
    method: "POST",
    body: { planningWindow: { start: planningStart.toISOString(), end: planningEnd.toISOString() } },
  });
  check(response.status === 403, "department users cannot trigger organization-wide planning");
  response = await request(baseUrl, "/api/v1/planning/runs", {
    cookie,
    method: "POST",
    body: { planningWindow: { start: planningEnd.toISOString(), end: planningStart.toISOString() } },
  });
  check(response.status === 400, "invalid planning-window chronology is rejected");
  response = await request(baseUrl, "/api/v1/planning/runs", {
    cookie,
    method: "POST",
    body: { planningWindow: { start: "2035-01-01T00:00:00.000Z", end: "2035-01-01T06:00:00.000Z" } },
  });
  check(response.status === 409, "a valid window with no planning-ready tasks is rejected clearly");

  const controllerLogin = await request(baseUrl, "/api/v1/auth/login", {
    method: "POST",
    body: { email: "controller@example.com", password: process.env.DEMO_USER_PASSWORD },
  });
  const controllerCookie = controllerLogin.cookie.split(";", 1)[0];
  response = await request(baseUrl, "/api/v1/planning/runs", { cookie: controllerCookie });
  check(response.status === 200, "authorized controller can access planning runs in scope");
  const inaccessible = await prisma.planningRun.create({
    data: {
      requestId: randomUUID(),
      planningStart,
      planningEnd,
      division: "Out-of-scope division",
      zone: "Out-of-scope zone",
      requestedByUserId: admin.id,
      requestSnapshot: {},
    },
  });
  response = await request(baseUrl, `/api/v1/planning/runs/${inaccessible.id}`, { cookie: controllerCookie });
  check(response.status === 404, "controller cannot read an out-of-scope planning run");

  const originalBaseUrl = process.env.ML_ORCHESTRATOR_BASE_URL;
  const closedProbe = http.createServer();
  const closedPort = await listen(closedProbe);
  await close(closedProbe);
  process.env.ML_ORCHESTRATOR_BASE_URL = `http://127.0.0.1:${closedPort}`;
  response = await request(baseUrl, "/api/v1/planning/runs", {
    cookie,
    method: "POST",
    body: { planningWindow: { start: planningStart.toISOString(), end: planningEnd.toISOString() } },
  });
  if (originalBaseUrl === undefined) delete process.env.ML_ORCHESTRATOR_BASE_URL;
  else process.env.ML_ORCHESTRATOR_BASE_URL = originalBaseUrl;
  const failedRun = await prisma.planningRun.findFirst({
    where: { status: "FAILED", requestedByUserId: admin.id },
    orderBy: { id: "desc" },
    include: { blocks: true, unscheduledTasks: true },
  });
  check(response.status === 503 && failedRun?.failureCode === "DEPENDENCY_FAILED", "offline real Node call persists a safe FAILED run");
  check(failedRun.blocks.length === 0 && failedRun.unscheduledTasks.length === 0, "failed execution leaves no partial normalized planning result");

  response = await request(baseUrl, "/api/v1/planning/runs", {
    cookie,
    method: "POST",
    body: { planningWindow: { start: planningStart.toISOString(), end: planningEnd.toISOString() } },
  });
  check(response.status === 201 && response.body.data.status === "SUCCESS", "Node planning endpoint completes a real orchestrator run");
  const run = response.body.data;
  const databaseRun = await prisma.planningRun.findUniqueOrThrow({
    where: { id: run.planningRunId },
    include: { blocks: { include: { tasks: true, resourceAssignments: true } }, unscheduledTasks: true },
  });
  check(databaseRun.status === "SUCCESS" && databaseRun.responseSnapshot !== null, "PlanningRun and immutable response snapshot persist");
  check(databaseRun.blocks.length === run.recommendedBlocks.length && databaseRun.blocks.length > 0, "recommended blocks persist and reconcile with the DTO");
  check(databaseRun.blocks.length >= 2, "multiple recommended blocks persist in one atomic result");
  check(databaseRun.blocks.every((block) => block.tasks.length > 0), "normalized maintenance task assignments persist");
  check(databaseRun.blocks.every((block) => block.resourceAssignments.length > 0), "normalized resource assignments persist");
  check(databaseRun.unscheduledTasks.length === run.unscheduledTasks.length, "unscheduled task persistence reconciles when present or empty");

  response = await request(baseUrl, `/api/v1/planning/runs/${run.planningRunId}`, { cookie });
  check(response.status === 200 && response.body.data.planId === run.planId, "planning run read-back matches persisted plan");
  response = await request(baseUrl, `/api/v1/planning/runs/${run.planningRunId}`, { cookie: controllerCookie });
  check(response.status === 200, "controller can read an ADMIN-created result in the same authorized division");
  response = await request(baseUrl, `/api/v1/planning/runs/${run.planningRunId}/result`, { cookie });
  check(response.status === 200 && response.body.data.recommendedBlocks.length === databaseRun.blocks.length, "planning result read-back matches PostgreSQL");
  response = await request(baseUrl, "/api/v1/planning/runs", { cookie });
  check(response.status === 200 && response.body.data.items.some((item) => item.planningRunId === run.planningRunId), "planning run appears in scoped list results");

  const previousStatuses = new Map(snapshot.resources.map((resource) => [resource.id, resource.status]));
  await prisma.resource.updateMany({
    where: { id: { in: [...previousStatuses.keys()] } },
    data: { status: "OUT_OF_SERVICE" },
  });
  try {
    response = await request(baseUrl, "/api/v1/planning/runs", {
      cookie,
      method: "POST",
      body: { planningWindow: { start: planningStart.toISOString(), end: planningEnd.toISOString() } },
    });
    check(response.status === 201 && response.body.data.status === "NO_FEASIBLE_SOLUTION", "Node persists NO_FEASIBLE_SOLUTION as a successful business outcome");
    const infeasibleRun = await prisma.planningRun.findUniqueOrThrow({
      where: { id: response.body.data.planningRunId },
      include: { blocks: true, unscheduledTasks: true },
    });
    check(infeasibleRun.blocks.length === 0 && infeasibleRun.unscheduledTasks.length >= 3 && infeasibleRun.responseSnapshot !== null, "infeasible result persists its snapshot and normalized unscheduled tasks without blocks");
  } finally {
    await prisma.$transaction(
      [...previousStatuses].map(([id, status]) => prisma.resource.update({ where: { id }, data: { status } })),
    );
  }

  const rollbackRequestId = randomUUID();
  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.planningRun.create({
        data: {
          requestId: rollbackRequestId,
          planningStart,
          planningEnd,
          division: "Rollback test",
          zone: "Rollback test",
          requestedByUserId: admin.id,
          requestSnapshot: {},
        },
      });
      throw new Error("intentional rollback verification");
    });
  } catch (error) {
    if (error.message !== "intentional rollback verification") throw error;
  }
  check(await prisma.planningRun.count({ where: { requestId: rollbackRequestId } }) === 0, "PostgreSQL planning transaction rolls back atomically on failure");

  await close(server);
  server = http.createServer(app);
  await listen(server);
  const restartUrl = `http://127.0.0.1:${server.address().port}`;
  response = await request(restartUrl, `/api/v1/planning/runs/${run.planningRunId}`, { cookie });
  check(response.status === 200 && response.body.data.status === "SUCCESS", "persisted result remains readable after Node restart");

  console.log("E2E EVIDENCE", JSON.stringify({
    planningRunId: run.planningRunId,
    requestId: run.requestId,
    planId: run.planId,
    status: run.status,
    recommendedBlocks: run.recommendedBlocks.length,
    scheduledTasks: run.summary.scheduledMaintenanceTasks,
    unscheduledTasks: run.summary.unscheduledMaintenanceTasks,
    resourceAssignments: run.kpis.resourceAssignments,
    kpis: run.kpis,
  }));
  console.log(`Orchestrator V1 verification passed (${checks} checks).`);
} finally {
  await close(server);
  await prisma.$disconnect();
}
