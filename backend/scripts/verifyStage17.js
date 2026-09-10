import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const password = process.env.DEMO_USER_PASSWORD;
if (!password) throw new Error("DEMO_USER_PASSWORD is required for Stage 17 verification");

const prefix = `S17TEST_${Date.now()}_`;
let checks = 0;
let server;
let trapServer;
let baseUrl;
let externalCalls = 0;
const originalAiUrl = process.env.AI_SERVICE_URL;
const originalOptimizerUrl = process.env.OPTIMIZER_SERVICE_URL;
const check = (condition, message) => {
  if (!condition) throw new Error(message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const request = async (path, cookie) => {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: response.status, body: await response.json() };
};
const login = async (email) => {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  check(response.status === 200, `${email} login succeeds`);
  return response.headers.get("set-cookie").split(";", 1)[0];
};
const expect = async (status, path, cookie) => {
  const response = await request(path, cookie);
  check(response.status === status, `GET ${path} returns ${status}`);
  return response.body;
};
const dt = (hour, minute = 0) => new Date(Date.UTC(2097, 0, 1, hour, minute));

const cleanup = async () => {
  await prisma.planningRun.deleteMany({ where: { runId: { startsWith: prefix } } });
  await prisma.trainMovement.deleteMany({ where: { trainId: { startsWith: prefix } } });
  await prisma.freightForecast.deleteMany({ where: { trainId: { startsWith: prefix } } });
  await prisma.maintenancePrediction.deleteMany({
    where: { maintenanceTask: { taskId: { startsWith: prefix } } },
  });
  await prisma.candidateBlockAnalysis.deleteMany({
    where: { section: { externalId: { startsWith: prefix } } },
  });
  await prisma.resourceMatchAnalysis.deleteMany({
    where: { section: { externalId: { startsWith: prefix } } },
  });
  await prisma.corridorCandidateWindow.deleteMany({
    where: { corridorAnalysis: { section: { externalId: { startsWith: prefix } } } },
  });
  await prisma.corridorAnalysis.deleteMany({
    where: { section: { externalId: { startsWith: prefix } } },
  });
  await prisma.resourceAvailability.deleteMany({
    where: { resource: { resourceId: { startsWith: prefix } } },
  });
  await prisma.resource.deleteMany({ where: { resourceId: { startsWith: prefix } } });
  await prisma.maintenanceTask.deleteMany({ where: { taskId: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { assetId: { startsWith: prefix } } });
  await prisma.section.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.station.deleteMany({ where: { code: { startsWith: prefix } } });
};

try {
  await cleanup();
  const [controller, admin] = await Promise.all([
    prisma.user.findUnique({ where: { email: "controller@example.com" } }),
    prisma.user.findUnique({ where: { email: "admin@example.com" } }),
  ]);
  if (!controller || !admin) throw new Error("Seeded controller and admin users are required");

  const stations = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}A`, name: "Alpha", division: controller.division, zone: controller.zone } }),
    prisma.station.create({ data: { code: `${prefix}B`, name: "Beta", division: controller.division, zone: controller.zone } }),
    prisma.station.create({ data: { code: `${prefix}X`, name: "Outside A", division: `${prefix}OUT`, zone: "OUT" } }),
    prisma.station.create({ data: { code: `${prefix}Y`, name: "Outside B", division: `${prefix}OUT`, zone: "OUT" } }),
  ]);
  const section = await prisma.section.create({ data: { externalId: `${prefix}SEC`, name: "Alpha-Beta", fromStationId: stations[0].id, toStationId: stations[1].id, distanceKm: 12 } });
  const outsideSection = await prisma.section.create({ data: { externalId: `${prefix}OUTSEC`, name: "Outside", fromStationId: stations[2].id, toStationId: stations[3].id, distanceKm: 5 } });

  const assets = {};
  for (const department of ["ENGINEERING", "ST", "TRD"]) {
    assets[department] = await prisma.asset.create({ data: { assetId: `${prefix}ASSET_${department}`, name: `${department} asset`, department, assetType: "TEST_ASSET", sectionId: section.id, sourceSystem: "SYNTHETIC" } });
  }
  const outsideAsset = await prisma.asset.create({ data: { assetId: `${prefix}ASSET_OUT`, department: "ENGINEERING", assetType: "TEST_ASSET", sectionId: outsideSection.id, sourceSystem: "SYNTHETIC" } });
  const departments = ["ENGINEERING", "ST", "TRD", "ENGINEERING", "ST", "TRD", "ENGINEERING", "ENGINEERING"];
  const tasks = [];
  for (let index = 0; index < departments.length; index += 1) {
    const department = departments[index];
    tasks.push(await prisma.maintenanceTask.create({ data: {
      taskId: `${prefix}TASK_${index + 1}`,
      assetId: assets[department].id,
      sectionId: section.id,
      department,
      workType: `Work ${index + 1}`,
      defectSeverity: index === 1 ? "CRITICAL" : "HIGH",
      dueDate: dt(12), earliestStart: dt(0), latestFinish: dt(6),
      requestedDurationMin: 30, status: "VALIDATED", sourceSystem: "SYNTHETIC",
    } }));
  }
  const resource = await prisma.resource.create({ data: {
    resourceId: `${prefix}RESOURCE`, name: "Crew", resourceType: "MAINTENANCE_CREW",
    department: "ENGINEERING", baseStationId: stations[0].id, currentStationId: stations[0].id,
    skills: ["TEST"], capacity: 4, status: "AVAILABLE", source: "SYNTHETIC",
  } });
  await prisma.resourceAvailability.create({ data: { resourceId: resource.id, availableFrom: dt(0), availableTo: dt(6) } });

  const corridor = await prisma.corridorAnalysis.create({ data: {
    sectionId: section.id, blockDurationMin: 30, planningStart: dt(0), planningEnd: dt(6),
    status: "SUCCEEDED", corridorAvailabilityScore: 88, modelVersion: "corridor-v1",
  } });
  const window = await prisma.corridorCandidateWindow.create({ data: {
    corridorAnalysisId: corridor.id, startTime: dt(1), endTime: dt(2), availabilityScore: 88,
    passengerTrainsAffected: 1, freightTrainsAffected: 1, totalTrainsAffected: 2, affectedTrainMinutes: 20,
  } });
  const match = await prisma.resourceMatchAnalysis.create({ data: {
    sectionId: section.id, corridorCandidateWindowId: window.id, requiredStart: dt(1), requiredEnd: dt(2),
    status: "SUCCEEDED", requirements: [], taskIdsSnapshot: tasks.slice(1, 4).map((task) => task.taskId),
    allRequirementsSatisfied: true, modelVersion: "resource-v1",
  } });
  const analysis = await prisma.candidateBlockAnalysis.create({ data: {
    sectionId: section.id, corridorCandidateWindowId: window.id, resourceMatchAnalysisId: match.id,
    taskIdsSnapshot: tasks.slice(1, 4).map((task) => task.taskId), requestedDurationMin: 60,
    candidateStart: dt(1), candidateEnd: dt(2), status: "SUCCEEDED", predictedDurationMin: 55,
    durationModelVersion: "duration-v1", durationDrivers: ["test"], overrunProbability: 0.18,
    overrunRiskClass: "LOW", overrunModelVersion: "overrun-v1", overrunReasons: ["test"],
  } });

  const run = await prisma.planningRun.create({ data: {
    runId: `${prefix}RUN`, planningType: "WEEKLY", strategy: "BALANCED", horizonStart: dt(0), horizonEnd: dt(6),
    status: "SUCCEEDED", createdByUserId: controller.id, startedAt: dt(0), completedAt: dt(0, 1),
  } });
  const baseline = await prisma.plan.create({ data: {
    planId: `${prefix}BASE`, planningRunId: run.id, kind: "BASELINE", plannerEngine: "BASELINE_HEURISTIC",
    plannerVersion: "baseline-v1", status: "DRAFT", generatedAt: new Date("2096-12-31T00:00:00Z"),
    blocks: { create: [{ sectionId: section.id, startTime: dt(1), endTime: dt(1, 30), blockTypes: ["TRAFFIC"], requestedDurationMin: 30, predictedDurationMin: 30, reservedDurationMin: 30,
      tasks: { create: [{ maintenanceTaskId: tasks[0].id }] }, resources: { create: [{ resourceId: resource.id, availabilityProbability: 0.9 }] } }] },
    unscheduled: { create: [{ maintenanceTaskId: tasks[7].id, reasonCode: "NO_FEASIBLE_CANDIDATE", reasonMessage: "No feasible maintenance window was available." }] },
  } });
  const optimized = await prisma.plan.create({ data: {
    planId: `${prefix}OPT`, planningRunId: run.id, kind: "OPTIMIZED", plannerEngine: "CP_SAT", plannerVersion: "cp-sat-v1", solverStatus: "OPTIMAL", solverVersion: "cp-sat-v1", solverWallTimeMs: 12, status: "DRAFT", generatedAt: new Date("2096-12-31T00:00:00Z"),
    blocks: { create: [
      { blockId: `${prefix}BLOCK_END`, sectionId: section.id, startTime: dt(0, 30), endTime: dt(1), blockTypes: ["TRAFFIC"], requestedDurationMin: 30, reservedDurationMin: 30, tasks: { create: [{ maintenanceTaskId: tasks[0].id }] } },
      { blockId: `${prefix}BLOCK_CROSS`, sectionId: section.id, startTime: dt(0, 50), endTime: dt(1, 20), blockTypes: ["TRAFFIC", "POWER", "DISCONNECTION"], requestedDurationMin: 60, predictedDurationMin: 55, reservedDurationMin: 30, overrunProbability: 0.18, overrunRiskClass: "LOW", passengerTrainsAffected: 1, freightTrainsAffected: 1, affectedTrainMinutes: 20, corridorAnalysisId: corridor.id, resourceMatchAnalysisId: match.id, blockAnalysisId: analysis.id, tasks: { create: tasks.slice(1, 4).map((task) => ({ maintenanceTaskId: task.id })) }, resources: { create: [{ resourceId: resource.id, availabilityProbability: 0.91 }] } },
      { blockId: `${prefix}BLOCK_MID`, sectionId: section.id, startTime: dt(1, 30), endTime: dt(2), blockTypes: ["TRAFFIC"], requestedDurationMin: 30, reservedDurationMin: 30, tasks: { create: [{ maintenanceTaskId: tasks[4].id }] } },
      { blockId: `${prefix}BLOCK_LATE`, sectionId: section.id, startTime: dt(2, 50), endTime: dt(3, 30), blockTypes: ["TRAFFIC"], requestedDurationMin: 40, reservedDurationMin: 40, tasks: { create: [{ maintenanceTaskId: tasks[5].id }] } },
      { blockId: `${prefix}BLOCK_START`, sectionId: section.id, startTime: dt(3), endTime: dt(3, 30), blockTypes: ["TRAFFIC"], requestedDurationMin: 30, reservedDurationMin: 30, tasks: { create: [{ maintenanceTaskId: tasks[6].id }] } },
    ] },
    unscheduled: { create: [{ maintenanceTaskId: tasks[7].id, reasonCode: "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS", reasonMessage: "Not selected" }] },
  } });
  await prisma.optimizationAttempt.create({ data: { planningRunId: run.id, optimizedPlanId: optimized.id, status: "SUCCEEDED", solverStatus: "OPTIMAL", solverVersion: "cp-sat-v1", wallTimeMs: 12, inputSnapshot: { taskCount: 8 }, completedAt: dt(0, 1) } });

  const monthlyRun = await prisma.planningRun.create({ data: {
    runId: `${prefix}MONTHLY_RUN`, planningType: "MONTHLY", strategy: "BALANCED",
    horizonStart: dt(0), horizonEnd: new Date("2097-01-31T00:00:00Z"),
    status: "SUCCEEDED", createdByUserId: controller.id,
  } });
  const monthlyPlan = await prisma.plan.create({ data: {
    planId: `${prefix}MONTHLY_PLAN`, planningRunId: monthlyRun.id, kind: "BASELINE",
    plannerEngine: "BASELINE_HEURISTIC", plannerVersion: "baseline-v1", status: "DRAFT",
  } });

  await prisma.maintenancePrediction.createMany({ data: [
    { maintenanceTaskId: tasks[1].id, status: "SUCCEEDED", trigger: "VALIDATION", failureProbability30d: 0.8, failureRiskClass: "HIGH", failureModelVersion: "failure-v1", priorityScore: 82, priorityClass: "CRITICAL", priorityModelVersion: "priority-v1", generatedAt: new Date("2096-12-30T00:00:00Z") },
    { maintenanceTaskId: tasks[1].id, status: "SUCCEEDED", trigger: "MANUAL_REFRESH", failureProbability30d: 0.9, failureRiskClass: "HIGH", failureModelVersion: "failure-v2", priorityScore: 94, priorityClass: "CRITICAL", priorityModelVersion: "priority-v2", generatedAt: new Date("2097-01-02T00:00:00Z") },
  ] });

  const outsideRun = await prisma.planningRun.create({ data: { runId: `${prefix}OUTRUN`, planningType: "WEEKLY", strategy: "BALANCED", horizonStart: dt(0), horizonEnd: dt(6), status: "SUCCEEDED", createdByUserId: controller.id } });
  const outsidePlan = await prisma.plan.create({ data: { planId: `${prefix}OUTPLAN`, planningRunId: outsideRun.id, kind: "BASELINE", plannerEngine: "BASELINE_HEURISTIC", plannerVersion: "baseline-v1", status: "DRAFT", blocks: { create: [{ blockId: `${prefix}OUTBLOCK`, sectionId: outsideSection.id, startTime: dt(1), endTime: dt(2), blockTypes: [], requestedDurationMin: 60, reservedDurationMin: 60, tasks: { create: [{ maintenanceTask: { create: { taskId: `${prefix}OUTTASK`, assetId: outsideAsset.id, sectionId: outsideSection.id, department: "ENGINEERING", workType: "Outside", defectSeverity: "HIGH", dueDate: dt(12), earliestStart: dt(0), latestFinish: dt(6), requestedDurationMin: 60, status: "VALIDATED", sourceSystem: "SYNTHETIC" } } }] } }] } } });

  const traffic = [
    ["A", dt(0, 50), dt(1, 20)], ["B", dt(1, 30), dt(2)], ["C", dt(2, 50), dt(3, 30)], ["D", dt(3), dt(3, 30)],
  ];
  for (const [name, entryTime, exitTime] of traffic) {
    await prisma.trainMovement.create({ data: { trainId: `${prefix}P${name}`, trainClass: "MAIL", sectionId: section.id, entryTime, exitTime, source: "SYNTHETIC" } });
    await prisma.freightForecast.create({ data: { trainId: `${prefix}F${name}`, sectionId: section.id, entryTime, exitTime, confidence: 0.82, source: "SYNTHETIC" } });
  }

  trapServer = http.createServer((_req, res) => {
    externalCalls += 1;
    res.writeHead(500).end();
  });
  trapServer.listen(0, "127.0.0.1");
  await once(trapServer, "listening");
  const trapUrl = `http://127.0.0.1:${trapServer.address().port}`;
  process.env.AI_SERVICE_URL = trapUrl;
  process.env.OPTIMIZER_SERVICE_URL = trapUrl;
  server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  await expect(401, "/api/v1/planning/runs");
  const [adminCookie, controllerCookie, departmentCookie] = await Promise.all([login("admin@example.com"), login("controller@example.com"), login("engineering.user@example.com")]);
  await expect(403, `/api/v1/plans/${optimized.planId}/timeline`, departmentCookie);
  await expect(404, "/api/v1/planning/runs/MISSING", controllerCookie);
  await expect(404, "/api/v1/plans/MISSING", controllerCookie);
  await expect(404, "/api/v1/blocks/MISSING", controllerCookie);
  await expect(403, `/api/v1/planning/runs/${outsideRun.runId}`, controllerCookie);
  await expect(403, `/api/v1/plans/${outsidePlan.planId}`, controllerCookie);
  await expect(403, `/api/v1/blocks/${prefix}OUTBLOCK`, controllerCookie);

  let body = await expect(200, `/api/v1/planning/runs?planningType=WEEKLY&strategy=BALANCED&status=SUCCEEDED&sortBy=createdAt&sortOrder=desc`, controllerCookie);
  check(body.data.items.some((item) => item.runId === run.runId), "Controller list includes its in-scope run");
  check(!body.data.items.some((item) => item.runId === outsideRun.runId), "Controller list excludes its out-of-scope run");
  check(body.data.pagination.page === 1 && body.data.pagination.limit === 20, "Planning run pagination is returned");
  body = await expect(200, `/api/v1/planning/runs/${run.runId}`, controllerCookie);
  check(body.data.baselinePlan.planId === baseline.planId, "Planning run detail exposes baseline plan ID");
  check(body.data.optimizedPlan.planId === optimized.planId && body.data.optimizedPlan.solverStatus === "OPTIMAL", "Planning run detail exposes optimized solver metadata");
  await expect(200, `/api/v1/planning/runs/${run.runId}/baseline`, controllerCookie);
  await expect(200, `/api/v1/planning/runs/${run.runId}/optimized`, controllerCookie);

  const baselineDetail = await expect(200, `/api/v1/plans/${baseline.planId}`, controllerCookie);
  const optimizedDetail = await expect(200, `/api/v1/plans/${optimized.planId}`, controllerCookie);
  check(Object.keys(baselineDetail.data).join() === Object.keys(optimizedDetail.data).join(), "Baseline and optimized plan detail use the same contract");
  check(optimizedDetail.data.summary.blockCount === 5 && optimizedDetail.data.summary.scheduledTaskCount === 7, "Plan detail returns persisted counts");

  body = await expect(200, `/api/v1/plans/${optimized.planId}/timeline`, controllerCookie);
  check(body.data.range.from === dt(0).toISOString() && body.data.range.to === dt(6).toISOString(), "Timeline defaults to stored plan horizon");
  check(body.data.blocks.length === 5, "Default timeline returns all horizon blocks");
  body = await expect(200, `/api/v1/plans/${monthlyPlan.planId}/timeline`, controllerCookie);
  check(body.data.range.from === dt(0).toISOString() && body.data.range.to === new Date("2097-01-31T00:00:00Z").toISOString(), "Monthly timeline defaults to its full stored horizon");
  await expect(400, `/api/v1/plans/${optimized.planId}/timeline?from=not-a-date`, controllerCookie);
  await expect(400, `/api/v1/plans/${optimized.planId}/timeline?from=${encodeURIComponent(dt(3).toISOString())}&to=${encodeURIComponent(dt(1).toISOString())}`, controllerCookie);
  const rangeQuery = `from=${encodeURIComponent(dt(1).toISOString())}&to=${encodeURIComponent(dt(3).toISOString())}`;
  body = await expect(200, `/api/v1/plans/${optimized.planId}/timeline?${rangeQuery}`, controllerCookie);
  check(body.data.blocks.map((item) => item.blockId).join() === [`${prefix}BLOCK_CROSS`, `${prefix}BLOCK_MID`, `${prefix}BLOCK_LATE`].join(), "Timeline uses strict overlap and deterministic order");
  check(!body.data.blocks.some((item) => item.blockId.endsWith("BLOCK_END")), "Block ending at range start is excluded");
  check(!body.data.blocks.some((item) => item.blockId.endsWith("BLOCK_START")), "Block starting at range end is excluded");
  body = await expect(200, `/api/v1/plans/${optimized.planId}/timeline?sectionId=${section.id}`, controllerCookie);
  check(body.data.blocks.every((item) => item.section.id === section.id), "Section filter returns only the requested section");
  await expect(403, `/api/v1/plans/${optimized.planId}/timeline?sectionId=${outsideSection.id}`, controllerCookie);
  for (const department of ["ENGINEERING", "ST", "TRD"]) {
    body = await expect(200, `/api/v1/plans/${optimized.planId}/timeline?department=${department}`, controllerCookie);
    check(body.data.blocks.some((item) => item.blockId === `${prefix}BLOCK_CROSS`), `Multi-department block matches ${department}`);
  }
  const cross = body.data.blocks.find((item) => item.blockId === `${prefix}BLOCK_CROSS`);
  check(cross.departments.join() === "ENGINEERING,ST,TRD" && cross.taskCount === 3, "Timeline returns stable unique departments and task count");
  body = await expect(200, `/api/v1/plans/${baseline.planId}/timeline`, controllerCookie);
  check(body.data.plan.kind === "BASELINE", "Baseline uses the common timeline contract");

  body = await expect(200, `/api/v1/blocks/${prefix}BLOCK_CROSS`, controllerCookie);
  check(body.data.tasks.length === 3, "Block detail returns grouped tasks");
  check(body.data.resources.length === 1 && body.data.resources[0].availabilityProbability === 0.91, "Block detail returns proposed resources");
  check(body.data.duration.predictedDurationMin === 55 && body.data.risk.overrunProbability === 0.18, "Block detail returns duration and overrun data");
  const predictedTask = body.data.tasks.find((task) => task.taskId === tasks[1].taskId);
  check(predictedTask.planningPrediction.priority.score === 82, "Block detail uses the latest prediction stored at plan generation time");
  check(predictedTask.planningPrediction.priority.modelVersion === "priority-v1", "Block detail does not substitute a newer prediction");
  check(body.data.provenance.corridor.analysisId === corridor.id, "Block detail exposes linked Stage 12 provenance");
  check(body.data.provenance.resourceMatching.analysisId === match.id, "Block detail exposes linked Stage 13 provenance");
  check(body.data.provenance.durationAndOverrun.analysisId === analysis.id, "Block detail exposes linked Stage 14 provenance");
  check(body.data.provenance.optimization.solverVersion === "cp-sat-v1", "Block detail exposes Stage 16 solver provenance");

  body = await expect(200, `/api/v1/plans/${optimized.planId}/unscheduled`, controllerCookie);
  check(body.data.length === 1 && body.data[0].taskId === tasks[7].taskId, "Unscheduled task remains visible");
  check(body.data[0].reasonCode === "NOT_SELECTED_UNDER_JOINT_CONSTRAINTS" && body.data[0].reasonMessage === "Not selected", "Persisted unscheduled reason is preserved");

  body = await expect(200, `/api/v1/plans/${optimized.planId}/traffic-overlay?${rangeQuery}`, controllerCookie);
  check(body.data.passengerMovements.length === 3, "Passenger overlay uses strict interval overlap");
  check(body.data.freightMovements.length === 3, "Freight overlay uses strict interval overlap");
  check(!body.data.passengerMovements.some((item) => item.trainId.endsWith("PD")), "Passenger starting at range end is excluded");
  check(!body.data.freightMovements.some((item) => item.trainId.endsWith("FD")), "Freight starting at range end is excluded");
  await expect(403, `/api/v1/plans/${optimized.planId}/traffic-overlay?sectionId=${outsideSection.id}`, controllerCookie);
  await expect(200, `/api/v1/plans/${outsidePlan.planId}`, adminCookie);

  const corruptRun = await prisma.planningRun.create({ data: { runId: `${prefix}CORRUPT_RUN`, planningType: "WEEKLY", strategy: "BALANCED", horizonStart: dt(0), horizonEnd: dt(6), status: "SUCCEEDED", createdByUserId: controller.id } });
  const corruptPlan = await prisma.plan.create({ data: { planId: `${prefix}CORRUPT_PLAN`, planningRunId: corruptRun.id, kind: "BASELINE", plannerEngine: "BASELINE_HEURISTIC", plannerVersion: "baseline-v1", status: "DRAFT", blocks: { create: [{ sectionId: section.id, startTime: dt(4), endTime: dt(5), blockTypes: [], requestedDurationMin: 60, reservedDurationMin: 60, tasks: { create: [{ maintenanceTaskId: tasks[0].id }] } }] }, unscheduled: { create: [{ maintenanceTaskId: tasks[0].id, reasonCode: "CORRUPT_FIXTURE" }] } } });
  body = await expect(500, `/api/v1/plans/${corruptPlan.planId}`, controllerCookie);
  check(body.code === "PLAN_STORAGE_INTEGRITY_ERROR", "Corrupt scheduled-and-unscheduled storage fails with a stable error without read-time repair");

  const [taskState, resourceState, planState, runCount] = await Promise.all([
    prisma.maintenanceTask.findMany({ where: { id: { in: tasks.map((task) => task.id) } }, select: { status: true } }),
    prisma.resource.findUnique({ where: { id: resource.id }, select: { status: true } }),
    prisma.plan.findMany({ where: { id: { in: [baseline.id, optimized.id] } }, select: { status: true } }),
    prisma.planningRun.count({ where: { runId: { startsWith: prefix } } }),
  ]);
  check(taskState.every((task) => task.status === "VALIDATED"), "GET APIs leave MaintenanceTask status unchanged");
  check(resourceState.status === "AVAILABLE", "GET APIs do not reserve resources");
  check(planState.every((plan) => plan.status === "DRAFT"), "GET APIs leave plans DRAFT");
  check(runCount === 4, "GET APIs do not regenerate planning runs");
  check(externalCalls === 0, "GET APIs trigger neither AI inference nor CP-SAT");
  console.log(`Stage 17 verification passed (${checks} checks, PostgreSQL read API integration).`);
} finally {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (trapServer?.listening) await new Promise((resolve) => trapServer.close(resolve));
  if (originalAiUrl === undefined) delete process.env.AI_SERVICE_URL;
  else process.env.AI_SERVICE_URL = originalAiUrl;
  if (originalOptimizerUrl === undefined) delete process.env.OPTIMIZER_SERVICE_URL;
  else process.env.OPTIMIZER_SERVICE_URL = originalOptimizerUrl;
  await cleanup().catch(() => undefined);
  await prisma.$disconnect();
}
