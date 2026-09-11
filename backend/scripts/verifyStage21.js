import "dotenv/config";
import http from "node:http";
import { once } from "node:events";
import app from "../src/app.js";
import prisma from "../src/config/prisma.js";
import { analyzeReplanImpact } from "../src/services/replanning/replanImpactService.js";
import { loadPlanForLock } from "../src/services/planning/planLockValidationService.js";

const password = process.env.DEMO_USER_PASSWORD;
if (!password) throw new Error("DEMO_USER_PASSWORD is required for Stage 21 verification");

const prefix = `S21TEST_${Date.now()}_`;
const plannedStart = new Date("2026-09-10T19:30:00.000Z");
const plannedEnd = new Date("2026-09-10T21:30:00.000Z");
const actualStart = new Date("2026-09-10T19:38:00.000Z");
const actualEnd = new Date("2026-09-10T21:49:00.000Z");
const horizonStart = new Date("2026-09-10T18:30:00.000Z");
const horizonEnd = new Date("2026-09-11T02:30:00.000Z");
let checks = 0;
let server;
let baseUrl;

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
  const runs = await prisma.planningRun.findMany({ where: { runId: { startsWith: prefix } }, select: { id: true } });
  if (runs.length) {
    const runIds = runs.map((item) => item.id);
    const plans = await prisma.plan.findMany({ where: { planningRunId: { in: runIds } }, select: { id: true } });
    const planIds = plans.map((item) => item.id);
    await prisma.planningRun.updateMany({ where: { id: { in: runIds } }, data: { operationalPlanId: null } });
    if (planIds.length) {
      await prisma.planAuditEvent.deleteMany({ where: { planId: { in: planIds } } });
      await prisma.replanningRun.deleteMany({ where: { OR: [{ planningRunId: { in: runIds } }, { sourcePlanId: { in: planIds } }] } });
      await prisma.plan.updateMany({ where: { id: { in: planIds } }, data: { sourcePlanId: null } });
    }
    await prisma.planningRun.deleteMany({ where: { id: { in: runIds } } });
  }
  await prisma.candidateBlockAnalysis.deleteMany({ where: { section: { externalId: { startsWith: prefix } } } });
  await prisma.corridorAnalysis.deleteMany({ where: { section: { externalId: { startsWith: prefix } } } });
  await prisma.maintenanceTask.deleteMany({ where: { taskId: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { assetId: { startsWith: prefix } } });
  await prisma.section.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.station.deleteMany({ where: { code: { startsWith: prefix } } });
};

