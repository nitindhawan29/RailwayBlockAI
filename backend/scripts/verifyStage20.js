import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { createReplanningRun } from "../src/services/replanning/replanService.js";
import { parseReplanningRunBody } from "../src/utils/replanningValidation.js";

const password = process.env.DEMO_USER_PASSWORD;
if (!password) throw new Error("DEMO_USER_PASSWORD is required for Stage 20 verification");

const prefix = `S20TEST_${Date.now()}_`;
const horizonStart = new Date("2099-09-10T00:00:00Z");
const horizonEnd = new Date("2099-09-10T08:00:00Z");
const at = (minutes) => new Date(horizonStart.getTime() + minutes * 60_000);
let checks = 0;
let server;
let baseUrl;
const createdReplanIds = [];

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
  return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie") };
};
const login = async (email) => {
  const response = await request("/api/v1/auth/login", { method: "POST", body: { email, password } });
  check(response.status === 200, `${email} login succeeds`);
  return response.cookie.split(";", 1)[0];
};
const cleanup = async () => {
  const roots = await prisma.plan.findMany({
    where: { planId: { startsWith: prefix } },
    select: { id: true },
  });
  const candidates = await prisma.plan.findMany({
    where: { sourcePlanId: { not: null } },
    select: { id: true, sourcePlanId: true, planningRunId: true },
  });
  const connectedPlanIds = new Set(roots.map((item) => item.id));
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const plan of candidates) {
      if (connectedPlanIds.has(plan.sourcePlanId) && !connectedPlanIds.has(plan.id)) {
        connectedPlanIds.add(plan.id);
        expanded = true;
      }
    }
  }
  const connectedIds = [...connectedPlanIds];
  const tracked = connectedIds.length
    ? await prisma.replanningRun.findMany({
        where: { OR: [{ sourcePlanId: { in: connectedIds } }, { resultPlanId: { in: connectedIds } }] },
        select: { id: true, planningRunId: true, resultPlanId: true },
      })
    : [];
  const resultPlanIds = [...new Set([...connectedIds, ...tracked.map((item) => item.resultPlanId).filter(Boolean)])];
  const replanPlanningRunIds = [...new Set([
    ...tracked.map((item) => item.planningRunId),
    ...candidates.filter((item) => connectedPlanIds.has(item.id)).map((item) => item.planningRunId),
  ])];
  await prisma.planAuditEvent.deleteMany({ where: { plan: { planId: { startsWith: prefix } } } });
  if (resultPlanIds.length) await prisma.planAuditEvent.deleteMany({ where: { planId: { in: resultPlanIds } } });
  await prisma.planKpiSnapshot.deleteMany({ where: { plan: { planId: { startsWith: prefix } } } });
  if (resultPlanIds.length) await prisma.planKpiSnapshot.deleteMany({ where: { planId: { in: resultPlanIds } } });
  if (tracked.length) await prisma.replanningRun.deleteMany({ where: { id: { in: tracked.map((item) => item.id) } } });
  await prisma.replanningRun.deleteMany({ where: { sourcePlan: { planId: { startsWith: prefix } } } });
  await prisma.plan.updateMany({
    where: {
      OR: [
        { planId: { startsWith: prefix } },
        ...(replanPlanningRunIds.length ? [{ planningRunId: { in: replanPlanningRunIds } }] : []),
      ],
    },
    data: { sourcePlanId: null },
  });
  if (replanPlanningRunIds.length) await prisma.planningRun.deleteMany({ where: { id: { in: replanPlanningRunIds } } });
  await prisma.planningRun.deleteMany({ where: { runId: { startsWith: prefix } } });
  await prisma.trainMovement.deleteMany({ where: { movementId: { startsWith: prefix } } });
  await prisma.corridorAnalysis.deleteMany({ where: { section: { externalId: { startsWith: prefix } } } });
  await prisma.resourceAvailability.deleteMany({ where: { resource: { resourceId: { startsWith: prefix } } } });
  await prisma.resource.deleteMany({ where: { resourceId: { startsWith: prefix } } });
  await prisma.maintenanceTask.deleteMany({ where: { taskId: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { assetId: { startsWith: prefix } } });
  await prisma.section.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.station.deleteMany({ where: { code: { startsWith: prefix } } });
};

