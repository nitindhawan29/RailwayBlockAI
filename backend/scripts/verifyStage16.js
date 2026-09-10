import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import { AxiosError } from "axios";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { getOptimizerConfig } from "../src/config/optimizer.js";
import {
  calculateOptimizerRequestTimeout,
  normalizeOptimizerTransportError,
} from "../src/services/optimizer/optimizerClient.js";
import { validateOptimizerResponse } from "../src/services/optimizer/optimizerContractValidator.js";
import { optimizePlanningRun } from "../src/services/optimizer/optimizedPlannerService.js";

let checks = 0;
const check = (condition, message) => {
  if (!condition) throw new Error(message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const expectCode = async (operation, code) => {
  try {
    await operation();
  } catch (error) {
    check(error.code === code, `${code} is returned`);
    return;
  }
  throw new Error(`Expected ${code}`);
};

const horizonStart = new Date("2095-01-01T00:00:00Z");
const horizonEnd = new Date("2095-01-01T02:00:00Z");
const tasks = new Map([
  ["A", { taskId: "A", id: 1, sectionCode: "SEC_A", department: "ENGINEERING", requestedCrewSize: null, machineRequired: null, towerWagonRequired: false, requestedDurationMin: 60, predictedDurationMin: 60, overrunProbability: 0 }],
  ["B", { taskId: "B", id: 2, sectionCode: "SEC_A", department: "ST", requestedCrewSize: null, machineRequired: null, towerWagonRequired: false, requestedDurationMin: 45, predictedDurationMin: 45, overrunProbability: 0 }],
]);
const context = {
  horizonStart,
  horizonEnd,
  tasks,
  resources: new Map(),
  sections: new Map([["SEC_A", 10]]),
};
const validResponse = (status = "OPTIMAL") => ({
  solverStatus: status,
  solverTimeMs: 12,
  blocks: [
    {
      blockId: "BLOCK_A_B",
      sectionId: "SEC_A",
      startTime: horizonStart.toISOString(),
      endTime: new Date(horizonStart.getTime() + 60 * 60_000).toISOString(),
      taskIds: ["A", "B"],
      blockTypes: ["TRAFFIC"],
      resourceIds: [],
      reservedDurationMin: 60,
      utilizationPct: null,
      affectedTrainMinutes: null,
    },
  ],
  unscheduledTasks: [],
  warnings: [],
  solverVersion: "cp-sat-v1",
  objectiveValue: null,
  bestBound: null,
  relativeGap: null,
});

const clone = (value) => structuredClone(value);
const invalidResponse = async (mutate) => {
  const response = clone(validResponse());
  mutate(response);
  await expectCode(
    async () => validateOptimizerResponse(response, context),
    "OPTIMIZER_BAD_RESPONSE",
  );
};

const mockClient = ({ baseline = true, optimized = false, running = false } = {}) => {
  const updates = [];
  const run = { id: 1, runId: "RUN_1", createdByUserId: 7, horizonStart, horizonEnd, strategy: "BALANCED" };
  const baselinePlan = { id: 2, planId: "BASE_1", blocks: [], unscheduled: [] };
  return {
    updates,
    planningRun: { findUnique: async () => run },
    plan: {
      findUnique: async ({ where }) =>
        where.planningRunId_kind.kind === "BASELINE"
          ? baseline ? baselinePlan : null
          : optimized ? { id: 3 } : null,
    },
    optimizationAttempt: {
      create: async () => {
        if (running) throw Object.assign(new Error("unique"), { code: "P2002" });
        return { id: 4 };
      },
      update: async (input) => {
        updates.push(input);
        return input;
      },
    },
  };
};

let server;
try {
  const defaults = getOptimizerConfig({});
  check(defaults.endpoint === "/optimize/plan", "optimizer endpoint is centralized");
  check(defaults.requestTimeoutMs === 50_000, "optimizer HTTP timeout is separate from ML timeout");
  check(defaults.defaultMaxSolverTimeSeconds === 40, "default solver limit is centralized");
  check(defaults.httpSafetyMarginMs === 10_000, "optimizer HTTP safety margin is centralized");
  check(getOptimizerConfig({ OPTIMIZER_REQUEST_TIMEOUT_MS: "60000" }).requestTimeoutMs === 60_000, "optimizer timeout is configurable");
  check(
    calculateOptimizerRequestTimeout({ maxSolverTimeSeconds: 120 }, 50_000, 10_000) === 130_000,
    "HTTP timeout expands to cover a larger per-run solver budget",
  );
  check(
    normalizeOptimizerTransportError(new AxiosError("offline", "ECONNREFUSED")).code === "OPTIMIZER_UNAVAILABLE",
    "offline optimizer maps to stable OPTIMIZER_UNAVAILABLE",
  );
  check(
    normalizeOptimizerTransportError(new AxiosError("timeout", "ECONNABORTED")).code === "OPTIMIZER_TIMEOUT",
    "optimizer timeout maps to stable OPTIMIZER_TIMEOUT",
  );

  const normalized = validateOptimizerResponse(validResponse(), context);
  check(normalized.solverStatus === "OPTIMAL", "OPTIMAL response validates");
  check(normalized.blocks[0].taskIds.length === 2, "coordinated block validates");
  check(normalized.blocks[0].reservedDurationMin === 60, "reserved duration validates against interval");

  await invalidResponse((response) => response.blocks[0].taskIds.push("A"));
  await invalidResponse((response) => response.blocks[0].taskIds[0] = "UNKNOWN");
  await invalidResponse((response) => response.blocks[0].sectionId = "SEC_WRONG");
  await invalidResponse((response) => response.blocks[0].endTime = response.blocks[0].startTime);
  await invalidResponse((response) => response.blocks[0].endTime = "2096-01-01T00:00:00Z");
  await invalidResponse((response) => response.blocks[0].reservedDurationMin = 30);
  await invalidResponse((response) => response.unscheduledTasks.push({ taskId: "A", reason: "DUPLICATE" }));
  await invalidResponse((response) => response.unscheduledTasks = [{ taskId: "A", reason: "ONLY_ONE" }]);
  await invalidResponse((response) => response.solverStatus = "ERROR");

  const overlappingSectionResponse = clone(validResponse());
  overlappingSectionResponse.blocks = [
    { ...overlappingSectionResponse.blocks[0], blockId: "BLOCK_A", taskIds: ["A"] },
    { ...overlappingSectionResponse.blocks[0], blockId: "BLOCK_B", taskIds: ["B"] },
  ];
  await expectCode(
    async () => validateOptimizerResponse(overlappingSectionResponse, context),
    "OPTIMIZER_BAD_RESPONSE",
  );

  const resourceContext = {
    ...context,
    tasks: new Map([
      ["A", { ...tasks.get("A"), towerWagonRequired: true }],
      ["B", { ...tasks.get("B"), sectionCode: "SEC_B", towerWagonRequired: true }],
    ]),
    resources: new Map([["TW_1", {
      resourceId: "TW_1",
      resourceType: "TOWER_WAGON",
      capacity: 1,
      department: null,
      eligibleTaskIds: [],
    }]]),
    sections: new Map([["SEC_A", 10], ["SEC_B", 11]]),
  };
  const overlappingResourceResponse = clone(validResponse());
  overlappingResourceResponse.blocks = [
    { ...overlappingResourceResponse.blocks[0], blockId: "BLOCK_A", taskIds: ["A"], resourceIds: ["TW_1"] },
    { ...overlappingResourceResponse.blocks[0], blockId: "BLOCK_B", sectionId: "SEC_B", taskIds: ["B"], resourceIds: ["TW_1"] },
  ];
  await expectCode(
    async () => validateOptimizerResponse(overlappingResourceResponse, resourceContext),
    "OPTIMIZER_BAD_RESPONSE",
  );
  const missingResourceResponse = clone(validResponse());
  missingResourceResponse.blocks[0].resourceIds = ["UNKNOWN_RESOURCE"];
  await expectCode(
    async () => validateOptimizerResponse(missingResourceResponse, context),
    "OPTIMIZER_BAD_RESPONSE",
  );

  const nonPlan = clone(validResponse("INFEASIBLE"));
  nonPlan.blocks = [];
  nonPlan.unscheduledTasks = [
    { taskId: "A", reason: "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS" },
    { taskId: "B", reason: "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS" },
  ];
  check(validateOptimizerResponse(nonPlan, context).blocks.length === 0, "INFEASIBLE response has no fake plan");
  nonPlan.solverStatus = "UNKNOWN";
  check(validateOptimizerResponse(nonPlan, context).solverStatus === "UNKNOWN", "UNKNOWN response validates without a plan");

  const user = { id: 7, role: "CONTROLLER" };
  let client = mockClient();
  const outcome = await optimizePlanningRun(user, "RUN_1", {
    client,
    inputBuilder: async () => ({ payload: {}, context, snapshot: { taskCount: 2 } }),
    optimizer: { optimize: async () => validResponse("FEASIBLE") },
    persister: async () => ({ id: 9, planId: "OPT_1", kind: "OPTIMIZED", plannerEngine: "CP_SAT", plannerVersion: "cp-sat-v1", status: "DRAFT", blocks: [], unscheduled: [] }),
  });
  check(outcome.result.solverStatus === "FEASIBLE", "FEASIBLE optimizer result is accepted");
  check(outcome.plan.status === "DRAFT", "optimized plan remains DRAFT");
  check(client.updates.some((item) => item.data.inputSnapshot?.taskCount === 2), "attempt stores compact input snapshot");

  client = mockClient();
  const noPlan = await optimizePlanningRun(user, "RUN_1", {
    client,
    inputBuilder: async () => ({ payload: {}, context, snapshot: {} }),
    optimizer: { optimize: async () => ({ ...nonPlan, solverStatus: "INFEASIBLE" }) },
  });
  check(noPlan.plan === null, "INFEASIBLE does not persist a plan");
  check(client.updates.some((item) => item.data.status === "SUCCEEDED"), "business infeasibility is recorded as a completed attempt");

  client = mockClient();
  const unknownOutcome = await optimizePlanningRun(user, "RUN_1", {
    client,
    inputBuilder: async () => ({ payload: {}, context, snapshot: {} }),
    optimizer: { optimize: async () => ({ ...nonPlan, solverStatus: "UNKNOWN" }) },
  });
  check(unknownOutcome.plan === null, "UNKNOWN does not persist a fake plan");

  await expectCode(
    () => optimizePlanningRun(user, "RUN_1", { client: mockClient({ optimized: true }) }),
    "OPTIMIZED_PLAN_ALREADY_EXISTS",
  );
  await expectCode(
    () => optimizePlanningRun(user, "RUN_1", { client: mockClient({ running: true }) }),
    "OPTIMIZATION_ALREADY_RUNNING",
  );
  await expectCode(
    () => optimizePlanningRun(user, "RUN_1", { client: mockClient({ baseline: false }) }),
    "BASELINE_PLAN_REQUIRED",
  );

  const modelInvalid = clone(nonPlan);
  modelInvalid.solverStatus = "MODEL_INVALID";
  client = mockClient();
  await expectCode(
    () => optimizePlanningRun(user, "RUN_1", {
      client,
      inputBuilder: async () => ({ payload: {}, context, snapshot: {} }),
      optimizer: { optimize: async () => modelInvalid },
    }),
    "OPTIMIZER_BAD_RESPONSE",
  );
  check(client.updates.some((item) => item.data.status === "FAILED"), "MODEL_INVALID marks the attempt FAILED");

  const demoPassword = process.env.DEMO_USER_PASSWORD;
  if (!demoPassword) throw new Error("DEMO_USER_PASSWORD is required for route verification");
  server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = async (path, options = {}) => {
    const response = await fetch(`${baseUrl}${path}`, options);
    return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie") };
  };
  let response = await request("/api/v1/planning/runs/NO_RUN/optimize", { method: "POST" });
  check(response.status === 401, "unauthenticated optimize returns 401");
  response = await request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "engineering.user@example.com", password: demoPassword }),
  });
  check(response.status === 200, "department user login succeeds");
  const cookie = response.cookie.split(";", 1)[0];
  response = await request("/api/v1/planning/runs/NO_RUN/optimize", { method: "POST", headers: { cookie } });
  check(response.status === 403, "DEPARTMENT_USER optimize returns 403");
  response = await request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "controller@example.com", password: demoPassword }),
  });
  check(response.status === 200, "controller login succeeds");
  const controllerCookie = response.cookie.split(";", 1)[0];
  response = await request("/api/v1/planning/runs/NO_RUN/optimize", {
    method: "POST",
    headers: { cookie: controllerCookie },
  });
  check(
    response.status === 404 && response.body.code === "PLANNING_RUN_NOT_FOUND",
    "authorized optimize reports missing PlanningRun with a stable 404",
  );

  const migration = await prisma.$queryRawUnsafe(
    `SELECT migration_name FROM "_prisma_migrations" WHERE migration_name = '20260909090000_add_cpsat_optimized_planning'`,
  );
  check(migration.length === 1, "Stage 16 migration is applied");
  console.log(`Stage 16 verification passed (${checks} checks, mocked optimizer plus PostgreSQL schema).`);
} finally {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
}