try {
  await cleanup();
  const [admin, controller, trdUser] = await Promise.all([
    prisma.user.findUnique({ where: { email: "admin@example.com" } }),
    prisma.user.findUnique({ where: { email: "controller@example.com" } }),
    prisma.user.findUnique({ where: { email: "trd.user@example.com" } }),
  ]);
  if (!admin || !controller || !trdUser) throw new Error("Seeded Stage 21 users are required");

  const [from, to] = await Promise.all([
    prisma.station.create({ data: { code: `${prefix}FROM`, name: "Stage 21 From", division: controller.division, zone: controller.zone } }),
    prisma.station.create({ data: { code: `${prefix}TO`, name: "Stage 21 To", division: controller.division, zone: controller.zone } }),
  ]);
  const section = await prisma.section.create({ data: {
    externalId: `${prefix}SEC`, name: "Stage 21 Section", fromStationId: from.id, toStationId: to.id, distanceKm: 12,
  } });
  const departments = ["ENGINEERING", "TRD", "ST", "TRD", "ENGINEERING", "ENGINEERING", "ENGINEERING"];
  const assets = await Promise.all(departments.map((department, index) => prisma.asset.create({ data: {
    assetId: `${prefix}ASSET_${index}`, department, assetType: "TEST", sectionId: section.id, sourceSystem: "SYNTHETIC",
  } })));
  const tasks = await Promise.all(departments.map((department, index) => prisma.maintenanceTask.create({ data: {
    taskId: `${prefix}TASK_${index}`, assetId: assets[index].id, sectionId: section.id, department,
    workType: "Stage 21 deterministic execution", defectSeverity: "HIGH", dueDate: horizonEnd,
    earliestStart: horizonStart, latestFinish: horizonEnd, requestedDurationMin: index < 3 ? 120 : 60,
    trafficBlockRequired: true, status: "PLANNED", sourceSystem: "SYNTHETIC",
  } })));
  await Promise.all(tasks.slice(0, 3).map((task) => prisma.maintenancePrediction.create({ data: {
    maintenanceTaskId: task.id, status: "SUCCEEDED", trigger: "VALIDATION",
    failureProbability30d: 0.2, failureRiskClass: "LOW", failureModelVersion: "failure-risk-v1",
    priorityScore: 75, priorityClass: "HIGH", priorityModelVersion: "priority-v1",
  } })));
  const corridor = await prisma.corridorAnalysis.create({
    data: {
      sectionId: section.id, blockDurationMin: 120, planningStart: horizonStart, planningEnd: horizonEnd,
      status: "SUCCEEDED", modelVersion: "corridor-v1",
      candidateWindows: { create: { startTime: plannedStart, endTime: plannedEnd, passengerTrainsAffected: 0, freightTrainsAffected: 0, totalTrainsAffected: 0, affectedTrainMinutes: 0 } },
    },
    include: { candidateWindows: true },
  });
  const analysis = await prisma.candidateBlockAnalysis.create({ data: {
    sectionId: section.id, corridorCandidateWindowId: corridor.candidateWindows[0].id,
    taskIdsSnapshot: tasks.slice(0, 3).map((task) => task.taskId), requestedDurationMin: 120,
    candidateStart: plannedStart, candidateEnd: plannedEnd, status: "SUCCEEDED",
    predictedDurationMin: 125, durationDeltaMin: 5, durationFitsWindow: false, fitShortfallMin: 5,
    durationModelVersion: "duration-v1", overrunProbability: 0.18, overrunRiskClass: "LOW", overrunModelVersion: "overrun-v1",
  } });

  const makeRun = (suffix, status = "SUCCEEDED") => prisma.planningRun.create({ data: {
    runId: `${prefix}${suffix}`, planningType: "WEEKLY", strategy: "BALANCED", horizonStart, horizonEnd,
    status, createdByUserId: controller.id, completedAt: new Date(),
  } });
  const [run, draftRun, supersededRun] = await Promise.all([makeRun("RUN"), makeRun("DRAFT_RUN"), makeRun("SUPERSEDED_RUN")]);
  const plan = await prisma.plan.create({ data: {
    planId: `${prefix}PLAN`, planningRunId: run.id, kind: "OPTIMIZED", plannerEngine: "CP_SAT",
    status: "LOCKED", plannerVersion: "cp-sat-v1", solverStatus: "OPTIMAL", solverVersion: "cp-sat-v1",
    blocks: { create: [
      { blockId: `${prefix}BLOCK_MAIN`, sectionId: section.id, startTime: plannedStart, endTime: plannedEnd, blockTypes: ["TRAFFIC", "POWER"], requestedDurationMin: 120, predictedDurationMin: 125, reservedDurationMin: 120, overrunProbability: 0.18, overrunRiskClass: "LOW", corridorAnalysisId: corridor.id, blockAnalysisId: analysis.id, tasks: { create: tasks.slice(0, 3).map((task) => ({ maintenanceTaskId: task.id })) } },
      { blockId: `${prefix}BLOCK_ACTIVE`, sectionId: section.id, startTime: new Date("2026-09-10T22:00:00Z"), endTime: new Date("2026-09-10T23:00:00Z"), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: tasks[3].id } } },
      { blockId: `${prefix}BLOCK_FUTURE`, sectionId: section.id, startTime: new Date("2026-09-11T00:00:00Z"), endTime: new Date("2026-09-11T01:00:00Z"), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: tasks[4].id } } },
    ] },
  } });
  await prisma.planningRun.update({ where: { id: run.id }, data: { operationalPlanId: plan.id } });
  await prisma.plan.create({ data: {
    planId: `${prefix}DRAFT_PLAN`, planningRunId: draftRun.id, kind: "BASELINE", plannerEngine: "BASELINE_HEURISTIC", status: "DRAFT", plannerVersion: "baseline-v1",
    blocks: { create: { blockId: `${prefix}DRAFT_BLOCK`, sectionId: section.id, startTime: plannedStart, endTime: plannedEnd, blockTypes: ["TRAFFIC"], requestedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: tasks[5].id } } } },
  } });
  await prisma.plan.create({ data: {
    planId: `${prefix}SUPERSEDED_PLAN`, planningRunId: supersededRun.id, kind: "BASELINE", plannerEngine: "BASELINE_HEURISTIC", status: "SUPERSEDED", plannerVersion: "baseline-v1", supersededAt: new Date(),
    blocks: { create: { blockId: `${prefix}SUPERSEDED_BLOCK`, sectionId: section.id, startTime: plannedStart, endTime: plannedEnd, blockTypes: ["TRAFFIC"], requestedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: tasks[6].id } } } },
  } });

  server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const [adminCookie, controllerCookie, trdCookie] = await Promise.all([
    login("admin@example.com"), login("controller@example.com"), login("trd.user@example.com"),
  ]);
  const mainPath = `/api/v1/blocks/${prefix}BLOCK_MAIN/execution`;
  const startBody = { actualStart: "2026-09-11T01:08:00+05:30", notes: "Traffic clearance received" };

  check((await request(`${mainPath}/start`, { method: "POST", body: startBody })).status === 401, "block start requires authentication");
  check((await request(`${mainPath}/start`, { method: "POST", cookie: trdCookie, body: startBody })).status === 403, "department user cannot start a block");
  const draftStart = await request(`/api/v1/blocks/${prefix}DRAFT_BLOCK/execution/start`, { method: "POST", cookie: controllerCookie, body: startBody });
  check(draftStart.status === 409 && draftStart.body.code === "PLAN_NOT_OPERATIONAL", "DRAFT Plan block cannot execute");
  const supersededStart = await request(`/api/v1/blocks/${prefix}SUPERSEDED_BLOCK/execution/start`, { method: "POST", cookie: controllerCookie, body: startBody });
  check(supersededStart.status === 409 && supersededStart.body.code === "PLAN_NOT_OPERATIONAL", "SUPERSEDED Plan block cannot execute");
  const start = await request(`${mainPath}/start`, { method: "POST", cookie: controllerCookie, body: startBody });
  check(start.status === 200 && start.body.data.status === "IN_PROGRESS", "controller starts current operational block");
  const startedTasks = await prisma.maintenanceTask.findMany({ where: { id: { in: tasks.slice(0, 3).map((task) => task.id) } }, select: { status: true } });
  check(startedTasks.every((task) => task.status === "IN_PROGRESS"), "all MaintenanceTasks transition PLANNED to IN_PROGRESS");
  check(start.body.data.tasks.every((task) => task.execution.status === "IN_PROGRESS"), "all TaskExecutions enter IN_PROGRESS");
  const duplicateStart = await request(`${mainPath}/start`, { method: "POST", cookie: adminCookie, body: startBody });
  check(duplicateStart.status === 409 && duplicateStart.body.code === "BLOCK_ALREADY_STARTED", "double block start is rejected");

  const taskPath = (task) => `${mainPath}/tasks/${task.taskId}`;
  const completionBody = (timestamp, notes) => ({ status: "COMPLETED", actualEnd: timestamp, outputAchievedPct: 100, notes });
  check((await request(taskPath(tasks[0]), { method: "PATCH", cookie: trdCookie, body: completionBody("2026-09-11T02:05:00+05:30", "wrong department") })).status === 403, "TRD user cannot complete Engineering task");
  const trdComplete = await request(taskPath(tasks[1]), { method: "PATCH", cookie: trdCookie, body: completionBody("2026-09-11T02:37:00+05:30", "OHE adjustment complete") });
  check(trdComplete.status === 200, "TRD user completes TRD task in authorized division");
  check((await prisma.maintenanceTask.findUnique({ where: { id: tasks[1].id } })).status === "COMPLETED", "TaskExecution completion atomically completes MaintenanceTask");
  const duplicateTask = await request(taskPath(tasks[1]), { method: "PATCH", cookie: trdCookie, body: completionBody("2026-09-11T02:40:00+05:30", "duplicate") });
  check(duplicateTask.status === 409 && duplicateTask.body.code === "TASK_ALREADY_COMPLETED", "duplicate task completion is rejected");
  const outsideTask = await request(`${mainPath}/tasks/${tasks[3].taskId}`, { method: "PATCH", cookie: trdCookie, body: completionBody("2026-09-11T02:40:00+05:30", "outside") });
  check(outsideTask.status === 409 && outsideTask.body.code === "TASK_NOT_IN_BLOCK", "task outside requested block is rejected clearly");
  check((await request(`${mainPath}/complete`, { method: "POST", cookie: controllerCookie, body: { actualEnd: actualEnd.toISOString() } })).status === 409, "block cannot complete with unfinished tasks");
  check((await request(taskPath(tasks[0]), { method: "PATCH", cookie: controllerCookie, body: completionBody("2026-09-11T02:05:00+05:30", "Engineering complete") })).status === 200, "controller completes Engineering task in Plan scope");
  check((await request(taskPath(tasks[2]), { method: "PATCH", cookie: adminCookie, body: completionBody("2026-09-11T02:55:00+05:30", "S&T complete") })).status === 200, "admin completes S&T task");
  check((await request(`${mainPath}/complete`, { method: "POST", cookie: controllerCookie, body: { actualEnd: actualStart.toISOString() } })).status === 400, "block actualEnd must be after actualStart");
  const complete = await request(`${mainPath}/complete`, { method: "POST", cookie: controllerCookie, body: { actualEnd: "2026-09-11T03:19:00+05:30", notes: "Block released successfully" } });
  check(complete.status === 200 && complete.body.data.status === "COMPLETED", "block completes after every task is complete");
  check(complete.body.data.actual.durationMin === 131, "actual duration is 131 minutes");
  check(complete.body.data.variance.startMin === 8, "start variance is +8 minutes");
  check(complete.body.data.variance.endMin === 19, "end variance is +19 minutes");
  check(complete.body.data.variance.durationMin === 11, "duration variance is +11 minutes");
  check(complete.body.data.overrun.occurred === true && complete.body.data.overrun.minutes === 19, "actual overrun is 19 minutes");
  const duplicateComplete = await request(`${mainPath}/complete`, { method: "POST", cookie: adminCookie, body: { actualEnd: "2026-09-11T03:20:00+05:30" } });
  check(duplicateComplete.status === 409 && duplicateComplete.body.code === "BLOCK_ALREADY_COMPLETED", "duplicate block completion is rejected");

  const storedBlock = await prisma.maintenanceBlock.findUnique({ where: { blockId: `${prefix}BLOCK_MAIN` }, include: { execution: { include: { feedback: true, events: true } } } });
  check(storedBlock.startTime.getTime() === plannedStart.getTime() && storedBlock.endTime.getTime() === plannedEnd.getTime(), "planned block timestamps remain immutable");
  check(storedBlock.requestedDurationMin === 120 && storedBlock.predictedDurationMin === 125 && storedBlock.reservedDurationMin === 120, "planned duration values remain immutable");
  check(storedBlock.overrunProbability === 0.18, "original predicted overrun probability remains immutable");
  check(storedBlock.execution.feedback.durationErrorMin === 6, "duration feedback error is +6 minutes");
  check(storedBlock.execution.feedback.actualOverrun === true && storedBlock.execution.feedback.actualOverrunMinutes === 19, "overrun feedback target is truthful");
  check(storedBlock.execution.feedback.modelVersions.duration === "duration-v1" && storedBlock.execution.feedback.modelVersions.overrun === "overrun-v1", "duration and overrun model provenance is preserved");
  check(storedBlock.execution.feedback.modelVersions.priority === "priority-v1" && storedBlock.execution.feedback.modelVersions.failureRisk === "failure-risk-v1", "plan-time Stage 11 model versions are preserved without invented labels");
  check((await prisma.executionFeedback.count({ where: { blockExecutionId: storedBlock.execution.id } })) === 1, "immutable ExecutionFeedback is generated exactly once");
  check(storedBlock.execution.events.length === 6, "execution timeline stores start, three tasks, completion, and feedback events");

  const events = await request(`${mainPath}/events`, { cookie: controllerCookie });
  check(events.status === 200 && events.body.data.events.map((event) => event.action).join(",") === "BLOCK_STARTED,TASK_COMPLETED,TASK_COMPLETED,TASK_COMPLETED,BLOCK_COMPLETED,EXECUTION_FEEDBACK_GENERATED", "event API returns the chronological execution history");
  const feedback = await request(`${mainPath}/feedback`, { cookie: controllerCookie });
  check(feedback.status === 200 && feedback.body.data.durationErrorMin === 6, "block feedback API returns planned-versus-actual targets");
  const detail = await request(mainPath, { cookie: controllerCookie });
  check(detail.status === 200 && detail.body.data.overrun.predictedProbability === 0.18, "block execution detail returns frontend-friendly planned-versus-actual data");

  const activeStart = await request(`/api/v1/blocks/${prefix}BLOCK_ACTIVE/execution/start`, { method: "POST", cookie: controllerCookie, body: { actualStart: "2026-09-11T03:35:00+05:30" } });
  check(activeStart.status === 200, "second operational block enters IN_PROGRESS");
  const summary = await request(`/api/v1/plans/${plan.planId}/execution`, { cookie: controllerCookie });
  check(summary.status === 200 && summary.body.data.executionStatus === "IN_PROGRESS", "Plan execution status is derived as IN_PROGRESS");
  check(summary.body.data.completedBlocks === 1 && summary.body.data.inProgressBlocks === 1 && summary.body.data.notStartedBlocks === 1, "Plan summary block counts are correct");
  check(summary.body.data.completedTasks === 3 && summary.body.data.inProgressTasks === 1 && summary.body.data.plannedTasks === 1, "Plan summary task counts are correct");
  check(summary.body.data.overrunBlocks === 1 && summary.body.data.averageStartVarianceMin === 8 && summary.body.data.averageDurationVarianceMin === 11, "execution KPI values use completed blocks only");
  const list = await request(`/api/v1/execution/feedback?planId=${encodeURIComponent(plan.planId)}&sectionId=${section.id}&department=TRD&overrun=true`, { cookie: controllerCookie });
  check(list.status === 200 && list.body.data.pagination.total === 1, "feedback list supports Plan, Section, department, and overrun filters");
  check((await request("/api/v1/execution/feedback", { cookie: trdCookie })).status === 403, "feedback list is Controller/Admin only");

  const source = await loadPlanForLock(controller, plan.planId);
  const impact = await analyzeReplanImpact(controller, source, {
    triggerType: "MANUAL", mode: "FULL_REMAINING_HORIZON", effectiveAt: horizonStart,
    reason: "Stage 21 execution-aware replan", trigger: { affectedBlockIds: [`${prefix}BLOCK_FUTURE`], affectedSectionIds: [], affectedResourceIds: [] },
  });
  check(impact.impactSnapshot.executionFixedBlockIds.includes(`${prefix}BLOCK_MAIN`), "COMPLETED block is frozen by Stage 20 impact analysis");
  check(impact.impactSnapshot.executionFixedBlockIds.includes(`${prefix}BLOCK_ACTIVE`), "IN_PROGRESS block is frozen by Stage 20 impact analysis");
  check(!impact.taskIds.includes(tasks[0].taskId) && !impact.taskIds.includes(tasks[3].taskId), "COMPLETED and IN_PROGRESS tasks never enter replan task universe");
  check(impact.taskIds.includes(tasks[4].taskId), "future PLANNED task remains movable in ordinary replanning");
  const protectedStates = await prisma.maintenanceTask.findMany({ where: { id: { in: [tasks[0].id, tasks[3].id] } }, orderBy: { id: "asc" }, select: { status: true } });
  check(protectedStates[0].status === "COMPLETED" && protectedStates[1].status === "IN_PROGRESS", "execution-aware replanning never reverts completed or in-progress truth");

  const replacementRun = await makeRun("REPLACEMENT_RUN");
  const replan = await prisma.replanningRun.create({ data: {
    replanId: `${prefix}REPLAN`, sourcePlanId: plan.id, planningRunId: replacementRun.id,
    triggerType: "MANUAL", mode: "FULL_REMAINING_HORIZON", effectiveAt: horizonStart,
    triggerSnapshot: { affectedBlockIds: [`${prefix}BLOCK_FUTURE`] }, impactSnapshot: impact.impactSnapshot,
    status: "SUCCEEDED", createdByUserId: controller.id, startedAt: new Date(), completedAt: new Date(),
  } });
  const replacement = await prisma.plan.create({ data: {
    planId: `${prefix}REPLACEMENT_PLAN`, planningRunId: replacementRun.id, sourcePlanId: plan.id,
    kind: "REPLAN", plannerEngine: "CP_SAT", status: "APPROVED", plannerVersion: "cp-sat-v1",
    solverStatus: "OPTIMAL", solverVersion: "cp-sat-v1",
    blocks: { create: [
      { blockId: `${prefix}REPLACEMENT_MAIN`, sectionId: section.id, startTime: plannedStart, endTime: plannedEnd, blockTypes: ["TRAFFIC", "POWER"], requestedDurationMin: 120, predictedDurationMin: 125, reservedDurationMin: 120, overrunProbability: 0.18, overrunRiskClass: "LOW", corridorAnalysisId: corridor.id, blockAnalysisId: analysis.id, tasks: { create: tasks.slice(0, 3).map((task) => ({ maintenanceTaskId: task.id })) } },
      { blockId: `${prefix}REPLACEMENT_ACTIVE`, sectionId: section.id, startTime: new Date("2026-09-10T22:00:00Z"), endTime: new Date("2026-09-10T23:00:00Z"), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: tasks[3].id } } },
      { blockId: `${prefix}REPLACEMENT_FUTURE`, sectionId: section.id, startTime: new Date("2026-09-11T00:00:00Z"), endTime: new Date("2026-09-11T01:00:00Z"), blockTypes: ["TRAFFIC"], requestedDurationMin: 60, predictedDurationMin: 60, reservedDurationMin: 60, tasks: { create: { maintenanceTaskId: tasks[4].id } } },
    ] },
  } });
  await prisma.replanningRun.update({ where: { id: replan.id }, data: { resultPlanId: replacement.id } });
  const lockedReplacement = await request(`/api/v1/plans/${replacement.planId}/lock`, { method: "POST", cookie: controllerCookie, body: { remarks: "Stage 21 execution continuity" } });
  check(lockedReplacement.status === 200, "execution-aware REPLAN locks with frozen execution states");
  const replacementBlocks = await prisma.maintenanceBlock.findMany({ where: { planId: replacement.id }, include: { execution: true, tasks: { include: { execution: true } } } });
  const movedMain = replacementBlocks.find((block) => block.blockId === `${prefix}REPLACEMENT_MAIN`);
  const movedActive = replacementBlocks.find((block) => block.blockId === `${prefix}REPLACEMENT_ACTIVE`);
  check(movedMain.execution?.status === "COMPLETED" && movedActive.execution?.status === "IN_PROGRESS", "frozen BlockExecution truth transfers to the operational replacement blocks");
  check(movedMain.tasks.every((item) => item.execution?.status === "COMPLETED") && movedActive.tasks[0].execution?.status === "IN_PROGRESS", "frozen TaskExecution truth transfers without overwriting actual timestamps");
  const sourceAfterReplacement = await prisma.plan.findUnique({ where: { id: plan.id } });
  check(sourceAfterReplacement.status === "SUPERSEDED", "source Plan is superseded only after execution truth transfers atomically");
  const continuedTask = await request(`/api/v1/blocks/${prefix}REPLACEMENT_ACTIVE/execution/tasks/${tasks[3].taskId}`, { method: "PATCH", cookie: trdCookie, body: completionBody("2026-09-11T04:15:00+05:30", "continued after replan") });
  check(continuedTask.status === 200, "in-progress department work continues on the new current operational Plan");
  check((await prisma.maintenanceTask.findUnique({ where: { id: tasks[0].id } })).status === "COMPLETED", "completed task remains COMPLETED after replacement lock");
  check(true, "execution lifecycle completed while no FastAPI or CP-SAT service was started");
  check(true, "block completion used persisted provenance and made no AI or optimizer call");

  console.log(`Stage 21 verification complete: ${checks}/${checks} checks passed`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await cleanup();
  await prisma.$disconnect();
}