const triggerBody = (sourcePlanId, triggerType, trigger, mode = "IMPACTED_ONLY") => ({
  sourcePlanId,
  triggerType,
  mode,
  effectiveAt: horizonStart.toISOString(),
  reason: `Stage 20 ${triggerType} verification`,
  trigger,
});

const workflow = async (planId, cookie, action) => request(`/api/v1/plans/${planId}/${action}`, {
  method: "POST",
  cookie,
  body: action === "reject" ? { reason: "test rejection" } : { remarks: "Stage 20 verification" },
});

try {
  await cleanup();
  const [controller, admin] = await Promise.all([
    prisma.user.findUnique({ where: { email: "controller@example.com" } }),
    prisma.user.findUnique({ where: { email: "admin@example.com" } }),
  ]);
  if (!controller || !admin) throw new Error("Seeded controller and admin are required");

  const [from, to, anchorFrom, anchorTo] = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}FROM`, name: "Stage 20 From", division: controller.division, zone: controller.zone } }),
    prisma.station.create({ data: { code: `${prefix}TO`, name: "Stage 20 To", division: controller.division, zone: controller.zone } }),
    prisma.station.create({ data: { code: `${prefix}ANCHOR_FROM`, name: "Stage 20 Anchor From", division: controller.division, zone: controller.zone } }),
    prisma.station.create({ data: { code: `${prefix}ANCHOR_TO`, name: "Stage 20 Anchor To", division: controller.division, zone: controller.zone } }),
  ]);
  const section = await prisma.section.create({ data: {
    externalId: `${prefix}SEC`, name: "Stage 20 Section", fromStationId: from.id, toStationId: to.id, distanceKm: 15,
  } });
  const anchorSection = await prisma.section.create({ data: {
    externalId: `${prefix}ANCHOR_SEC`, name: "Stage 20 Anchor Section", fromStationId: anchorFrom.id, toStationId: anchorTo.id, distanceKm: 10,
  } });
  const assets = await Promise.all(["OUTAGE", "FROZEN", "EMERGENCY"].map((name) =>
    prisma.asset.create({ data: {
      assetId: `${prefix}ASSET_${name}`, department: name === "OUTAGE" ? "TRD" : "ENGINEERING",
      assetType: "TEST", sectionId: section.id, sourceSystem: "SYNTHETIC",
    } })));
  const createTask = (index, status, extra = {}) => prisma.maintenanceTask.create({ data: {
    taskId: `${prefix}TASK_${index}`, assetId: assets[index].id, sectionId: section.id,
    department: index === 0 ? "TRD" : "ENGINEERING", workType: "Stage 20 work",
    defectSeverity: index === 2 ? "CRITICAL" : "HIGH", dueDate: horizonEnd,
    earliestStart: horizonStart, latestFinish: horizonEnd, requestedDurationMin: 60,
    trafficBlockRequired: false, status, sourceSystem: "SYNTHETIC", ...extra,
  } });
  const [outageTask, frozenTask, emergencyTask] = await Promise.all([
    createTask(0, "PLANNED", { towerWagonRequired: true }),
    createTask(1, "PLANNED"),
    createTask(2, "VALIDATED"),
  ]);
  const anchorAsset = await prisma.asset.create({ data: {
    assetId: `${prefix}ASSET_ANCHOR`, department: "ENGINEERING", assetType: "TEST",
    sectionId: anchorSection.id, sourceSystem: "SYNTHETIC",
  } });
  const anchorTask = await prisma.maintenanceTask.create({ data: {
    taskId: `${prefix}TASK_ANCHOR`, assetId: anchorAsset.id, sectionId: anchorSection.id,
    department: "ENGINEERING", workType: "Stage 20 fixed anchor work",
    defectSeverity: "HIGH", dueDate: horizonEnd, earliestStart: horizonStart,
    latestFinish: horizonEnd, requestedDurationMin: 60, trafficBlockRequired: false,
    status: "PLANNED", sourceSystem: "SYNTHETIC",
  } });
  const resources = await Promise.all(["TW_01", "TW_02"].map((name) =>
    prisma.resource.create({ data: {
      resourceId: `${prefix}${name}`, resourceType: "TOWER_WAGON", department: "TRD",
      baseStationId: from.id, skills: ["OHE"], capacity: 1, status: "AVAILABLE",
      isActive: true, source: "SYNTHETIC",
      availability: { create: { availableFrom: horizonStart, availableTo: horizonEnd } },
    } })));
  const movement = await prisma.trainMovement.create({ data: {
    movementId: `${prefix}MOVEMENT`, trainId: `${prefix}TRAIN`, trainClass: "EXPRESS",
    sectionId: section.id, entryTime: at(0), exitTime: at(30), source: "SYNTHETIC",
  } });
  await prisma.corridorAnalysis.create({ data: {
    sectionId: section.id, blockDurationMin: 60, planningStart: horizonStart, planningEnd: horizonEnd,
    status: "SUCCEEDED", candidateWindows: { create: {
      startTime: horizonStart, endTime: horizonEnd, passengerTrainsAffected: 0,
      freightTrainsAffected: 0, totalTrainsAffected: 0, affectedTrainMinutes: 0, trafficLoadScore: 0,
    } },
  } });
  const sourceRun = await prisma.planningRun.create({ data: {
    runId: `${prefix}SOURCE_RUN`, planningType: "WEEKLY", strategy: "BALANCED",
    horizonStart, horizonEnd, maxSolverTimeSeconds: 10, status: "SUCCEEDED",
    createdByUserId: controller.id, completedAt: new Date(),
  } });
  const source = await prisma.plan.create({ data: {
    planId: `${prefix}PLAN_A`, planningRunId: sourceRun.id, kind: "OPTIMIZED", plannerEngine: "CP_SAT",
    plannerVersion: "cp-sat-v1", solverStatus: "OPTIMAL", solverVersion: "cp-sat-v1", status: "LOCKED",
    blocks: { create: [
      { blockId: `${prefix}BLOCK_A`, sectionId: section.id, startTime: at(60), endTime: at(120), blockTypes: ["POWER"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: outageTask.id } }, resources: { create: { resourceId: resources[0].id, availabilityProbability: 1 } } },
      { blockId: `${prefix}BLOCK_B`, sectionId: section.id, startTime: at(240), endTime: at(300), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: frozenTask.id } } },
      { blockId: `${prefix}BLOCK_ANCHOR`, sectionId: anchorSection.id, startTime: at(120), endTime: at(180), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: anchorTask.id } } },
    ] },
  } });
  await prisma.planningRun.update({ where: { id: sourceRun.id }, data: { operationalPlanId: source.id } });

  server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const [adminCookie, controllerCookie, departmentCookie] = await Promise.all([
    login("admin@example.com"), login("controller@example.com"), login("engineering.user@example.com"),
  ]);

  const outagePayload = triggerBody(source.planId, "RESOURCE_UNAVAILABLE", {
    resourceId: resources[0].resourceId,
    unavailableFrom: at(30).toISOString(),
    unavailableTo: at(180).toISOString(),
  });
  check((await request("/api/v1/replanning/runs", { method: "POST", body: outagePayload })).status === 401, "replanning requires authentication");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: departmentCookie, body: outagePayload })).status === 403, "department users cannot replan");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: { ...outagePayload, effectiveAt: "not-a-timestamp" } })).status === 400, "invalid effectiveAt is rejected");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: { ...outagePayload, trigger: { ...outagePayload.trigger, unexpected: true } } })).status === 400, "trigger-specific payload fields are strict");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: { ...outagePayload, sourcePlanId: `${prefix}MISSING_PLAN` } })).status === 404, "unknown source Plan is rejected with 404");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(source.planId, "RESOURCE_UNAVAILABLE", {
    resourceId: `${prefix}MISSING_RESOURCE`, unavailableFrom: at(30).toISOString(), unavailableTo: at(180).toISOString(),
  }) })).status === 404, "unknown resource is rejected with 404");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(source.planId, "TRAIN_DELAY", {
    movementId: `${prefix}MISSING_MOVEMENT`, delayedEntryTime: at(60).toISOString(), delayedExitTime: at(90).toISOString(),
  }) })).status === 404, "unknown train movement is rejected with 404");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(source.planId, "BLOCK_DISRUPTION", {
    blockId: `${prefix}MISSING_BLOCK`,
  }) })).status === 404, "unknown source block is rejected with 404");
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(source.planId, "EMERGENCY_MAINTENANCE", {
    taskId: `${prefix}MISSING_TASK`,
  }) })).status === 404, "unknown emergency task is rejected with 404");

  await prisma.maintenanceTask.update({ where: { id: emergencyTask.id }, data: { status: "PENDING" } });
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(source.planId, "EMERGENCY_MAINTENANCE", {
    taskId: emergencyTask.taskId,
  }) })).status === 409, "emergency task must be VALIDATED");
  await prisma.maintenanceTask.update({ where: { id: emergencyTask.id }, data: { status: "VALIDATED" } });

  for (const status of ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "SUPERSEDED"]) {
    await prisma.plan.update({
      where: { id: source.id },
      data: { status, supersededAt: status === "SUPERSEDED" ? new Date() : null },
    });
    const rejected = await request("/api/v1/replanning/runs", {
      method: "POST", cookie: controllerCookie, body: outagePayload,
    });
    check(rejected.status === 409, `${status} source Plan is rejected`);
  }
  await prisma.plan.update({ where: { id: source.id }, data: { status: "LOCKED", supersededAt: null } });

  await prisma.planningRun.update({ where: { id: sourceRun.id }, data: { createdByUserId: admin.id } });
  check((await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: outagePayload })).status === 403, "controller cannot replan a source outside ownership scope");
  await prisma.planningRun.update({ where: { id: sourceRun.id }, data: { createdByUserId: controller.id } });

  const pastFixedPayload = {
    ...triggerBody(source.planId, "MANUAL", { affectedBlockIds: [`${prefix}BLOCK_B`] }, "FULL_REMAINING_HORIZON"),
    effectiveAt: at(180).toISOString(),
  };
  const pastFixed = await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: pastFixedPayload });
  if (pastFixed.body.data?.replanId) createdReplanIds.push(pastFixed.body.data.replanId);
  check(pastFixed.status === 201, "FULL_REMAINING_HORIZON replan accepts an in-horizon effective time");
  check(pastFixed.body.data.impact.pastFixedBlockIds.includes(`${prefix}BLOCK_A`), "block ending before effectiveAt is past and fixed");
  const pastFixedPlan = await prisma.plan.findUnique({
    where: { planId: pastFixed.body.data.resultPlan.planId },
    include: { blocks: { include: { tasks: true, resources: true } } },
  });
  const preservedPast = pastFixedPlan.blocks.find((block) => block.tasks.some((item) => item.maintenanceTaskId === outageTask.id));
  check(preservedPast.startTime.getTime() === at(60).getTime() && preservedPast.endTime.getTime() === at(120).getTime(), "past block remains exactly fixed in the proposed Plan");

  const outage = await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: outagePayload });
  if (outage.body.data?.replanId) createdReplanIds.push(outage.body.data.replanId);
  check(outage.status === 201, "controller creates resource-outage replan through real optimizer");
  check(outage.body.data.triggerType === "RESOURCE_UNAVAILABLE", "resource trigger is recorded");
  check(outage.body.data.mode === "IMPACTED_ONLY", "IMPACTED_ONLY mode is recorded");
  check(outage.body.data.resultPlan?.status === "DRAFT", "feasible replan creates DRAFT only");
  const replanB = outage.body.data.resultPlan.planId;
  check(outage.body.data.planningRunId !== sourceRun.runId, "replan receives a new PlanningRun");
  check((await request(`/api/v1/replanning/runs/${outage.body.data.replanId}`, { cookie: controllerCookie })).status === 200, "replan detail API succeeds");
  const impact = await request(`/api/v1/replanning/runs/${outage.body.data.replanId}/impact`, { cookie: controllerCookie });
  check(impact.status === 200, "impact API succeeds");
  check(impact.body.data.affectedBlockIds.includes(`${prefix}BLOCK_A`), "outage overlap marks assigned block affected");
  check(impact.body.data.frozenBlockIds.includes(`${prefix}BLOCK_B`), "unaffected block is frozen");
  const sourceAfterDraft = await prisma.plan.findUnique({ where: { id: source.id }, include: { blocks: true } });
  check(sourceAfterDraft.status === "LOCKED", "draft creation leaves source LOCKED");
  check(sourceAfterDraft.blocks.length === 3, "draft creation preserves source blocks");
  check((await prisma.maintenanceTask.findUnique({ where: { id: outageTask.id } })).status === "PLANNED", "draft creation preserves source task state");
  const proposedB = await prisma.plan.findUnique({ where: { planId: replanB }, include: { blocks: { include: { tasks: true, resources: { include: { resource: true } } } } } });
  const copied = proposedB.blocks.find((block) => block.tasks.some((item) => item.maintenanceTaskId === frozenTask.id));
  check(copied.startTime.getTime() === at(240).getTime() && copied.endTime.getTime() === at(300).getTime(), "frozen block times are exact");
  check(copied.sectionId === section.id, "frozen block Section is exact");
  check(copied.tasks.length === 1 && copied.tasks[0].maintenanceTaskId === frozenTask.id, "frozen block tasks are exact");
  check(copied.resources.length === 0, "frozen block resources are exact");
  const replanned = proposedB.blocks.find((block) => block.tasks.some((item) => item.maintenanceTaskId === outageTask.id));
  check(!replanned || !replanned.resources.some((item) => item.resourceId === resources[0].id) || replanned.endTime <= at(30) || replanned.startTime >= at(180), "outage resource is never assigned during outage");
  check((await request(`/api/v1/plans/${replanB}/timeline`, { cookie: controllerCookie })).status === 200, "timeline API works for REPLAN");
  check((await request(`/api/v1/blocks/${copied.blockId}`, { cookie: controllerCookie })).status === 200, "block detail API works for REPLAN");
  check((await request(`/api/v1/plans/${replanB}/traffic-overlay`, { cookie: controllerCookie })).status === 200, "traffic overlay API works for REPLAN");
  check((await prisma.planAuditEvent.count({ where: { planId: proposedB.id, action: "REPLAN_CREATED" } })) === 1, "REPLAN creation writes exactly one audit event");
  check((await request(`/api/v1/replanning/runs/${outage.body.data.replanId}/comparison`, { cookie: controllerCookie })).status === 200, "KPI-backed comparison API succeeds");
  check((await workflow(replanB, controllerCookie, "submit")).status === 200, "REPLAN uses existing submit workflow");
  check((await prisma.plan.findUnique({ where: { id: source.id } })).status === "LOCKED", "source remains operational through submission");
  check((await workflow(replanB, controllerCookie, "approve")).status === 200, "REPLAN uses existing approve workflow");
  check((await prisma.plan.findUnique({ where: { id: source.id } })).status === "LOCKED", "source remains operational through approval");
  check((await workflow(replanB, controllerCookie, "lock")).status === 200, "approved REPLAN locks atomically");
  const [planAAfter, planBAfter] = await Promise.all([
    prisma.plan.findUnique({ where: { id: source.id } }), prisma.plan.findUnique({ where: { planId: replanB } }),
  ]);
  check(planAAfter.status === "SUPERSEDED" && planAAfter.supersededAt, "PLAN_A becomes SUPERSEDED with timestamp");
  check(planBAfter.status === "LOCKED" && planBAfter.sourcePlanId === source.id, "PLAN_B is current LOCKED replacement with lineage");

  const stale = await request("/api/v1/replanning/runs", { method: "POST", cookie: adminCookie, body: triggerBody(replanB, "TRAIN_DELAY", {
    movementId: movement.movementId, delayedEntryTime: at(0).toISOString(), delayedExitTime: at(360).toISOString(),
  }) });
  if (stale.body.data?.replanId) createdReplanIds.push(stale.body.data.replanId);
  check(stale.status === 201, "TRAIN_DELAY replan uses delayed current traffic");
  const stalePlanId = stale.body.data.resultPlan.planId;
  const delayedPlan = await prisma.plan.findUnique({ where: { planId: stalePlanId }, include: { blocks: true } });
  check(delayedPlan.blocks.every((block) => block.sectionId !== section.id || block.endTime <= at(0) || block.startTime >= at(360)), "TRAIN_DELAY result never retains a block overlapping the delayed movement");
  await workflow(stalePlanId, adminCookie, "submit");
  await workflow(stalePlanId, adminCookie, "approve");

  const emergency = await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(replanB, "EMERGENCY_MAINTENANCE", { taskId: emergencyTask.taskId }) });
  if (emergency.body.data?.replanId) createdReplanIds.push(emergency.body.data.replanId);
  check(emergency.status === 201, "VALIDATED emergency task enters a replan");
  const replanC = emergency.body.data.resultPlan.planId;
  await workflow(replanC, controllerCookie, "submit");
  await workflow(replanC, controllerCookie, "approve");
  check((await workflow(replanC, controllerCookie, "lock")).status === 200, "emergency REPLAN becomes operational");
  check((await prisma.maintenanceTask.findUnique({ where: { id: emergencyTask.id } })).status === "PLANNED", "scheduled emergency task transitions VALIDATED to PLANNED");
  const staleLock = await workflow(stalePlanId, adminCookie, "lock");
  check(staleLock.status === 409 && staleLock.body.code === "REPLAN_SOURCE_SUPERSEDED", "stale approved replan cannot replace a superseded source");

  const planC = await prisma.plan.findUnique({ where: { planId: replanC }, include: { blocks: { include: { tasks: true } } } });
  const currentBlock = planC.blocks[0];
  const blockReplan = await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(replanC, "BLOCK_DISRUPTION", { blockId: currentBlock.blockId }) });
  if (blockReplan.body.data?.replanId) createdReplanIds.push(blockReplan.body.data.replanId);
  check(blockReplan.status === 201, "BLOCK_DISRUPTION trigger replans the identified block");
  const blockDisruptionPlan = await prisma.plan.findUnique({
    where: { planId: blockReplan.body.data.resultPlan.planId },
    include: { blocks: true },
  });
  check(blockDisruptionPlan.blocks.every((block) =>
    block.sectionId !== currentBlock.sectionId ||
    block.endTime <= currentBlock.startTime ||
    block.startTime >= currentBlock.endTime),
  "BLOCK_DISRUPTION result never reuses the unusable Section interval");
  const manual = await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(replanC, "MANUAL", { affectedBlockIds: [currentBlock.blockId] }, "FULL_REMAINING_HORIZON") });
  if (manual.body.data?.replanId) createdReplanIds.push(manual.body.data.replanId);
  check(manual.status === 201 && manual.body.data.mode === "FULL_REMAINING_HORIZON", "MANUAL full-horizon replan is supported");

  const mockInput = parseReplanningRunBody(triggerBody(replanC, "MANUAL", { affectedBlockIds: [currentBlock.blockId] }));
  const mockResult = (solverStatus) => ({
    solverStatus,
    solverTimeMs: 1,
    solverVersion: "cp-sat-v1",
    objectiveValue: null,
    bestBound: null,
    relativeGap: null,
    blocks: [],
    unscheduledTasks: [],
    warnings: [],
  });
  for (const solverStatus of ["INFEASIBLE", "UNKNOWN"]) {
    const run = await createReplanningRun(controller, mockInput, {
      optimizer: { optimize: async () => ({}) },
      validator: () => mockResult(solverStatus),
    });
    createdReplanIds.push(run.replanId);
    check(run.status === "PARTIAL" && run.resultPlan === null, `${solverStatus} creates no fake replacement Plan`);
    check((await prisma.plan.findUnique({ where: { id: planC.id } })).status === "LOCKED", `${solverStatus} leaves source operational`);
  }
  let invalidFailed = false;
  try {
    await createReplanningRun(controller, mockInput, {
      optimizer: { optimize: async () => ({}) },
      validator: () => mockResult("MODEL_INVALID"),
    });
  } catch (error) {
    invalidFailed = error.code === "OPTIMIZER_BAD_RESPONSE";
  }
  const failedRun = await prisma.replanningRun.findFirst({
    where: { sourcePlanId: planC.id, status: "FAILED" },
    orderBy: { id: "desc" },
  });
  if (failedRun) createdReplanIds.push(failedRun.replanId);
  check(invalidFailed && failedRun?.activeSourcePlanId === null, "MODEL_INVALID is controlled and releases retry guard");

  const holderPlanningRun = await prisma.planningRun.create({ data: {
    planningType: "WEEKLY", strategy: "BALANCED", horizonStart, horizonEnd,
    status: "RUNNING", createdByUserId: controller.id,
  } });
  const holder = await prisma.replanningRun.create({ data: {
    replanId: `${prefix}ACTIVE_REPLAN`, sourcePlanId: planC.id, activeSourcePlanId: planC.id,
    planningRunId: holderPlanningRun.id, triggerType: "MANUAL", mode: "IMPACTED_ONLY",
    effectiveAt: horizonStart, triggerSnapshot: { affectedBlockIds: [currentBlock.blockId] },
    status: "RUNNING", createdByUserId: controller.id, startedAt: new Date(),
  } });
  createdReplanIds.push(holder.replanId);
  const concurrent = await request("/api/v1/replanning/runs", { method: "POST", cookie: controllerCookie, body: triggerBody(replanC, "MANUAL", { affectedBlockIds: [currentBlock.blockId] }) });
  check(concurrent.status === 409 && concurrent.body.code === "REPLANNING_ALREADY_RUNNING", "database guard rejects concurrent active replanning");
  await prisma.replanningRun.update({ where: { id: holder.id }, data: { activeSourcePlanId: null, status: "FAILED", completedAt: new Date() } });

  const history = await request(`/api/v1/plans/${source.planId}/replan-history`, { cookie: controllerCookie });
  check(history.status === 200, "replan history API succeeds");
  check(history.body.data.lineage.some((item) => item.planId === source.planId && item.status === "SUPERSEDED"), "lineage retains PLAN_A");
  check(history.body.data.lineage.some((item) => item.planId === replanB && item.status === "SUPERSEDED"), "lineage retains PLAN_B");
  check(history.body.data.lineage.some((item) => item.planId === replanC && item.status === "LOCKED"), "lineage identifies PLAN_C as current");
  const current = await request("/api/v1/plans/current-operational", { cookie: controllerCookie });
  check(current.status === 200 && current.body.data.plans.some((plan) => plan.planId === replanC), "current-operational API returns PLAN_C");
  check((await prisma.plan.count({ where: { id: { in: [source.id, planBAfter.id, planC.id] } } })) === 3, "PLAN_A to PLAN_B to PLAN_C history is retained");
  const supersededAudit = await prisma.planAuditEvent.findFirst({ where: { planId: planBAfter.id, action: "SUPERSEDED" } });
  check(Boolean(supersededAudit?.metadata?.replacementPlanId), "supersession audit links replacement metadata");

  const displacementInput = parseReplanningRunBody(triggerBody(
    replanC,
    "MANUAL",
    { affectedBlockIds: [currentBlock.blockId] },
  ));
  const displacement = await createReplanningRun(controller, displacementInput, {
    optimizer: { optimize: async () => ({}) },
    validator: (_body, context) => ({
      solverStatus: "FEASIBLE",
      solverTimeMs: 1,
      solverVersion: "cp-sat-v1",
      objectiveValue: 0,
      bestBound: 0,
      relativeGap: 0,
      blocks: [],
      unscheduledTasks: [...context.tasks.keys()].map((taskId) => ({
        taskId,
        reason: "DISRUPTION_NO_FEASIBLE_WINDOW",
      })),
      warnings: [],
    }),
  });
  createdReplanIds.push(displacement.replanId);
  const displacementPlanId = displacement.resultPlan.planId;
  await workflow(displacementPlanId, controllerCookie, "submit");
  await workflow(displacementPlanId, controllerCookie, "approve");
  check((await workflow(displacementPlanId, controllerCookie, "lock")).status === 200, "replacement with displaced work locks atomically");
  const displacedIds = currentBlock.tasks.map((item) => item.maintenanceTaskId);
  const displacedStates = await prisma.maintenanceTask.findMany({
    where: { id: { in: displacedIds } },
    select: { status: true },
  });
  check(displacedStates.length > 0 && displacedStates.every((task) => task.status === "VALIDATED"), "displaced PLANNED tasks transition to VALIDATED");
  const unaffectedTaskId = planC.blocks
    .flatMap((block) => block.tasks.map((item) => item.maintenanceTaskId))
    .find((id) => !displacedIds.includes(id));
  const unaffectedState = unaffectedTaskId
    ? await prisma.maintenanceTask.findUnique({ where: { id: unaffectedTaskId } })
    : null;
  check(unaffectedState?.status === "PLANNED", "unaffected scheduled task remains PLANNED");
  check(displacedStates.every((task) => task.status !== "CANCELLED"), "displaced tasks are never cancelled");

  console.log(`Stage 20 verification complete: ${checks}/${checks} checks passed`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await cleanup();
  await prisma.$disconnect();
}
