import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import {
  mergeIntervals,
  unionDurationMinutes,
} from "../src/services/kpi/kpiMath.js";
import { calculateComparisonImprovement } from "../src/services/kpi/planComparisonService.js";

const password = process.env.DEMO_USER_PASSWORD;
if (!password) throw new Error("DEMO_USER_PASSWORD is required for Stage 19 verification");

const prefix = `S19TEST_${Date.now()}_`;
const horizonStart = new Date("2099-01-01T00:00:00Z");
const horizonEnd = new Date("2099-01-01T12:00:00Z");
const at = (minutes) => new Date(horizonStart.getTime() + minutes * 60_000);
let checks = 0;
let backendServer;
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
const closeTo = (actual, expected, tolerance = 0.01) =>
  Math.abs(actual - expected) <= tolerance;
const request = async (path, { cookie } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: response.status, body: await response.json() };
};
const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(response.status === status, `GET ${path} returns ${status}`);
  return response;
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
const cleanup = async () => {
  await prisma.planKpiSnapshot.deleteMany({
    where: { plan: { planId: { startsWith: prefix } } },
  });
  await prisma.planningRun.deleteMany({ where: { runId: { startsWith: prefix } } });
  await prisma.resourceAvailability.deleteMany({
    where: { resource: { resourceId: { startsWith: prefix } } },
  });
  await prisma.resource.deleteMany({ where: { resourceId: { startsWith: prefix } } });
  await prisma.maintenanceTask.deleteMany({ where: { taskId: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { assetId: { startsWith: prefix } } });
  await prisma.section.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.station.deleteMany({ where: { code: { startsWith: prefix } } });
};

const createRun = (userId, suffix) =>
  prisma.planningRun.create({
    data: {
      runId: `${prefix}${suffix}_RUN`,
      planningType: "WEEKLY",
      strategy: "BALANCED",
      horizonStart,
      horizonEnd,
      status: "SUCCEEDED",
      createdByUserId: userId,
      completedAt: new Date(),
    },
  });

let blockSequence = 0;
const createPlan = (run, suffix, { kind, status = "DRAFT", blocks = [], unscheduled = [] }) =>
  prisma.plan.create({
    data: {
      planId: `${prefix}${suffix}_PLAN`,
      planningRunId: run.id,
      kind,
      plannerEngine: kind === "OPTIMIZED" ? "CP_SAT" : "BASELINE_HEURISTIC",
      plannerVersion: kind === "OPTIMIZED" ? "cp-sat-v1" : "baseline-v1",
      solverStatus: kind === "OPTIMIZED" ? "OPTIMAL" : null,
      solverVersion: kind === "OPTIMIZED" ? "cp-sat-v1" : null,
      status,
      blocks: {
        create: blocks.map((block) => ({
          blockId: `${prefix}BLOCK_${++blockSequence}`,
          sectionId: block.section.id,
          startTime: at(block.start),
          endTime: at(block.start + block.duration),
          blockTypes: ["TRAFFIC"],
          requestedDurationMin: block.duration,
          predictedDurationMin: block.duration,
          reservedDurationMin: block.reservedDuration ?? block.duration,
          overrunProbability: block.probability ?? null,
          overrunRiskClass: block.risk ?? null,
          passengerTrainsAffected: block.passenger ?? 0,
          freightTrainsAffected: block.freight ?? 0,
          affectedTrainMinutes: block.trafficMinutes ?? 0,
          tasks: {
            create: block.tasks.map((task) => ({ maintenanceTaskId: task.id })),
          },
          resources: {
            create: (block.resources || []).map((resource) => ({
              resourceId: resource.id,
              availabilityProbability: 0.95,
            })),
          },
        })),
      },
      unscheduled: {
        create: unscheduled.map((task) => ({
          maintenanceTaskId: task.id,
          reasonCode: "NO_FEASIBLE_CANDIDATE",
          reasonMessage: "No feasible candidate",
        })),
      },
    },
  });

try {
  await cleanup();
  const [admin, controller] = await Promise.all([
    prisma.user.findUnique({ where: { email: "admin@example.com" } }),
    prisma.user.findUnique({ where: { email: "controller@example.com" } }),
  ]);
  if (!admin || !controller) throw new Error("Seeded admin and controller are required");

  const departmentUser = await prisma.user.findUnique({
    where: { email: "engineering.user@example.com" },
  });
  if (!departmentUser) throw new Error("Seeded Engineering department user is required");

  const stations = await Promise.all([0, 1, 2, 3].map((index) =>
    prisma.station.create({
      data: {
        code: `${prefix}ST_${index}`,
        name: `Stage 19 station ${index}`,
        division: controller.division,
        zone: controller.zone,
      },
    })));
  const sections = await Promise.all([1, 2, 3].map((index) =>
    prisma.section.create({
      data: {
        externalId: `${prefix}SEC_${index}`,
        name: `Stage 19 section ${index}`,
        fromStationId: stations[0].id,
        toStationId: stations[index].id,
        distanceKm: 10 + index,
      },
    })));
  const outsideStations = await Promise.all([0, 1].map((index) =>
    prisma.station.create({
      data: {
        code: `${prefix}OUT_ST_${index}`,
        name: `Outside station ${index}`,
        division: `${prefix}OUTSIDE`,
        zone: "OUTSIDE",
      },
    })));
  const outsideSection = await prisma.section.create({
    data: {
      externalId: `${prefix}OUT_SEC`,
      name: "Outside section",
      fromStationId: outsideStations[0].id,
      toStationId: outsideStations[1].id,
      distanceKm: 5,
    },
  });

  const assetCache = new Map();
  const taskFor = async (section, index, department, defectSeverity) => {
    const assetKey = `${section.id}_${department}`;
    if (!assetCache.has(assetKey)) {
      assetCache.set(assetKey, await prisma.asset.create({
        data: {
          assetId: `${prefix}ASSET_${assetKey}`,
          department,
          assetType: "TEST_ASSET",
          sectionId: section.id,
          sourceSystem: "SYNTHETIC",
        },
      }));
    }
    return prisma.maintenanceTask.create({
      data: {
        taskId: `${prefix}TASK_${index}`,
        assetId: assetCache.get(assetKey).id,
        sectionId: section.id,
        department,
        workType: "Stage 19 deterministic task",
        defectSeverity,
        dueDate: horizonEnd,
        earliestStart: horizonStart,
        latestFinish: horizonEnd,
        requestedDurationMin: 60,
        status: "VALIDATED",
        sourceSystem: "SYNTHETIC",
      },
    });
  };

  const outsideTask = await taskFor(outsideSection, "OUTSIDE", "ENGINEERING", "HIGH");
  const outsideRun = await createRun(controller.id, "OUTSIDE");
  const outsideBaseline = await createPlan(outsideRun, "OUTSIDE_BASE", {
    kind: "BASELINE",
    blocks: [{ section: outsideSection, start: 0, duration: 60, tasks: [outsideTask] }],
  });
  await createPlan(outsideRun, "OUTSIDE_OPT", {
    kind: "OPTIMIZED",
    blocks: [{ section: outsideSection, start: 0, duration: 60, tasks: [outsideTask] }],
  });

  const zeroRun = await createRun(controller.id, "ZERO");
  const zeroBaseline = await createPlan(zeroRun, "ZERO_BASE", {
    kind: "BASELINE",
  });
  await createPlan(zeroRun, "ZERO_OPT", { kind: "OPTIMIZED" });

  const missingBaselineRun = await createRun(controller.id, "MISSING_BASELINE");
  await createPlan(missingBaselineRun, "MISSING_BASELINE_OPT", { kind: "OPTIMIZED" });
  const missingOptimizedRun = await createRun(controller.id, "MISSING_OPTIMIZED");
  await createPlan(missingOptimizedRun, "MISSING_OPTIMIZED_BASE", { kind: "BASELINE" });

  const mismatchTasks = [
    await taskFor(sections[0], "MISMATCH_A", "ENGINEERING", "HIGH"),
    await taskFor(sections[0], "MISMATCH_B", "ENGINEERING", "HIGH"),
  ];
  const mismatchRun = await createRun(controller.id, "MISMATCH");
  await createPlan(mismatchRun, "MISMATCH_BASE", {
    kind: "BASELINE",
    unscheduled: [mismatchTasks[0]],
  });
  await createPlan(mismatchRun, "MISMATCH_OPT", {
    kind: "OPTIMIZED",
    unscheduled: [mismatchTasks[1]],
  });

  const invalidTask = await taskFor(sections[0], "INVALID", "ENGINEERING", "HIGH");
  const invalidRun = await createRun(controller.id, "INVALID_DURATION");
  const invalidPlan = await createPlan(invalidRun, "INVALID_DURATION", {
    kind: "BASELINE",
    blocks: [{
      section: sections[0], start: 300, duration: 60,
      reservedDuration: 59, tasks: [invalidTask],
    }],
  });

  const departments = [
    "ENGINEERING", "ST", "TRD", "ENGINEERING", "ST", "TRD",
    "ENGINEERING", "ST", "ENGINEERING", "ENGINEERING", "ST", "TRD",
  ];
  const severities = [
    "CRITICAL", "HIGH", "MEDIUM", "CRITICAL", "HIGH", "LOW",
    "CRITICAL", "HIGH", "MEDIUM", "CRITICAL", "LOW", "CRITICAL",
  ];
  const taskSections = [
    sections[0], sections[0], sections[0], sections[1], sections[1], sections[2],
    sections[2], sections[1], sections[2], sections[2], sections[1], sections[0],
  ];
  const tasks = [];
  for (let index = 0; index < 12; index += 1) {
    tasks.push(await taskFor(taskSections[index], index + 1, departments[index], severities[index]));
  }
  const resource = await prisma.resource.create({
    data: {
      resourceId: `${prefix}RESOURCE_1`,
      name: "Stage 19 crew",
      resourceType: "MAINTENANCE_CREW",
      department: "ENGINEERING",
      baseStationId: stations[0].id,
      skills: ["TEST"],
      capacity: 8,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
      availability: { create: [{ availableFrom: horizonStart, availableTo: horizonEnd }] },
    },
  });

  const mainRun = await createRun(controller.id, "MAIN");
  const baselineStarts = [0, 40, 200, 0, 100, 0, 100, 200, 200];
  const baselineProbabilities = [0.1, 0.2, null, 0.8, 0.4, null, 0.6, 0.9, 0.3];
  const baselinePlan = await createPlan(mainRun, "MAIN_BASE", {
    kind: "BASELINE",
    status: "REJECTED",
    blocks: tasks.slice(0, 9).map((task, index) => ({
      section: taskSections[index],
      start: baselineStarts[index],
      duration: 80,
      tasks: [task],
      resources: [resource],
      probability: baselineProbabilities[index],
      risk: index === 7 ? "CRITICAL" : index === 3 ? "HIGH" : "MEDIUM",
      passenger: 1,
      freight: index < 4 ? 1 : 0,
      trafficMinutes: index === 8 ? 30 : 35,
    })),
    unscheduled: tasks.slice(9),
  });
  const optimizedGroups = [
    [0, 1, 2], [3, 4], [5, 6], [7, 10], [8, 9],
  ];
  const optimizedSections = [sections[0], sections[1], sections[2], sections[1], sections[2]];
  const optimizedStarts = [0, 0, 0, 60, 100];
  const optimizedProbabilities = [0.2, 0.4, null, 0.8, 0.6];
  const optimizedPlan = await createPlan(mainRun, "MAIN_OPT", {
    kind: "OPTIMIZED",
    status: "LOCKED",
    blocks: optimizedGroups.map((group, index) => ({
      section: optimizedSections[index],
      start: optimizedStarts[index],
      duration: 84,
      tasks: group.map((taskIndex) => tasks[taskIndex]),
      resources: [resource],
      probability: optimizedProbabilities[index],
      risk: index === 3 ? "HIGH" : "MEDIUM",
      passenger: 1,
      freight: index < 2 ? 1 : 0,
      trafficMinutes: 33,
    })),
    unscheduled: [tasks[11]],
  });
  await prisma.planningRun.update({
    where: { id: mainRun.id },
    data: { operationalPlanId: optimizedPlan.id },
  });

  trapServer = http.createServer((_req, res) => {
    externalCalls += 1;
    res.writeHead(500).end();
  });
  trapServer.listen(0, "127.0.0.1");
  await once(trapServer, "listening");
  const trapUrl = `http://127.0.0.1:${trapServer.address().port}`;
  process.env.AI_SERVICE_URL = trapUrl;
  process.env.OPTIMIZER_SERVICE_URL = trapUrl;
  backendServer = app.listen(0, "127.0.0.1");
  await once(backendServer, "listening");
  baseUrl = `http://127.0.0.1:${backendServer.address().port}`;

  const [adminCookie, controllerCookie, departmentCookie] = await Promise.all([
    login("admin@example.com"),
    login("controller@example.com"),
    login("engineering.user@example.com"),
  ]);
  let response;

  await expectStatus(401, `/api/v1/plans/${baselinePlan.planId}/kpis`);
  await expectStatus(401, `/api/v1/planning/runs/${mainRun.runId}/comparison`);
  await expectStatus(401, `/api/v1/dashboard/operations?planningRunId=${mainRun.runId}`);
  await expectStatus(401, "/api/v1/dashboard/department");
  await expectStatus(403, `/api/v1/plans/${baselinePlan.planId}/kpis`, { cookie: departmentCookie });
  await expectStatus(403, `/api/v1/planning/runs/${mainRun.runId}/comparison`, { cookie: departmentCookie });
  await expectStatus(403, `/api/v1/dashboard/operations?planningRunId=${mainRun.runId}`, { cookie: departmentCookie });
  await expectStatus(403, "/api/v1/dashboard/department", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/plans/DOES_NOT_EXIST/kpis", { cookie: controllerCookie });
  await expectStatus(404, "/api/v1/planning/runs/DOES_NOT_EXIST/comparison", { cookie: controllerCookie });
  response = await expectStatus(404, `/api/v1/planning/runs/${missingBaselineRun.runId}/comparison`, { cookie: controllerCookie });
  check(response.body.code === "BASELINE_PLAN_NOT_FOUND", "Missing BASELINE Plan returns controlled code");
  response = await expectStatus(404, `/api/v1/planning/runs/${missingOptimizedRun.runId}/comparison`, { cookie: controllerCookie });
  check(response.body.code === "OPTIMIZED_PLAN_NOT_FOUND", "Missing OPTIMIZED Plan returns controlled code");
  await expectStatus(403, `/api/v1/plans/${outsideBaseline.planId}/kpis`, { cookie: controllerCookie });
  await expectStatus(403, `/api/v1/planning/runs/${outsideRun.runId}/comparison`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/plans/${outsideBaseline.planId}/kpis`, { cookie: adminCookie });

  const statusesBefore = await prisma.maintenanceTask.findMany({
    where: { taskId: { startsWith: prefix } }, select: { id: true, status: true }, orderBy: { id: "asc" },
  });
  const resourceBefore = await prisma.resource.findUnique({ where: { id: resource.id } });
  response = await expectStatus(200, `/api/v1/plans/${baselinePlan.planId}/kpis`, { cookie: controllerCookie });
  const baseline = response.body.data;
  check(baseline.calculatorVersion === "kpi-v1", "KPI snapshot uses calculatorVersion kpi-v1");
  check(baseline.kind === "BASELINE" && baseline.status === "REJECTED", "Rejected BASELINE remains usable");
  check(baseline.maintenance.taskUniverseCount === 12, "BASELINE task universe is 12");
  check(baseline.maintenance.scheduledTaskCount === 9, "BASELINE schedules 9 tasks");
  check(baseline.maintenance.unscheduledTaskCount === 3, "BASELINE leaves 3 tasks unscheduled");
  check(baseline.maintenance.scheduledTaskCount + baseline.maintenance.unscheduledTaskCount === baseline.maintenance.taskUniverseCount, "Scheduled plus unscheduled equals task universe");
  check(baseline.maintenance.maintenanceCoveragePct === 75, "Maintenance coverage formula is 75 percent");
  check(baseline.maintenance.criticalTaskCoveragePct === 60, "Critical coverage uses DefectSeverity CRITICAL");
  check(baseline.coordination.blockCount === 9, "BASELINE block count is 9");
  check(baseline.coordination.coordinatedBlockCount === 0, "BASELINE coordinated block count is 0");
  check(baseline.coordination.crossDepartmentBlockCount === 0, "BASELINE cross-department block count is 0");
  check(baseline.coordination.averageTasksPerBlock === 1, "BASELINE average tasks per block is 1");
  check(baseline.operations.totalClosureMinutes === 720, "BASELINE actual closure is 720 minutes");
  check(baseline.operations.totalSectionClosureMinutes === 680, "Overlapping section closure is unioned once");
  check(baseline.operations.networkCapacityMinutes === 2160, "Network capacity uses horizon times distinct task sections");
  check(baseline.operations.networkAvailabilityPct === 68.52, "BASELINE network availability formula is correct");
  check(baseline.traffic.passengerImpactEvents === 9, "Passenger block-impact events are summed");
  check(baseline.traffic.freightImpactEvents === 4, "Freight block-impact events are summed");
  check(baseline.traffic.affectedTrainMinutes === 310, "BASELINE affected train minutes are 310");
  check(baseline.risk.highOverrunRiskBlockCount === 2, "HIGH overrun-risk blocks are counted");
  check(baseline.risk.weightedOverrunProbability === 0.4714, "Weighted overrun probability excludes missing predictions");
  check(baseline.resources.resourceAssignmentCount === 9, "Resource assignment count uses persisted BlockResource rows");
  check(baseline.departmentBreakdown.length === 3, "Department breakdown includes every represented department");
  check(baseline.departmentBreakdown.find((item) => item.department === "ENGINEERING").coveragePct === 80, "Department coverage is calculated independently");
  check(baseline.sectionBreakdown.length === 3, "Section breakdown includes all universe sections");
  check(baseline.sectionBreakdown.find((item) => item.sectionId === sections[0].id).closureMinutes === 200, "Section breakdown uses interval union");
  check(baseline.sectionBreakdown.find((item) => item.sectionId === sections[0].id).availabilityPct === 72.22, "Section availability uses the persisted horizon");

  response = await expectStatus(200, `/api/v1/plans/${optimizedPlan.planId}/kpis`, { cookie: adminCookie });
  const optimized = response.body.data;
  check(optimized.kind === "OPTIMIZED", "Common calculator supports OPTIMIZED Plan");
  check(optimized.maintenance.taskUniverseCount === 12, "OPTIMIZED task universe is 12");
  check(optimized.maintenance.scheduledTaskCount === 11, "OPTIMIZED schedules 11 tasks");
  check(optimized.maintenance.maintenanceCoveragePct === 91.67, "OPTIMIZED coverage is rounded to two decimals");
  check(optimized.maintenance.criticalTaskCoveragePct === 80, "OPTIMIZED critical coverage is 80 percent");
  check(optimized.coordination.blockCount === 5, "OPTIMIZED block count is 5");
  check(optimized.coordination.coordinatedBlockCount === 5, "Coordinated blocks contain at least two tasks");
  check(optimized.coordination.crossDepartmentBlockCount === 3, "OPTIMIZED has 3 cross-department blocks");
  check(optimized.coordination.averageTasksPerBlock === 2.2, "OPTIMIZED average tasks per block is 2.2");
  check(optimized.operations.totalClosureMinutes === 420, "OPTIMIZED closure is 420 minutes");
  check(optimized.operations.totalSectionClosureMinutes === 396, "OPTIMIZED overlapping and touching intervals are unioned");
  check(optimized.operations.networkAvailabilityPct === 81.67, "OPTIMIZED availability is correct");
  check(optimized.traffic.affectedTrainMinutes === 165, "OPTIMIZED affected train minutes are 165");
  check(optimized.risk.highOverrunRiskBlockCount === 1, "OPTIMIZED HIGH risk count is 1");
  check(optimized.risk.weightedOverrunProbability === 0.5, "OPTIMIZED weighted probability is duration weighted");
  check(optimized.resources.resourceAssignmentCount === 5, "OPTIMIZED resource assignments are counted");

  response = await expectStatus(200, `/api/v1/plans/${zeroBaseline.planId}/kpis`, { cookie: controllerCookie });
  check(response.body.data.maintenance.taskUniverseCount === 0, "Zero task universe is represented exactly");
  check(response.body.data.maintenance.maintenanceCoveragePct === null, "Zero-universe maintenance coverage is null");
  check(response.body.data.maintenance.criticalTaskCoveragePct === null, "Zero-critical coverage is null");
  check(response.body.data.coordination.averageTasksPerBlock === null, "Zero-block average is null");
  check(response.body.data.operations.networkAvailabilityPct === null, "Zero network capacity availability is null");

  const originalConsoleError = console.error;
  console.error = () => undefined;
  try {
    response = await expectStatus(500, `/api/v1/plans/${invalidPlan.planId}/kpis`, { cookie: controllerCookie });
  } finally {
    console.error = originalConsoleError;
  }
  check(response.body.code === "PLAN_KPI_DURATION_MISMATCH", "Reserved-duration inconsistency is controlled");

  const snapshotBefore = await prisma.planKpiSnapshot.findUnique({
    where: { planId_calculatorVersion: { planId: baselinePlan.id, calculatorVersion: "kpi-v1" } },
  });
  await expectStatus(200, `/api/v1/plans/${baselinePlan.planId}/kpis`, { cookie: controllerCookie });
  const snapshotAfter = await prisma.planKpiSnapshot.findUnique({
    where: { planId_calculatorVersion: { planId: baselinePlan.id, calculatorVersion: "kpi-v1" } },
  });
  check(snapshotBefore.id === snapshotAfter.id && snapshotBefore.computedAt.getTime() === snapshotAfter.computedAt.getTime(), "Existing immutable KPI snapshot is reused");
  await prisma.planKpiSnapshot.deleteMany({ where: { planId: zeroBaseline.id } });
  const concurrent = await Promise.all(Array.from({ length: 4 }, () =>
    request(`/api/v1/plans/${zeroBaseline.planId}/kpis`, { cookie: controllerCookie })));
  check(concurrent.every((item) => item.status === 200), "Concurrent KPI GET requests all succeed");
  check(await prisma.planKpiSnapshot.count({ where: { planId: zeroBaseline.id } }) === 1, "Concurrent KPI GET creates one unique snapshot");

  response = await expectStatus(200, `/api/v1/planning/runs/${mainRun.runId}/comparison`, { cookie: controllerCookie });
  const comparison = response.body.data;
  check(comparison.baseline.status === "REJECTED", "Comparison includes rejected BASELINE");
  check(comparison.baseline.taskUniverseCount === comparison.optimized.taskUniverseCount, "Comparison task universes match order-independently");
  check(comparison.improvement.scheduledTasksChange === 2, "scheduledTasksChange is 2");
  check(comparison.improvement.blocksReduced === 4, "blocksReduced is 4");
  check(comparison.improvement.blockReductionPct === 44.44, "blockReductionPct is 44.44");
  check(comparison.improvement.closureMinutesSaved === 300, "closureMinutesSaved is 300");
  check(comparison.improvement.closureReductionPct === 41.67, "closureReductionPct is 41.67");
  check(comparison.improvement.unscheduledTasksReduced === 2, "unscheduledTasksReduced is 2");
  check(comparison.improvement.affectedTrainMinutesSaved === 145, "affectedTrainMinutesSaved is 145");
  check(comparison.improvement.trainImpactReductionPct === 46.77, "trainImpactReductionPct is 46.77");
  check(comparison.improvement.maintenanceCoverageDeltaPctPoints === 16.67, "Coverage delta uses percentage points");
  check(comparison.improvement.criticalCoverageDeltaPctPoints === 20, "Critical coverage delta uses percentage points");
  check(comparison.improvement.networkAvailabilityGainPctPoints === 13.15, "Availability gain uses percentage points");
  check(comparison.improvement.coordinatedBlocksAdded === 5, "coordinatedBlocksAdded is transparent");
  check(comparison.improvement.crossDepartmentBlocksAdded === 3, "crossDepartmentBlocksAdded is 3");
  check(!Object.hasOwn(comparison, "optimizationScore"), "No arbitrary optimization score is returned");

  response = await expectStatus(409, `/api/v1/planning/runs/${mismatchRun.runId}/comparison`, { cookie: controllerCookie });
  check(response.body.code === "COMPARISON_TASK_UNIVERSE_MISMATCH", "Mismatched task universe returns controlled code");
  const safeZero = calculateComparisonImprovement({
    blockCount: 0, totalClosureMinutes: 0, affectedTrainMinutes: 0,
    scheduledTaskCount: 0, unscheduledTaskCount: 0,
    maintenanceCoveragePct: null, criticalTaskCoveragePct: null,
    networkAvailabilityPct: null, coordinatedBlockCount: 0,
    crossDepartmentBlockCount: 0,
  }, {
    blockCount: 0, totalClosureMinutes: 0, affectedTrainMinutes: 0,
    scheduledTaskCount: 0, unscheduledTaskCount: 0,
    maintenanceCoveragePct: null, criticalTaskCoveragePct: null,
    networkAvailabilityPct: null, coordinatedBlockCount: 0,
    crossDepartmentBlockCount: 0,
  });
  check(safeZero.blockReductionPct === null, "Zero baseline blocks produce null reduction percentage");
  check(safeZero.closureReductionPct === null, "Zero baseline closure produces null reduction percentage");
  check(safeZero.trainImpactReductionPct === null, "Zero baseline train impact produces null reduction percentage");
  check(safeZero.maintenanceCoverageDeltaPctPoints === null, "Null coverage produces null percentage-point delta");

  const merged = mergeIntervals([
    { start: at(60), end: at(180) },
    { start: at(120), end: at(240) },
  ]);
  check(merged.length === 1 && unionDurationMinutes(merged) === 180, "Overlapping intervals merge to 180 minutes");
  check(unionDurationMinutes([
    { start: at(0), end: at(180) }, { start: at(60), end: at(120) },
  ]) === 180, "Nested intervals do not double count");
  check(unionDurationMinutes([
    { start: at(240), end: at(300) }, { start: at(0), end: at(60) },
  ]) === 120, "Unsorted separate intervals are handled");
  check(mergeIntervals([
    { start: at(0), end: at(60) }, { start: at(60), end: at(120) },
  ]).length === 1, "Touching intervals follow existing non-overlap semantics and coalesce for union");
  check(unionDurationMinutes([]) === 0, "Empty interval union is zero");
  check(unionDurationMinutes([{ start: at(10), end: at(70) }]) === 60, "Single interval union preserves its duration");

  response = await expectStatus(200, `/api/v1/dashboard/operations?planningRunId=${mainRun.runId}`, { cookie: controllerCookie });
  check(response.body.data.planningRun.planningRunId === mainRun.runId, "Operations dashboard identifies PlanningRun");
  check(response.body.data.operationalPlan.planId === optimizedPlan.planId, "Operations dashboard identifies operational Plan");
  check(response.body.data.kpis.maintenance.scheduledTaskCount === 11, "Operations dashboard reuses operational KPI snapshot");
  check(response.body.data.comparison.improvement.blocksReduced === 4, "Operations dashboard reuses comparison service");
  response = await expectStatus(200, "/api/v1/dashboard/operations", { cookie: controllerCookie });
  check(response.body.data.planningRun.planningRunId === mainRun.runId, "Operations dashboard prefers latest in-scope operational comparable run");
  await expectStatus(403, `/api/v1/dashboard/operations?planningRunId=${outsideRun.runId}`, { cookie: controllerCookie });

  response = await expectStatus(200, "/api/v1/dashboard/department", { cookie: departmentCookie });
  const departmentDashboard = response.body.data;
  check(departmentDashboard.department === "ENGINEERING", "Department dashboard exposes own department only");
  check(departmentDashboard.scope.division === controller.division, "Department dashboard enforces own division");
  check(departmentDashboard.operationalPlan.planId === optimizedPlan.planId && departmentDashboard.operationalPlan.status === "LOCKED", "Department dashboard exposes only operational locked Plan identity");
  check(departmentDashboard.maintenance.consideredTaskCount === 5, "Department dashboard counts own task universe");
  check(departmentDashboard.maintenance.scheduledTaskCount === 5 && departmentDashboard.maintenance.unscheduledTaskCount === 0, "Department dashboard counts own scheduled and unscheduled tasks");
  check(departmentDashboard.maintenance.criticalTaskCoveragePct === 100, "Department dashboard calculates own critical coverage");
  check(departmentDashboard.upcomingBlocks.length === 4, "Department dashboard includes only own upcoming involved blocks");
  check(departmentDashboard.resources.length === 1, "Department dashboard returns only accessible involved Resources");
  check(!Object.hasOwn(departmentDashboard, "comparison") && !Object.hasOwn(departmentDashboard, "baseline"), "Department dashboard does not expose integrated comparison or baseline Plan");

  const statusesAfter = await prisma.maintenanceTask.findMany({
    where: { taskId: { startsWith: prefix } }, select: { id: true, status: true }, orderBy: { id: "asc" },
  });
  const resourceAfter = await prisma.resource.findUnique({ where: { id: resource.id } });
  const plansAfter = await prisma.plan.findMany({
    where: { planningRunId: mainRun.id }, select: { id: true, status: true }, orderBy: { id: "asc" },
  });
  check(JSON.stringify(statusesAfter) === JSON.stringify(statusesBefore), "KPI and dashboard GETs do not mutate MaintenanceTask");
  check(resourceAfter.status === resourceBefore.status && resourceAfter.isActive === resourceBefore.isActive, "KPI and dashboard GETs do not mutate Resource");
  check(plansAfter.find((plan) => plan.id === baselinePlan.id).status === "REJECTED" && plansAfter.find((plan) => plan.id === optimizedPlan.id).status === "LOCKED", "KPI and dashboard GETs do not mutate Plan status");
  check(externalCalls === 0, "Stage 19 makes no AI, CP-SAT, corridor, Resource Matching, or duration/overrun calls");

  const migration = await prisma.$queryRawUnsafe(
    "SELECT migration_name FROM \"_prisma_migrations\" WHERE migration_name = '20260911100000_add_plan_kpi_snapshots'",
  );
  check(migration.length === 1, "Stage 19 migration is applied");
  console.log(`Stage 19 verification passed (${checks} checks, deterministic PostgreSQL KPI and dashboard integration).`);
} finally {
  if (backendServer?.listening) await new Promise((resolve) => backendServer.close(resolve));
  if (trapServer?.listening) await new Promise((resolve) => trapServer.close(resolve));
  if (originalAiUrl === undefined) delete process.env.AI_SERVICE_URL;
  else process.env.AI_SERVICE_URL = originalAiUrl;
  if (originalOptimizerUrl === undefined) delete process.env.OPTIMIZER_SERVICE_URL;
  else process.env.OPTIMIZER_SERVICE_URL = originalOptimizerUrl;
  await cleanup().catch(() => undefined);
  await prisma.$disconnect();
}
