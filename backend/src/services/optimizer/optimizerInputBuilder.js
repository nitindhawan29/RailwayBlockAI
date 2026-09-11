import prisma from "../../config/prisma.js";
import { getOptimizerConfig } from "../../config/optimizer.js";
import { getResourceAccessWhere, canAccessSection } from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { latestPredictionQuery } from "../ai/maintenancePredictionService.js";

const severityScore = Object.freeze({ LOW: 25, MEDIUM: 50, HIGH: 75, CRITICAL: 100 });
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const finite = (value, fallback) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const domainError = (code, message) => {
  const error = createHttpError(409, message);
  error.code = code;
  error.expose = true;
  return error;
};

export const taskUniverseIds = (baseline) => [
  ...baseline.blocks.flatMap((block) =>
    block.tasks.map((item) => item.maintenanceTask.taskId),
  ),
  ...baseline.unscheduled.map((item) => item.maintenanceTask.taskId),
];

const normalizeMachine = (value) => {
  if (value === null || value === undefined || !String(value).trim()) return null;
  const normalized = String(value).trim().toUpperCase();
  return normalized === "NONE" ? null : normalized;
};

const resourceCanServeTask = (resource, task) => {
  const requirements = [
    ...(Number.isSafeInteger(task.requestedCrewSize) && task.requestedCrewSize > 0
      ? [{ type: "MAINTENANCE_CREW", capacity: task.requestedCrewSize }]
      : []),
    ...(normalizeMachine(task.machineRequired)
      ? [{ type: normalizeMachine(task.machineRequired), capacity: 1 }]
      : []),
    ...(task.towerWagonRequired ? [{ type: "TOWER_WAGON", capacity: 1 }] : []),
  ];
  return requirements.some(
    (requirement) =>
      resource.resourceType === requirement.type &&
      resource.capacity >= requirement.capacity &&
      (resource.department === null || resource.department === task.department),
  );
};

const blockByTaskId = (baseline) => {
  const result = new Map();
  for (const block of baseline.blocks) {
    for (const item of block.tasks) result.set(item.maintenanceTask.taskId, block);
  }
  return result;
};

const latestAnalysisByTaskId = (analyses, universe) => {
  const result = new Map();
  for (const analysis of analyses) {
    if (!Number.isSafeInteger(analysis.predictedDurationMin) || analysis.predictedDurationMin <= 0) continue;
    const ids = Array.isArray(analysis.taskIdsSnapshot) ? analysis.taskIdsSnapshot : [];
    for (const taskId of ids) {
      if (universe.has(taskId) && !result.has(taskId)) result.set(taskId, analysis);
    }
  }
  return result;
};

