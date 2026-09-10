import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const demoPassword = process.env.DEMO_USER_PASSWORD;
if (!demoPassword) throw new Error("DEMO_USER_PASSWORD is required for real Stage 16 verification");

const prefix = `S16REAL_${Date.now()}_`;
const horizonStart = new Date("2097-04-01T00:00:00Z");
const horizonEnd = new Date("2097-04-01T03:00:00Z");
let server;
let runId;
let corridorId;
let sectionId;
const assetIds = [];
const taskDatabaseIds = [];
const stationIds = [];

const check = (condition, message) => {
  if (!condition) throw new Error(message);
  console.log(`PASS: ${message}`);
};

try {
  const optimizerUrl = process.env.OPTIMIZER_SERVICE_URL || "http://127.0.0.1:8000";
  const optimizerStatus = await fetch(`${optimizerUrl}/optimizer/status`);
  check(optimizerStatus.status === 200, "real Python optimizer status is reachable");
  const optimizerStatusBody = await optimizerStatus.json();
  check(optimizerStatusBody.solverVersion === "cp-sat-v1", "real optimizer reports cp-sat-v1");

  const controller = await prisma.user.findUnique({ where: { email: "controller@example.com" } });
  if (!controller) throw new Error("Seeded controller@example.com user is required");
  const [from, to] = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}FROM`, name: `${prefix}From`, division: "Bhopal", zone: "WCR" } }),
    prisma.station.create({ data: { code: `${prefix}TO`, name: `${prefix}To`, division: "Bhopal", zone: "WCR" } }),
  ]);
  stationIds.push(from.id, to.id);
  const section = await prisma.section.create({
    data: { externalId: `${prefix}SEC`, name: `${prefix}Section`, fromStationId: from.id, toStationId: to.id, distanceKm: 12 },
  });
  sectionId = section.id;

  const departments = ["ENGINEERING", "ST", "TRD"];
  const taskIds = [];
  for (let index = 0; index < departments.length; index += 1) {
    const department = departments[index];
    const asset = await prisma.asset.create({
      data: { assetId: `${prefix}ASSET_${index}`, name: `${prefix}Asset`, department, assetType: "TEST", sectionId, sourceSystem: "SYNTHETIC" },
    });
    assetIds.push(asset.id);
    const taskId = `${prefix}TASK_${index}`;
    const maintenanceTask = await prisma.maintenanceTask.create({
      data: {
        taskId,
        assetId: asset.id,
        sectionId,
        department,
        workType: "Stage 16 coordinated verification",
        defectSeverity: index === 2 ? "CRITICAL" : "HIGH",
        dueDate: new Date("2097-04-02T00:00:00Z"),
        earliestStart: horizonStart,
        latestFinish: horizonEnd,
        requestedDurationMin: [60, 45, 30][index],
        requestedCrewSize: null,
        trafficBlockRequired: false,
        disconnectionRequired: department === "ST",
        powerBlockRequired: department === "TRD",
        towerWagonRequired: false,
        status: "VALIDATED",
        validatedAt: new Date(),
        sourceSystem: "SYNTHETIC",
      },
    });
    taskDatabaseIds.push(maintenanceTask.id);
    taskIds.push(taskId);
    await prisma.maintenancePrediction.create({
      data: {
        maintenanceTaskId: maintenanceTask.id,
        status: "SUCCEEDED",
        trigger: "MANUAL_REFRESH",
        priorityScore: [80, 85, 95][index],
        priorityModelVersion: "priority-v1",
        failureProbability30d: [0.2, 0.3, 0.8][index],
        failureModelVersion: "failure-risk-v1",
      },
    });
  }

  const unscheduledAsset = await prisma.asset.create({
    data: { assetId: `${prefix}ASSET_UNSCHEDULED`, name: `${prefix}Unscheduled`, department: "TRD", assetType: "TEST", sectionId, sourceSystem: "SYNTHETIC" },
  });
  assetIds.push(unscheduledAsset.id);
  const unscheduledTask = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK_UNSCHEDULED`, assetId: unscheduledAsset.id, sectionId,
      department: "TRD", workType: "Requires unavailable tower wagon",
      defectSeverity: "HIGH", dueDate: new Date("2097-04-02T00:00:00Z"),
      earliestStart: horizonStart, latestFinish: horizonEnd,
      requestedDurationMin: 30, trafficBlockRequired: false,
      powerBlockRequired: true, towerWagonRequired: true,
      status: "VALIDATED", validatedAt: new Date(), sourceSystem: "SYNTHETIC",
    },
  });
  taskDatabaseIds.push(unscheduledTask.id);

  const extraAsset = await prisma.asset.create({
    data: { assetId: `${prefix}ASSET_EXTRA`, name: `${prefix}Extra`, department: "ENGINEERING", assetType: "TEST", sectionId, sourceSystem: "SYNTHETIC" },
  });
  assetIds.push(extraAsset.id);
  const extraTask = await prisma.maintenanceTask.create({
    data: {
      taskId: `${prefix}TASK_EXTRA`, assetId: extraAsset.id, sectionId,
      department: "ENGINEERING", workType: "Created after baseline",
      defectSeverity: "CRITICAL", dueDate: new Date("2097-04-02T00:00:00Z"),
      earliestStart: horizonStart, latestFinish: horizonEnd,
      requestedDurationMin: 30, trafficBlockRequired: false,
      status: "VALIDATED", validatedAt: new Date(), sourceSystem: "SYNTHETIC",
    },
  });
  taskDatabaseIds.push(extraTask.id);

  const run = await prisma.planningRun.create({
    data: {
      planningType: "WEEKLY",
      strategy: "BALANCED",
      horizonStart,
      horizonEnd,
      maxSolverTimeSeconds: 10,
      status: "SUCCEEDED",
      createdByUserId: controller.id,
      startedAt: new Date(),
      completedAt: new Date(),
      plans: {
        create: {
          kind: "BASELINE",
          plannerEngine: "BASELINE_HEURISTIC",
          status: "DRAFT",
          plannerVersion: "baseline-v1",
          blocks: {
            create: taskIds.map((taskId, index) => {
              const duration = [60, 45, 30][index];
              const startTime = new Date(horizonStart.getTime() + index * 60 * 60_000);
              return {
                sectionId,
                startTime,
                endTime: new Date(startTime.getTime() + duration * 60_000),
                blockTypes: [index === 1 ? "DISCONNECTION" : index === 2 ? "POWER" : "TRAFFIC"],
                requestedDurationMin: duration,
                predictedDurationMin: duration,
                reservedDurationMin: duration,
                overrunProbability: 0,
                overrunRiskClass: "LOW",
                tasks: { create: { maintenanceTaskId: taskDatabaseIds[index] } },
              };
            }),
          },
          unscheduled: {
            create: {
              maintenanceTaskId: unscheduledTask.id,
              reasonCode: "NO_AVAILABLE_RESOURCE",
              reasonMessage: "No tower wagon was available to the baseline planner",
            },
          },
        },
      },
    },
  });
  runId = run.runId;

  const corridor = await prisma.corridorAnalysis.create({
    data: {
      sectionId,
      blockDurationMin: 60,
      planningStart: horizonStart,
      planningEnd: horizonEnd,
      status: "SUCCEEDED",
      corridorAvailabilityScore: 90,
      passengerTrainCount: 0,
      freightTrainCount: 0,
      totalTrainCount: 0,
      modelVersion: "corridor-v1",
      candidateWindows: {
        create: {
          startTime: horizonStart,
          endTime: horizonEnd,
          availabilityScore: 90,
          trafficLoadScore: 0,
          passengerTrainsAffected: 0,
          freightTrainsAffected: 0,
          totalTrainsAffected: 0,
          affectedTrainMinutes: 0,
        },
      },
    },
  });
  corridorId = corridor.id;

  const resourceStateBefore = await prisma.resource.findMany({
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });
  const availabilityCountBefore = await prisma.resourceAvailability.count();

  server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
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
      cookie: response.headers.get("set-cookie"),
    };
  };
  const login = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email: "controller@example.com", password: demoPassword },
  });
  check(login.status === 200, "controller login succeeds");
  const cookie = login.cookie.split(";", 1)[0];

  const optimized = await request(`/api/v1/planning/runs/${runId}/optimize`, {
    method: "POST",
    cookie,
  });
  check(optimized.status === 200, `real optimize endpoint succeeds: ${JSON.stringify(optimized.body)}`);
  check(["OPTIMAL", "FEASIBLE"].includes(optimized.body.data.solverStatus), "real CP-SAT returns a usable status");
  check(optimized.body.data.optimizedPlan.status === "DRAFT", "real optimized plan is DRAFT");
  check(optimized.body.data.optimizedPlan.plannerEngine === "CP_SAT", "real optimized plan uses CP_SAT");

  const fetched = await request(`/api/v1/planning/runs/${runId}/optimized`, { cookie });
  check(fetched.status === 200, "GET optimized succeeds");
  check(fetched.body.data.blocks.length === 1, "real optimizer creates one coordinated block");
  check(new Set(fetched.body.data.blocks[0].taskIds).size === 3, "coordinated block contains all three departments");
  check(!fetched.body.data.blocks[0].taskIds.includes(extraTask.taskId), "post-baseline task is excluded from optimizer universe");
  check(fetched.body.data.unscheduledTasks.length === 1, "baseline-unscheduled task remains in the exact optimizer universe");
  check(fetched.body.data.unscheduledTasks[0].taskId === unscheduledTask.taskId, "unschedulable baseline task is explicitly persisted");
  check(fetched.body.data.blocks[0].blockTypes.includes("DISCONNECTION") && fetched.body.data.blocks[0].blockTypes.includes("POWER"), "group block requirements are aggregated");
  check(fetched.body.data.blocks[0].affectedTrainMinutes === 0, "persisted traffic impact is recalculated from final block times");

  const baseline = await request(`/api/v1/planning/runs/${runId}/baseline`, { cookie });
  check(baseline.body.data.blocks.length === 3, "baseline plan remains unchanged with three blocks");
  check(baseline.body.data.blocks.every((block) => block.taskIds.length === 1), "baseline blocks remain one-task blocks");
  const runDetails = await request(`/api/v1/planning/runs/${runId}`, { cookie });
  check(runDetails.body.data.baselinePlanId === baseline.body.data.planId, "run response exposes baselinePlanId");
  check(runDetails.body.data.optimizedPlanId === fetched.body.data.planId, "run response exposes optimizedPlanId");
  check(runDetails.body.data.optimization.solverVersion === "cp-sat-v1", "run response exposes optimizer metadata");
  check(Number.isFinite(runDetails.body.data.optimization.objectiveValue), "run response exposes a finite CP-SAT objective value");
  check(Number.isFinite(fetched.body.data.bestBound) && Number.isFinite(fetched.body.data.relativeGap), "optimized Plan persists finite bound and gap metadata");

  const adminLogin = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email: "admin@example.com", password: demoPassword },
  });
  check(adminLogin.status === 200, "admin login succeeds");
  const adminCookie = adminLogin.cookie.split(";", 1)[0];
  const adminView = await request(`/api/v1/planning/runs/${runId}/optimized`, { cookie: adminCookie });
  check(adminView.status === 200, "ADMIN can read an optimized controller run");

  const duplicate = await request(`/api/v1/planning/runs/${runId}/optimize`, { method: "POST", cookie });
  check(duplicate.status === 409 && duplicate.body.code === "OPTIMIZED_PLAN_ALREADY_EXISTS", "duplicate optimization is rejected safely");
  const attempt = await prisma.optimizationAttempt.findFirst({ where: { planningRunId: run.id }, orderBy: { id: "desc" } });
  check(
    attempt.status === "SUCCEEDED" &&
      attempt.solverVersion === "cp-sat-v1" &&
      Number.isFinite(attempt.objectiveValue) &&
      Number.isFinite(attempt.bestBound) &&
      Number.isFinite(attempt.relativeGap),
    "OptimizationAttempt stores successful solver metadata",
  );
  const statuses = await prisma.maintenanceTask.findMany({ where: { id: { in: taskDatabaseIds } }, select: { status: true } });
  check(statuses.every((item) => item.status === "VALIDATED"), "MaintenanceTask statuses remain VALIDATED");
  const resourceStateAfter = await prisma.resource.findMany({ select: { id: true, status: true }, orderBy: { id: "asc" } });
  check(JSON.stringify(resourceStateAfter) === JSON.stringify(resourceStateBefore), "Resource.status remains unchanged");
  check(await prisma.resourceAvailability.count() === availabilityCountBefore, "ResourceAvailability remains unchanged");
  console.log("Real Node -> FastAPI -> CP-SAT -> PostgreSQL Stage 16 E2E passed.");
} finally {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (runId) await prisma.planningRun.deleteMany({ where: { runId } });
  if (corridorId) await prisma.corridorAnalysis.deleteMany({ where: { id: corridorId } });
  if (taskDatabaseIds.length) await prisma.maintenanceTask.deleteMany({ where: { id: { in: taskDatabaseIds } } });
  if (assetIds.length) await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  if (sectionId) await prisma.section.deleteMany({ where: { id: sectionId } });
  if (stationIds.length) await prisma.station.deleteMany({ where: { id: { in: stationIds } } });
  await prisma.$disconnect();
}
