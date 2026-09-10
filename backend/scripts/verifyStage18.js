import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";

const password = process.env.DEMO_USER_PASSWORD;
if (!password) throw new Error("DEMO_USER_PASSWORD is required for Stage 18 verification");

const prefix = `S18TEST_${Date.now()}_`;
const horizonStart = new Date("2098-01-01T00:00:00Z");
const horizonEnd = new Date("2098-01-01T12:00:00Z");
const at = (hour, minute = 0) => new Date(Date.UTC(2098, 0, 1, hour, minute));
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
const expectStatus = async (status, path, options) => {
  const response = await request(path, options);
  check(response.status === status, `${options?.method || "GET"} ${path} returns ${status}`);
  return response;
};
const login = async (email) => {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password },
  });
  check(response.status === 200, `${email} login succeeds`);
  return response.cookie.split(";", 1)[0];
};

const cleanupTriggers = async () => {
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "s18_test_skip_task_update" ON "MaintenanceTask"');
  await prisma.$executeRawUnsafe("DROP FUNCTION IF EXISTS s18_test_skip_task_update()");
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "s18_test_fail_lock_audit" ON "PlanAuditEvent"');
  await prisma.$executeRawUnsafe("DROP FUNCTION IF EXISTS s18_test_fail_lock_audit()");
};
const cleanup = async () => {
  await cleanupTriggers();
  await prisma.planAuditEvent.deleteMany({ where: { plan: { planId: { startsWith: prefix } } } });
  await prisma.planningRun.deleteMany({ where: { runId: { startsWith: prefix } } });
  await prisma.resourceAvailability.deleteMany({ where: { resource: { resourceId: { startsWith: prefix } } } });
  await prisma.resource.deleteMany({ where: { resourceId: { startsWith: prefix } } });
  await prisma.maintenanceTask.deleteMany({ where: { taskId: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { assetId: { startsWith: prefix } } });
  await prisma.section.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.station.deleteMany({ where: { code: { startsWith: prefix } } });
};

const runFor = (createdByUserId, suffix, status = "SUCCEEDED") =>
  prisma.planningRun.create({ data: {
    runId: `${prefix}${suffix}_RUN`, planningType: "WEEKLY", strategy: "BALANCED",
    horizonStart, horizonEnd, status, createdByUserId,
  } });

const planFor = (run, suffix, {
  kind = "BASELINE",
  status = "DRAFT",
  solverStatus = null,
  blocks = [],
  unscheduled = [],
} = {}) => prisma.plan.create({ data: {
  planId: `${prefix}${suffix}_PLAN`, planningRunId: run.id, kind,
  plannerEngine: kind === "OPTIMIZED" ? "CP_SAT" : "BASELINE_HEURISTIC",
  plannerVersion: kind === "OPTIMIZED" ? "cp-sat-v1" : "baseline-v1",
  solverStatus, solverVersion: kind === "OPTIMIZED" ? "cp-sat-v1" : null,
  status,
  blocks: { create: blocks.map((block, index) => ({
    blockId: `${prefix}${suffix}_BLOCK_${index + 1}`,
    sectionId: block.section.id,
    startTime: block.start,
    endTime: block.end,
    blockTypes: ["TRAFFIC"],
    requestedDurationMin: Math.max(1, Math.round((block.end - block.start) / 60_000)),
    reservedDurationMin: Math.max(1, Math.round((block.end - block.start) / 60_000)),
    tasks: { create: block.tasks.map((task) => ({ maintenanceTaskId: task.id })) },
    resources: { create: (block.resources || []).map((resource) => ({ resourceId: resource.id, availabilityProbability: 0.95 })) },
  })) },
  unscheduled: { create: unscheduled.map((task) => ({ maintenanceTaskId: task.id, reasonCode: "NO_FEASIBLE_CANDIDATE", reasonMessage: "No feasible window" })) },
} });

try {
  await cleanup();
  const [controller, admin] = await Promise.all([
    prisma.user.findUnique({ where: { email: "controller@example.com" } }),
    prisma.user.findUnique({ where: { email: "admin@example.com" } }),
  ]);
  if (!controller || !admin) throw new Error("Seeded controller and admin are required");

  const stations = [];
  for (let index = 0; index < 9; index += 1) {
    stations.push(await prisma.station.create({ data: {
      code: `${prefix}ST_${index}`, name: `Stage 18 station ${index}`,
      division: controller.division, zone: controller.zone,
    } }));
  }
  const outsideStations = await Promise.all([0, 1].map((index) => prisma.station.create({ data: {
    code: `${prefix}OUT_ST_${index}`, name: `Outside ${index}`,
    division: `${prefix}OUT`, zone: "OUT",
  } })));
  const sections = [];
  for (let index = 1; index < stations.length; index += 1) {
    sections.push(await prisma.section.create({ data: {
      externalId: `${prefix}SEC_${index}`, name: `Section ${index}`,
      fromStationId: stations[0].id, toStationId: stations[index].id,
      distanceKm: 10 + index,
    } }));
  }
  const outsideSection = await prisma.section.create({ data: {
    externalId: `${prefix}OUT_SEC`, name: "Outside section",
    fromStationId: outsideStations[0].id, toStationId: outsideStations[1].id,
    distanceKm: 5,
  } });
  const assetBySection = new Map();
  const assetFor = async (section) => {
    if (assetBySection.has(section.id)) return assetBySection.get(section.id);
    const asset = await prisma.asset.create({ data: {
      assetId: `${prefix}ASSET_${section.id}`, department: "ENGINEERING",
      assetType: "TEST_ASSET", sectionId: section.id, sourceSystem: "SYNTHETIC",
    } });
    assetBySection.set(section.id, asset);
    return asset;
  };
  let taskSequence = 0;
  const taskFor = async (section, status = "VALIDATED", label = "TASK") => {
    const sequence = ++taskSequence;
    const asset = await assetFor(section);
    return prisma.maintenanceTask.create({ data: {
      taskId: `${prefix}${label}_${sequence}`, assetId: asset.id,
      sectionId: section.id, department: "ENGINEERING",
      workType: "Stage 18 test", defectSeverity: "HIGH",
      dueDate: horizonEnd, earliestStart: horizonStart, latestFinish: horizonEnd,
      requestedDurationMin: 60, status, sourceSystem: "SYNTHETIC",
    } });
  };
  let resourceSequence = 0;
  const resourceFor = async ({ active = true, from = horizonStart, to = horizonEnd } = {}) => {
    resourceSequence += 1;
    return prisma.resource.create({ data: {
      resourceId: `${prefix}RESOURCE_${resourceSequence}`,
      resourceType: "MAINTENANCE_CREW", department: "ENGINEERING",
      baseStationId: stations[0].id, skills: ["TEST"], capacity: 5,
      status: "AVAILABLE", isActive: active, source: "SYNTHETIC",
      availability: { create: [{ availableFrom: from, availableTo: to }] },
    } });
  };

  trapServer = http.createServer((_req, res) => {
    externalCalls += 1;
    res.writeHead(500).end();
  });
  trapServer.listen(0, "127.0.0.1");
  await once(trapServer, "listening");
  const trapUrl = `http://127.0.0.1:${trapServer.address().port}`;
  process.env.AI_SERVICE_URL = trapUrl;
  process.env.OPTIMIZER_SERVICE_URL = trapUrl;
  backendServer = http.createServer(app);
  backendServer.listen(0, "127.0.0.1");
  await once(backendServer, "listening");
  baseUrl = `http://127.0.0.1:${backendServer.address().port}`;

  const [adminCookie, controllerCookie, departmentCookie] = await Promise.all([
    login("admin@example.com"),
    login("controller@example.com"),
    login("engineering.user@example.com"),
  ]);

  const mainTask = await taskFor(sections[0]);
  const mainUnscheduled = await taskFor(sections[0]);
  const siblingTask = await taskFor(sections[0]);
  const mainResource = await resourceFor();
  const mainRun = await runFor(controller.id, "MAIN");
  const baseline = await planFor(mainRun, "MAIN_BASE", {
    blocks: [{ section: sections[0], start: at(0), end: at(1), tasks: [siblingTask] }],
  });
  const optimized = await planFor(mainRun, "MAIN_OPT", {
    kind: "OPTIMIZED", solverStatus: "OPTIMAL",
    blocks: [{ section: sections[0], start: at(1), end: at(2), tasks: [mainTask], resources: [mainResource] }],
    unscheduled: [mainUnscheduled],
  });

  await expectStatus(401, `/api/v1/plans/${optimized.planId}/submit`, { method: "POST" });
  await expectStatus(403, `/api/v1/plans/${optimized.planId}/submit`, { method: "POST", cookie: departmentCookie });
  let response = await expectStatus(200, `/api/v1/planning/runs/${mainRun.runId}/operational-plan`, { cookie: controllerCookie });
  check(response.body.data === null, "Operational plan is null before lock");
  await expectStatus(409, `/api/v1/plans/${baseline.planId}/approve`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(409, `/api/v1/plans/${baseline.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  response = await expectStatus(200, `/api/v1/plans/${optimized.planId}/submit`, { method: "POST", cookie: controllerCookie, body: { remarks: "Ready for review" } });
  check(response.body.data.status === "SUBMITTED", "DRAFT transitions to SUBMITTED");
  check((await prisma.maintenanceTask.findUnique({ where: { id: mainTask.id } })).status === "VALIDATED", "Submit does not mutate task status");
  await expectStatus(409, `/api/v1/plans/${optimized.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  response = await expectStatus(200, `/api/v1/plans/${optimized.planId}/approve`, { method: "POST", cookie: controllerCookie, body: { remarks: "Reviewed" } });
  check(response.body.data.status === "APPROVED", "SUBMITTED transitions to APPROVED");
  check((await prisma.maintenanceTask.findUnique({ where: { id: mainTask.id } })).status === "VALIDATED", "Approve does not mutate task status");

  const beforeReadiness = await Promise.all([
    prisma.planAuditEvent.count({ where: { planId: optimized.id } }),
    prisma.maintenanceTask.findUnique({ where: { id: mainTask.id }, select: { status: true } }),
    prisma.planningRun.findUnique({ where: { id: mainRun.id }, select: { operationalPlanId: true } }),
  ]);
  response = await expectStatus(200, `/api/v1/plans/${optimized.planId}/lock-readiness`, { cookie: controllerCookie });
  check(response.body.data.ready === true, "Readiness reports ready=true for a valid OPTIMAL plan");
  const afterReadiness = await Promise.all([
    prisma.planAuditEvent.count({ where: { planId: optimized.id } }),
    prisma.maintenanceTask.findUnique({ where: { id: mainTask.id }, select: { status: true } }),
    prisma.planningRun.findUnique({ where: { id: mainRun.id }, select: { operationalPlanId: true } }),
  ]);
  check(JSON.stringify(beforeReadiness) === JSON.stringify(afterReadiness), "Readiness performs zero database mutations");

  response = await expectStatus(200, `/api/v1/plans/${optimized.planId}/lock`, { method: "POST", cookie: controllerCookie, body: { remarks: "Activate plan" } });
  check(response.body.data.status === "LOCKED", "APPROVED transitions to LOCKED");
  const [lockedRun, lockedMain, lockedUnscheduled, lockedResource, rejectedSibling] = await Promise.all([
    prisma.planningRun.findUnique({ where: { id: mainRun.id } }),
    prisma.maintenanceTask.findUnique({ where: { id: mainTask.id } }),
    prisma.maintenanceTask.findUnique({ where: { id: mainUnscheduled.id } }),
    prisma.resource.findUnique({ where: { id: mainResource.id } }),
    prisma.plan.findUnique({ where: { id: baseline.id } }),
  ]);
  check(lockedRun.operationalPlanId === optimized.id, "PlanningRun points to the locked operational Plan");
  check(lockedMain.status === "PLANNED", "Scheduled task transitions VALIDATED to PLANNED");
  check(lockedUnscheduled.status === "VALIDATED", "Unscheduled task remains VALIDATED");
  check(lockedResource.status === "AVAILABLE", "Resource status remains unchanged after lock");
  check(rejectedSibling.status === "REJECTED", "Alternative Plan is preserved and automatically rejected");
  response = await expectStatus(200, `/api/v1/planning/runs/${mainRun.runId}/operational-plan`, { cookie: controllerCookie });
  check(response.body.data.planId === optimized.planId && response.body.data.status === "LOCKED", "Operational Plan endpoint returns authoritative Plan");
  await expectStatus(409, `/api/v1/plans/${optimized.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(409, `/api/v1/plans/${optimized.planId}/submit`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(409, `/api/v1/plans/${optimized.planId}/approve`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(409, `/api/v1/plans/${baseline.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(200, `/api/v1/plans/${optimized.planId}`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/plans/${baseline.planId}`, { cookie: controllerCookie });

  response = await expectStatus(200, `/api/v1/plans/${optimized.planId}/audit`, { cookie: controllerCookie });
  check(response.body.data.map((event) => event.action).join() === "SUBMITTED,APPROVED,LOCKED", "Submit, approve, and lock audits are complete and ordered");
  check(response.body.data[0].reason === "Ready for review" && response.body.data[1].reason === "Reviewed" && response.body.data[2].reason === "Activate plan", "Workflow remarks are preserved");
  check(response.body.data.every((event) => event.actor.name === controller.name && event.actor.passwordHash === undefined), "Audit actor is correct and excludes sensitive fields");
  response = await expectStatus(200, `/api/v1/plans/${baseline.planId}/audit`, { cookie: controllerCookie });
  check(response.body.data[0].action === "ALTERNATIVE_REJECTED", "Sibling audit records ALTERNATIVE_REJECTED");
  check(response.body.data[0].reason === "ALTERNATIVE_PLAN_NOT_SELECTED", "Sibling audit preserves the system reason");

  const rejectTask = await taskFor(sections[1]);
  const rejectRun = await runFor(controller.id, "REJECT");
  const rejectPlan = await planFor(rejectRun, "REJECT", { blocks: [{ section: sections[1], start: at(2), end: at(3), tasks: [rejectTask] }] });
  await expectStatus(400, `/api/v1/plans/${rejectPlan.planId}/reject`, { method: "POST", cookie: controllerCookie, body: { reason: " " } });
  await expectStatus(200, `/api/v1/plans/${rejectPlan.planId}/submit`, { method: "POST", cookie: controllerCookie, body: {} });
  response = await expectStatus(200, `/api/v1/plans/${rejectPlan.planId}/reject`, { method: "POST", cookie: controllerCookie, body: { reason: "Traffic impact" } });
  check(response.body.data.status === "REJECTED", "SUBMITTED transitions to REJECTED");
  check((await prisma.maintenanceTask.findUnique({ where: { id: rejectTask.id } })).status === "VALIDATED", "Reject does not mutate task status");
  await expectStatus(409, `/api/v1/plans/${rejectPlan.planId}/approve`, { method: "POST", cookie: controllerCookie, body: {} });
  response = await expectStatus(200, `/api/v1/plans/${rejectPlan.planId}/audit`, { cookie: controllerCookie });
  check(response.body.data[1].action === "REJECTED" && response.body.data[1].reason === "Traffic impact", "Reject audit preserves its required reason");

  const outsideTask = await taskFor(outsideSection);
  const outsideRun = await runFor(controller.id, "OUTSIDE");
  const outsidePlan = await planFor(outsideRun, "OUTSIDE", { blocks: [{ section: outsideSection, start: at(3), end: at(4), tasks: [outsideTask] }] });
  await expectStatus(403, `/api/v1/plans/${outsidePlan.planId}/submit`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(403, `/api/v1/plans/${outsidePlan.planId}/lock-readiness`, { cookie: controllerCookie });
  await expectStatus(403, `/api/v1/plans/${outsidePlan.planId}/audit`, { cookie: controllerCookie });
  await expectStatus(403, `/api/v1/planning/runs/${outsideRun.runId}/operational-plan`, { cookie: controllerCookie });
  await expectStatus(200, `/api/v1/plans/${outsidePlan.planId}/submit`, { method: "POST", cookie: adminCookie, body: {} });

  const baselineTask = await taskFor(sections[2]);
  const baselineRun = await runFor(controller.id, "BASELINE_LOCK");
  const baselineLock = await planFor(baselineRun, "BASELINE_LOCK", { blocks: [{ section: sections[2], start: at(3), end: at(4), tasks: [baselineTask] }] });
  await expectStatus(200, `/api/v1/plans/${baselineLock.planId}/submit`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(200, `/api/v1/plans/${baselineLock.planId}/approve`, { method: "POST", cookie: controllerCookie, body: {} });
  await expectStatus(200, `/api/v1/plans/${baselineLock.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  check((await prisma.planningRun.findUnique({ where: { id: baselineRun.id } })).operationalPlanId === baselineLock.id, "BASELINE Plan can become operational");

  const feasibleTask = await taskFor(sections[3]);
  const feasibleRun = await runFor(controller.id, "FEASIBLE");
  const feasiblePlan = await planFor(feasibleRun, "FEASIBLE", { kind: "OPTIMIZED", solverStatus: "FEASIBLE", status: "APPROVED", blocks: [{ section: sections[3], start: at(4), end: at(5), tasks: [feasibleTask] }] });
  await expectStatus(200, `/api/v1/plans/${feasiblePlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  check((await prisma.plan.findUnique({ where: { id: feasiblePlan.id } })).status === "LOCKED", "FEASIBLE optimized Plan can lock");

  const invalidCases = [];
  const emptyRun = await runFor(controller.id, "EMPTY");
  invalidCases.push([await planFor(emptyRun, "EMPTY", { status: "APPROVED" }), "PLAN_EMPTY"]);
  const outsideHorizonTask = await taskFor(sections[4]);
  const outsideHorizonRun = await runFor(controller.id, "HORIZON");
  invalidCases.push([await planFor(outsideHorizonRun, "HORIZON", { status: "APPROVED", blocks: [{ section: sections[4], start: new Date("2097-12-31T23:00:00Z"), end: at(0, 30), tasks: [outsideHorizonTask] }] }), "BLOCK_OUTSIDE_HORIZON"]);
  const mismatchTask = await taskFor(sections[5]);
  const mismatchRun = await runFor(controller.id, "MISMATCH");
  invalidCases.push([await planFor(mismatchRun, "MISMATCH", { status: "APPROVED", blocks: [{ section: sections[4], start: at(5), end: at(6), tasks: [mismatchTask] }] }), "TASK_SECTION_CONFLICT"]);
  const failedTask = await taskFor(sections[5]);
  const failedRun = await runFor(controller.id, "FAILED", "FAILED");
  invalidCases.push([await planFor(failedRun, "FAILED", { status: "APPROVED", blocks: [{ section: sections[5], start: at(6), end: at(7), tasks: [failedTask] }] }), "PLAN_NOT_LOCKABLE"]);
  const plannedTask = await taskFor(sections[6], "PLANNED", "ALREADY_PLANNED");
  const plannedRun = await runFor(controller.id, "TASK_CONFLICT");
  invalidCases.push([await planFor(plannedRun, "TASK_CONFLICT", { status: "APPROVED", blocks: [{ section: sections[6], start: at(7), end: at(8), tasks: [plannedTask] }] }), "TASK_ALREADY_PLANNED"]);
  const inactiveTask = await taskFor(sections[7]);
  const inactiveResource = await resourceFor({ active: false });
  const inactiveRun = await runFor(controller.id, "INACTIVE");
  invalidCases.push([await planFor(inactiveRun, "INACTIVE", { status: "APPROVED", blocks: [{ section: sections[7], start: at(8), end: at(9), tasks: [inactiveTask], resources: [inactiveResource] }] }), "RESOURCE_INACTIVE"]);
  const unavailableTask = await taskFor(sections[7]);
  const unavailableResource = await resourceFor({ from: at(0), to: at(1) });
  const unavailableRun = await runFor(controller.id, "UNAVAILABLE");
  invalidCases.push([await planFor(unavailableRun, "UNAVAILABLE", { status: "APPROVED", blocks: [{ section: sections[7], start: at(9), end: at(10), tasks: [unavailableTask], resources: [unavailableResource] }] }), "RESOURCE_AVAILABILITY_CONFLICT"]);
  for (const [plan, code] of invalidCases) {
    response = await expectStatus(200, `/api/v1/plans/${plan.planId}/lock-readiness`, { cookie: controllerCookie });
    check(response.body.data.ready === false && response.body.data.conflicts.some((item) => item.code === code), `Readiness detects ${code}`);
    response = await expectStatus(409, `/api/v1/plans/${plan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
    check(response.body.code === code, `Lock reports ${code}`);
  }

  const sharedResource = await resourceFor();
  const seedTask = await taskFor(sections[1]);
  const seedRun = await runFor(controller.id, "CONFLICT_SEED");
  const seedPlan = await planFor(seedRun, "CONFLICT_SEED", { status: "APPROVED", blocks: [{ section: sections[1], start: at(5), end: at(6), tasks: [seedTask], resources: [sharedResource] }] });
  await expectStatus(200, `/api/v1/plans/${seedPlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  const resourceConflictTask = await taskFor(sections[2]);
  const resourceConflictRun = await runFor(controller.id, "RESOURCE_CONFLICT");
  const resourceConflictPlan = await planFor(resourceConflictRun, "RESOURCE_CONFLICT", { status: "APPROVED", blocks: [{ section: sections[2], start: at(5, 30), end: at(6, 30), tasks: [resourceConflictTask], resources: [sharedResource] }] });
  response = await expectStatus(200, `/api/v1/plans/${resourceConflictPlan.planId}/lock-readiness`, { cookie: controllerCookie });
  check(response.body.data.conflicts.some((item) => item.code === "RESOURCE_LOCK_CONFLICT"), "Readiness detects locked Resource overlap");
  response = await expectStatus(409, `/api/v1/plans/${resourceConflictPlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  check(response.body.code === "RESOURCE_LOCK_CONFLICT", "Overlapping locked Resource assignment blocks lock");
  const sectionConflictTask = await taskFor(sections[1]);
  const sectionConflictRun = await runFor(controller.id, "SECTION_CONFLICT");
  const sectionConflictPlan = await planFor(sectionConflictRun, "SECTION_CONFLICT", { status: "APPROVED", blocks: [{ section: sections[1], start: at(5, 30), end: at(6, 30), tasks: [sectionConflictTask] }] });
  response = await expectStatus(200, `/api/v1/plans/${sectionConflictPlan.planId}/lock-readiness`, { cookie: controllerCookie });
  check(response.body.data.conflicts.some((item) => item.code === "SECTION_LOCK_CONFLICT"), "Readiness detects locked Section overlap");
  response = await expectStatus(409, `/api/v1/plans/${sectionConflictPlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  check(response.body.code === "SECTION_LOCK_CONFLICT", "Overlapping locked Section block prevents lock");
  const touchingTask = await taskFor(sections[1]);
  const touchingRun = await runFor(controller.id, "TOUCHING");
  const touchingPlan = await planFor(touchingRun, "TOUCHING", { status: "APPROVED", blocks: [{ section: sections[1], start: at(6), end: at(7), tasks: [touchingTask], resources: [sharedResource] }] });
  await expectStatus(200, `/api/v1/plans/${touchingPlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  check((await prisma.plan.findUnique({ where: { id: touchingPlan.id } })).status === "LOCKED", "Touching Resource and Section intervals are permitted");

  const sameRun = await runFor(controller.id, "CONCURRENT_SAME_RUN");
  const sameTaskA = await taskFor(sections[4]);
  const sameTaskB = await taskFor(sections[5]);
  const samePlanA = await planFor(sameRun, "CONCURRENT_A", { status: "APPROVED", blocks: [{ section: sections[4], start: at(8), end: at(9), tasks: [sameTaskA] }] });
  const samePlanB = await planFor(sameRun, "CONCURRENT_B", { kind: "OPTIMIZED", solverStatus: "OPTIMAL", status: "APPROVED", blocks: [{ section: sections[5], start: at(8), end: at(9), tasks: [sameTaskB] }] });
  const sameResults = await Promise.all([
    request(`/api/v1/plans/${samePlanA.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} }),
    request(`/api/v1/plans/${samePlanB.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} }),
  ]);
  check(sameResults.filter((item) => item.status === 200).length === 1 && sameResults.filter((item) => item.status === 409).length === 1, "Concurrent same-run locks select exactly one operational Plan");
  const sameRunAfter = await prisma.planningRun.findUnique({ where: { id: sameRun.id }, include: { plans: true } });
  check(sameRunAfter.plans.filter((plan) => plan.status === "LOCKED").length === 1 && sameRunAfter.operationalPlanId !== null, "Same-run concurrency leaves exactly one LOCKED Plan and pointer");

  const concurrentResource = await resourceFor();
  const concurrentRuns = await Promise.all([runFor(controller.id, "CONCURRENT_RESOURCE_A"), runFor(controller.id, "CONCURRENT_RESOURCE_B")]);
  const concurrentTasks = await Promise.all([taskFor(sections[6]), taskFor(sections[7])]);
  const concurrentPlans = await Promise.all([
    planFor(concurrentRuns[0], "CONCURRENT_RESOURCE_A", { status: "APPROVED", blocks: [{ section: sections[6], start: at(10), end: at(11), tasks: [concurrentTasks[0]], resources: [concurrentResource] }] }),
    planFor(concurrentRuns[1], "CONCURRENT_RESOURCE_B", { status: "APPROVED", blocks: [{ section: sections[7], start: at(10), end: at(11), tasks: [concurrentTasks[1]], resources: [concurrentResource] }] }),
  ]);
  const resourceResults = await Promise.all(concurrentPlans.map((plan) => request(`/api/v1/plans/${plan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} })));
  check(resourceResults.filter((item) => item.status === 200).length === 1 && resourceResults.filter((item) => item.status === 409).length === 1, "Concurrent overlapping Resource locks allow exactly one reservation");

  const sectionRuns = await Promise.all([runFor(controller.id, "CONCURRENT_SECTION_A"), runFor(controller.id, "CONCURRENT_SECTION_B")]);
  const sectionTasks = await Promise.all([taskFor(sections[0]), taskFor(sections[0])]);
  const sectionPlans = await Promise.all([
    planFor(sectionRuns[0], "CONCURRENT_SECTION_A", { status: "APPROVED", blocks: [{ section: sections[0], start: at(9), end: at(10), tasks: [sectionTasks[0]] }] }),
    planFor(sectionRuns[1], "CONCURRENT_SECTION_B", { status: "APPROVED", blocks: [{ section: sections[0], start: at(9), end: at(10), tasks: [sectionTasks[1]] }] }),
  ]);
  const sectionResults = await Promise.all(sectionPlans.map((plan) => request(`/api/v1/plans/${plan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} })));
  check(sectionResults.filter((item) => item.status === 200).length === 1 && sectionResults.filter((item) => item.status === 409).length === 1, "Concurrent overlapping Section locks allow exactly one closure");

  const rollbackTask = await taskFor(sections[3], "VALIDATED", "COUNT_MISMATCH");
  const rollbackSiblingTask = await taskFor(sections[3]);
  const rollbackRun = await runFor(controller.id, "ROLLBACK");
  const rollbackPlan = await planFor(rollbackRun, "ROLLBACK", { status: "APPROVED", blocks: [{ section: sections[3], start: at(11), end: horizonEnd, tasks: [rollbackTask] }] });
  const rollbackSibling = await planFor(rollbackRun, "ROLLBACK_SIBLING", { kind: "OPTIMIZED", solverStatus: "OPTIMAL", blocks: [{ section: sections[3], start: at(10), end: at(11), tasks: [rollbackSiblingTask] }] });
  await prisma.$executeRawUnsafe(`CREATE FUNCTION s18_test_skip_task_update() RETURNS trigger AS $$ BEGIN IF NEW."taskId" LIKE '${prefix}COUNT_MISMATCH%' AND NEW.status = 'PLANNED' THEN RETURN NULL; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER "s18_test_skip_task_update" BEFORE UPDATE ON "MaintenanceTask" FOR EACH ROW EXECUTE FUNCTION s18_test_skip_task_update()');
  response = await expectStatus(409, `/api/v1/plans/${rollbackPlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  check(response.body.code === "TASK_STATE_CONFLICT", "Conditional task-update count mismatch is controlled");
  const [rollbackPlanAfter, rollbackSiblingAfter, rollbackRunAfter, rollbackTaskAfter, rollbackAudits] = await Promise.all([
    prisma.plan.findUnique({ where: { id: rollbackPlan.id } }),
    prisma.plan.findUnique({ where: { id: rollbackSibling.id } }),
    prisma.planningRun.findUnique({ where: { id: rollbackRun.id } }),
    prisma.maintenanceTask.findUnique({ where: { id: rollbackTask.id } }),
    prisma.planAuditEvent.count({ where: { planId: { in: [rollbackPlan.id, rollbackSibling.id] } } }),
  ]);
  check(rollbackPlanAfter.status === "APPROVED", "Failed transaction rolls Plan status back");
  check(rollbackSiblingAfter.status === "DRAFT", "Failed transaction preserves sibling status");
  check(rollbackRunAfter.operationalPlanId === null, "Failed transaction rolls operationalPlanId back");
  check(rollbackTaskAfter.status === "VALIDATED", "Failed transaction rolls task state back");
  check(rollbackAudits === 0, "Failed transaction creates no audit rows");
  await cleanupTriggers();

  const lateTask = await taskFor(sections[2]);
  const lateSiblingTask = await taskFor(sections[2]);
  const lateRun = await runFor(controller.id, "LATE_ROLLBACK");
  const latePlan = await planFor(lateRun, "LATE_ROLLBACK", { status: "APPROVED", blocks: [{ section: sections[2], start: at(10), end: at(11), tasks: [lateTask] }] });
  const lateSibling = await planFor(lateRun, "LATE_ROLLBACK_SIBLING", { kind: "OPTIMIZED", solverStatus: "OPTIMAL", blocks: [{ section: sections[2], start: at(11), end: horizonEnd, tasks: [lateSiblingTask] }] });
  await prisma.$executeRawUnsafe(`CREATE FUNCTION s18_test_fail_lock_audit() RETURNS trigger AS $$ BEGIN IF NEW.action = 'LOCKED' AND EXISTS (SELECT 1 FROM "Plan" WHERE id = NEW."planId" AND "planId" LIKE '${prefix}LATE_ROLLBACK_PLAN') THEN RAISE EXCEPTION 'forced Stage 18 audit failure'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER "s18_test_fail_lock_audit" BEFORE INSERT ON "PlanAuditEvent" FOR EACH ROW EXECUTE FUNCTION s18_test_fail_lock_audit()');
  const originalConsoleError = console.error;
  console.error = () => undefined;
  try {
    await expectStatus(500, `/api/v1/plans/${latePlan.planId}/lock`, { method: "POST", cookie: controllerCookie, body: {} });
  } finally {
    console.error = originalConsoleError;
  }
  const [latePlanAfter, lateSiblingAfter, lateRunAfter, lateTaskAfter, lateAudits] = await Promise.all([
    prisma.plan.findUnique({ where: { id: latePlan.id } }),
    prisma.plan.findUnique({ where: { id: lateSibling.id } }),
    prisma.planningRun.findUnique({ where: { id: lateRun.id } }),
    prisma.maintenanceTask.findUnique({ where: { id: lateTask.id } }),
    prisma.planAuditEvent.count({ where: { planId: { in: [latePlan.id, lateSibling.id] } } }),
  ]);
  check(latePlanAfter.status === "APPROVED", "Late transaction failure rolls locked Plan status back");
  check(lateSiblingAfter.status === "DRAFT", "Late transaction failure rolls sibling rejection back");
  check(lateRunAfter.operationalPlanId === null, "Late transaction failure rolls operational pointer back");
  check(lateTaskAfter.status === "VALIDATED", "Late transaction failure rolls task transition back");
  check(lateAudits === 0, "Late transaction failure rolls all audit inserts back");
  await cleanupTriggers();

  const migration = await prisma.$queryRawUnsafe("SELECT migration_name FROM \"_prisma_migrations\" WHERE migration_name = '20260910100000_add_plan_approval_locking_audit'");
  check(migration.length === 1, "Stage 18 migration is applied");
  check(externalCalls === 0, "Submit, approve, reject, lock, and readiness make no AI or CP-SAT calls");
  console.log(`Stage 18 verification passed (${checks} checks, PostgreSQL workflow and concurrency integration).`);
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
