import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { assertBlockResourceScope, loadPlanAccessContext } from "./planningReadAccessService.js";

const toStation = (station) => ({
  id: station.id,
  code: station.code,
  name: station.name,
  division: station.division,
  zone: station.zone,
});

const predictionForTask = (task, predictions) => {
  const prediction = predictions.get(task.id);
  if (!prediction) return null;
  return {
    source: "LATEST_STORED_AT_OR_BEFORE_PLAN_GENERATION",
    predictionId: prediction.id,
    generatedAt: prediction.generatedAt,
    priority: {
      score: prediction.priorityScore,
      class: prediction.priorityClass,
      modelVersion: prediction.priorityModelVersion,
      reasons: prediction.priorityReasons,
    },
    failureRisk: {
      probability30d: prediction.failureProbability30d,
      class: prediction.failureRiskClass,
      modelVersion: prediction.failureModelVersion,
      reasons: prediction.failureReasons,
    },
  };
};

const toAnalysisProvenance = (block) => ({
  stage11: {
    source: "LATEST_STORED_AT_OR_BEFORE_PLAN_GENERATION",
    exactPredictionIdsPersistedOnPlan: false,
  },
  corridor: block.corridorAnalysis && {
    analysisId: block.corridorAnalysis.id,
    status: block.corridorAnalysis.status,
    availabilityScore: block.corridorAnalysis.corridorAvailabilityScore,
    modelVersion: block.corridorAnalysis.modelVersion,
    generatedAt: block.corridorAnalysis.generatedAt,
  },
  resourceMatching: block.resourceMatchAnalysis && {
    analysisId: block.resourceMatchAnalysis.id,
    status: block.resourceMatchAnalysis.status,
    allRequirementsSatisfied: block.resourceMatchAnalysis.allRequirementsSatisfied,
    modelVersion: block.resourceMatchAnalysis.modelVersion,
    generatedAt: block.resourceMatchAnalysis.generatedAt,
  },
  durationAndOverrun: block.blockAnalysis && {
    analysisId: block.blockAnalysis.id,
    status: block.blockAnalysis.status,
    predictedDurationMin: block.blockAnalysis.predictedDurationMin,
    durationModelVersion: block.blockAnalysis.durationModelVersion,
    durationDrivers: block.blockAnalysis.durationDrivers,
    overrunProbability: block.blockAnalysis.overrunProbability,
    overrunRiskClass: block.blockAnalysis.overrunRiskClass,
    overrunModelVersion: block.blockAnalysis.overrunModelVersion,
    overrunReasons: block.blockAnalysis.overrunReasons,
    generatedAt: block.blockAnalysis.generatedAt,
  },
  optimization: block.plan.optimizationAttempt && {
    attemptId: block.plan.optimizationAttempt.id,
    status: block.plan.optimizationAttempt.status,
    solverStatus: block.plan.optimizationAttempt.solverStatus,
    solverVersion: block.plan.optimizationAttempt.solverVersion,
    objectiveValue: block.plan.optimizationAttempt.objectiveValue,
    bestBound: block.plan.optimizationAttempt.bestBound,
    relativeGap: block.plan.optimizationAttempt.relativeGap,
    wallTimeMs: block.plan.optimizationAttempt.wallTimeMs,
    completedAt: block.plan.optimizationAttempt.completedAt,
  },
});

export const getBlockDetail = async (
  user,
  blockId,
  { client = prisma } = {},
) => {
  const block = await client.maintenanceBlock.findUnique({
    where: { blockId },
    include: {
      plan: { include: { planningRun: true, optimizationAttempt: true } },
      section: { include: { fromStation: true, toStation: true } },
      tasks: {
        include: {
          maintenanceTask: { include: { asset: true } },
        },
        orderBy: [{ maintenanceTaskId: "asc" }],
      },
      resources: {
        include: {
          resource: { include: { baseStation: true, currentStation: true } },
        },
        orderBy: [{ resourceId: "asc" }],
      },
      corridorAnalysis: true,
      resourceMatchAnalysis: true,
      blockAnalysis: true,
    },
  });
  if (!block) {
    throw createHttpError(404, "Block not found");
  }
  await loadPlanAccessContext(user, block.plan.planId, { client });
  assertBlockResourceScope(user, block.resources);

  const taskIds = block.tasks.map((item) => item.maintenanceTask.id);
  const storedPredictions = taskIds.length
    ? await client.maintenancePrediction.findMany({
      where: {
        maintenanceTaskId: { in: taskIds },
        generatedAt: { lte: block.plan.generatedAt },
        status: { in: ["SUCCEEDED", "PARTIAL"] },
      },
      orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
    })
    : [];
  const predictions = new Map();
  for (const prediction of storedPredictions) {
    if (!predictions.has(prediction.maintenanceTaskId)) {
      predictions.set(prediction.maintenanceTaskId, prediction);
    }
  }

  return {
    blockId: block.blockId,
    plan: {
      planId: block.plan.planId,
      kind: block.plan.kind,
      plannerEngine: block.plan.plannerEngine,
      plannerVersion: block.plan.plannerVersion,
      status: block.plan.status,
    },
    section: {
      id: block.section.id,
      code: block.section.externalId,
      name: block.section.name,
      fromStation: toStation(block.section.fromStation),
      toStation: toStation(block.section.toStation),
    },
    startTime: block.startTime,
    endTime: block.endTime,
    duration: {
      requestedDurationMin: block.requestedDurationMin,
      predictedDurationMin: block.predictedDurationMin,
      reservedDurationMin: block.reservedDurationMin,
    },
    blockTypes: Array.isArray(block.blockTypes) ? block.blockTypes : [],
    tasks: block.tasks.map(({ maintenanceTask: task }) => ({
      taskId: task.taskId,
      department: task.department,
      workType: task.workType,
      defectSeverity: task.defectSeverity,
      dueDate: task.dueDate,
      earliestStart: task.earliestStart,
      latestFinish: task.latestFinish,
      status: task.status,
      asset: {
        assetId: task.asset.assetId,
        assetType: task.asset.assetType,
        name: task.asset.name,
      },
      planningPrediction: predictionForTask(task, predictions),
    })),
    resources: block.resources.map((item) => ({
      resourceId: item.resource.resourceId,
      name: item.resource.name,
      resourceType: item.resource.resourceType,
      department: item.resource.department,
      skills: item.resource.skills,
      capacity: item.resource.capacity,
      status: item.resource.status,
      baseStation: toStation(item.resource.baseStation),
      currentStation: item.resource.currentStation && toStation(item.resource.currentStation),
      availabilityProbability: item.availabilityProbability,
      assignmentType: "PROPOSED",
    })),
    risk: {
      overrunProbability: block.overrunProbability,
      overrunRiskClass: block.overrunRiskClass,
    },
    trafficImpact: {
      passengerTrainsAffected: block.passengerTrainsAffected,
      freightTrainsAffected: block.freightTrainsAffected,
      affectedTrainMinutes: block.affectedTrainMinutes,
      corridorAvailabilityScore: block.corridorAvailabilityScore,
    },
    provenance: toAnalysisProvenance(block),
  };
};