export const buildOptimizerInput = async (
  {
    user,
    run,
    baseline,
    taskIds: explicitTaskIds,
    allowedTaskStatuses = ["VALIDATED"],
    fixedBlocks = [],
    optimizerMode = "NORMAL",
    effectiveAt = null,
    disruptions = null,
    delayedTrain = null,
  },
  { client = prisma, config = getOptimizerConfig() } = {},
) => {
  const ids = explicitTaskIds ?? taskUniverseIds(baseline);
  if (ids.length !== new Set(ids).size) {
    throw domainError("BASELINE_TASK_UNIVERSE_INVALID", "Baseline task universe contains duplicates");
  }
  const universe = new Set(ids);
  const planningFloor = optimizerMode === "REPLAN" && effectiveAt
    ? effectiveAt
    : run.horizonStart;
  const [tasks, analyses] = await Promise.all([
    client.maintenanceTask.findMany({
      where: { taskId: { in: ids } },
      include: {
        section: { include: { fromStation: true, toStation: true } },
        predictions: latestPredictionQuery,
      },
      orderBy: [{ taskId: "asc" }, { id: "asc" }],
    }),
    client.candidateBlockAnalysis.findMany({
      where: { status: { in: ["SUCCEEDED", "PARTIAL"] } },
      orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
    }),
  ]);
  if (tasks.length !== ids.length) {
    throw domainError("BASELINE_TASK_UNIVERSE_INVALID", "A baseline MaintenanceTask no longer exists");
  }
  for (const task of tasks) {
    if (!allowedTaskStatuses.includes(task.status)) {
      throw domainError(
        "BASELINE_TASK_CHANGED",
        `MaintenanceTask ${task.taskId} is not eligible for this planning context`,
      );
    }
    if (!canAccessSection(user, task.section)) {
      throw createHttpError(403, "Planning run is outside your access scope");
    }
  }

  const sectionIds = [...new Set(tasks.map((task) => task.sectionId))];
  const [candidateWindows, resources, passenger, freight, matchCandidates] =
    await Promise.all([
      client.corridorCandidateWindow.findMany({
        where: {
          startTime: { lt: run.horizonEnd },
          endTime: { gt: run.horizonStart },
          corridorAnalysis: {
            is: { sectionId: { in: sectionIds }, status: "SUCCEEDED" },
          },
        },
        include: { corridorAnalysis: { include: { section: true } } },
        orderBy: [{ startTime: "asc" }, { id: "asc" }],
      }),
      client.resource.findMany({
        where: { AND: [getResourceAccessWhere(user), { isActive: true }, { status: "AVAILABLE" }] },
        include: {
          availability: {
            where: { availableFrom: { lt: run.horizonEnd }, availableTo: { gt: run.horizonStart } },
            orderBy: [{ availableFrom: "asc" }, { id: "asc" }],
          },
        },
        orderBy: [{ resourceId: "asc" }, { id: "asc" }],
      }),
      client.trainMovement.findMany({
        where: { sectionId: { in: sectionIds }, entryTime: { lt: run.horizonEnd }, exitTime: { gt: run.horizonStart } },
        orderBy: [{ entryTime: "asc" }, { id: "asc" }],
      }),
      client.freightForecast.findMany({
        where: { sectionId: { in: sectionIds }, entryTime: { lt: run.horizonEnd }, exitTime: { gt: run.horizonStart } },
        orderBy: [{ entryTime: "asc" }, { id: "asc" }],
      }),
      client.resourceMatchCandidate.findMany({
        where: { eligibleByRules: true },
        include: { resource: true, analysis: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
    ]);

  const byTaskBlock = blockByTaskId(baseline);
  const byTaskAnalysis = latestAnalysisByTaskId(analyses, universe);
  const taskContext = new Map();
  const optimizerTasks = tasks.map((task) => {
    const block = byTaskBlock.get(task.taskId);
    const analysis = byTaskAnalysis.get(task.taskId);
    const predictedDurationMin =
      block?.predictedDurationMin ?? analysis?.predictedDurationMin ?? task.requestedDurationMin;
    const overrunProbability = clamp(
      finite(block?.overrunProbability ?? analysis?.overrunProbability, 0),
      0,
      1,
    );
    const prediction = task.predictions[0];
    const effectiveStart = new Date(Math.max(task.earliestStart, planningFloor));
    const effectiveEnd = new Date(Math.min(task.latestFinish, run.horizonEnd));
    const context = {
      ...task,
      sectionCode: task.section.externalId,
      predictedDurationMin,
      overrunProbability,
    };
    taskContext.set(task.taskId, context);
    return {
      taskId: task.taskId,
      sectionId: task.section.externalId,
      department: task.department,
      workType: task.workType,
      priorityScore: clamp(finite(prediction?.priorityScore, severityScore[task.defectSeverity]), 0, 100),
      failureRisk: clamp(finite(prediction?.failureProbability30d, 0), 0, 1),
      requestedDurationMin: task.requestedDurationMin,
      predictedDurationMin,
      overrunProbability,
      earliestStart: effectiveStart.toISOString(),
      latestFinish: effectiveEnd.toISOString(),
      requestedCrewSize: task.requestedCrewSize,
      machineRequired: normalizeMachine(task.machineRequired),
      trafficBlockRequired: task.trafficBlockRequired,
      powerBlockRequired: task.powerBlockRequired,
      towerWagonRequired: task.towerWagonRequired,
      disconnectionRequired: task.disconnectionRequired,
    };
  });

  const resourceProbability = new Map();
  for (const candidate of matchCandidates) {
    const snapshot = Array.isArray(candidate.analysis.taskIdsSnapshot)
      ? candidate.analysis.taskIdsSnapshot
      : [];
    if (!snapshot.some((taskId) => universe.has(taskId))) continue;
    if (typeof candidate.availabilityProbability === "number") {
      resourceProbability.set(
        candidate.resource.resourceId,
        Math.max(resourceProbability.get(candidate.resource.resourceId) ?? 0, candidate.availabilityProbability),
      );
    }
  }
  const optimizerResources = resources
    .filter((resource) => resource.availability.length)
    .map((resource) => ({
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      availabilityProbability: clamp(resourceProbability.get(resource.resourceId) ?? 1, 0, 1),
      department: resource.department,
      capacity: resource.capacity,
      eligibleTaskIds: tasks
        .filter((task) => resourceCanServeTask(resource, task))
        .map((task) => task.taskId),
      availabilityWindows: resource.availability.map((interval) => ({
        start: new Date(Math.max(interval.availableFrom, run.horizonStart)).toISOString(),
        end: new Date(Math.min(interval.availableTo, run.horizonEnd)).toISOString(),
      })),
    }))
    .filter((resource) => resource.eligibleTaskIds.length);
  const databaseResourceById = new Map(
    resources.map((resource) => [resource.resourceId, resource]),
  );
  const resourceContext = new Map(
    optimizerResources.map((resource) => [
      resource.resourceId,
      { ...resource, databaseId: databaseResourceById.get(resource.resourceId).id },
    ]),
  );
  const sectionCode = new Map([
    ...baseline.blocks.map((block) => [block.sectionId, block.section.externalId]),
    ...baseline.unscheduled.map((item) => [
      item.maintenanceTask.sectionId,
      item.maintenanceTask.section.externalId,
    ]),
    ...tasks.map((task) => [task.sectionId, task.section.externalId]),
  ]);
  const seenWindows = new Set();
  const optimizerWindows = candidateWindows
    .map((window) => ({
      sectionId: sectionCode.get(window.corridorAnalysis.sectionId),
      startTime: new Date(Math.max(window.startTime, planningFloor)).toISOString(),
      endTime: new Date(Math.min(window.endTime, run.horizonEnd)).toISOString(),
      estimatedTrainsAffected: window.totalTrainsAffected,
      trafficLoadScore: finite(window.trafficLoadScore, window.totalTrainsAffected),
    }))
    .filter((window) => {
      const key = `${window.sectionId}|${window.startTime}|${window.endTime}`;
      if (!window.sectionId || window.startTime >= window.endTime || seenWindows.has(key)) return false;
      seenWindows.add(key);
      return true;
    });
  const maxSolverTimeSeconds = run.maxSolverTimeSeconds ?? config.defaultMaxSolverTimeSeconds;
  const effectivePassenger = (delayedTrain
    ? [
        ...passenger.filter((movement) => movement.movementId !== delayedTrain.movementId),
        delayedTrain,
      ]
    : passenger).filter((movement) => movement.exitTime > planningFloor);
  const effectiveFreight = freight.filter((movement) => movement.exitTime > planningFloor);
  const payload = {
    runId: run.runId,
    planningHorizon: { start: run.horizonStart.toISOString(), end: run.horizonEnd.toISOString() },
    strategy: run.strategy,
    maxSolverTimeSeconds,
    mode: optimizerMode,
    ...(optimizerMode === "REPLAN" && effectiveAt
      ? { effectiveAt: effectiveAt.toISOString() }
      : {}),
    disruptions: disruptions ?? { unavailableResources: [] },
    tasks: optimizerTasks,
    candidateWindows: optimizerWindows,
    useCandidateWindows: optimizerWindows.length > 0,
    availableResources: optimizerResources,
    trainMovements: effectivePassenger.map((movement) => ({
      trainId: movement.trainId,
      sectionId: sectionCode.get(movement.sectionId),
      entryTime: new Date(Math.max(movement.entryTime, planningFloor)).toISOString(),
      exitTime: movement.exitTime.toISOString(),
    })),
    freightForecasts: effectiveFreight.map((movement) => ({
      trainId: movement.trainId,
      sectionId: sectionCode.get(movement.sectionId),
      entryTime: new Date(Math.max(movement.entryTime, planningFloor)).toISOString(),
      exitTime: movement.exitTime.toISOString(),
    })),
    fixedBlocks,
  };
  return {
    payload,
    context: {
      horizonStart: run.horizonStart,
      horizonEnd: run.horizonEnd,
      tasks: taskContext,
      resources: resourceContext,
      sections: new Map([...sectionCode].map(([id, code]) => [code, id])),
    },
    snapshot: {
      planningRunId: run.runId,
      baselinePlanId: baseline.planId,
      taskIds: ids,
      taskCount: ids.length,
      candidateCount: optimizerWindows.length,
      resourceCount: optimizerResources.length,
      trafficIntervalCount: effectivePassenger.length + effectiveFreight.length,
      horizon: payload.planningHorizon,
      strategy: run.strategy,
      maxSolverTimeSeconds,
      solverContractVersion: "cp-sat-v1",
      optimizerMode,
      fixedBlockCount: fixedBlocks.length,
      disruptions: disruptions ?? { unavailableResources: [] },
    },
  };
};
