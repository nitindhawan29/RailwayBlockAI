import prisma from "../../config/prisma.js";
import { addFinalTrafficImpact } from "../planning/optimizedPlanPersistenceService.js";
import { baselinePlanInclude } from "../planning/planPersistenceService.js";

const riskClass = (probability) =>
  probability >= 0.7 ? "HIGH" : probability >= 0.35 ? "MEDIUM" : "LOW";

const fixedBlockData = (block) => ({
  sectionId: block.sectionId,
  startTime: block.startTime,
  endTime: block.endTime,
  blockTypes: block.blockTypes,
  requestedDurationMin: block.requestedDurationMin,
  predictedDurationMin: block.predictedDurationMin,
  reservedDurationMin: block.reservedDurationMin,
  overrunProbability: block.overrunProbability,
  overrunRiskClass: block.overrunRiskClass,
  corridorAvailabilityScore: block.corridorAvailabilityScore,
  passengerTrainsAffected: block.passengerTrainsAffected,
  freightTrainsAffected: block.freightTrainsAffected,
  affectedTrainMinutes: block.affectedTrainMinutes,
  corridorAnalysisId: block.corridorAnalysisId,
  resourceMatchAnalysisId: block.resourceMatchAnalysisId,
  blockAnalysisId: block.blockAnalysisId,
  tasks: {
    create: block.tasks.map((item) => ({ maintenanceTaskId: item.maintenanceTaskId })),
  },
  resources: {
    create: block.resources.map((item) => ({
      resourceId: item.resourceId,
      availabilityProbability: item.availabilityProbability,
    })),
  },
});

const movableBlockData = (block, context) => {
  const tasks = block.taskIds.map((taskId) => context.tasks.get(taskId));
  const overrunProbability = Math.max(0, ...tasks.map((task) => task.overrunProbability));
  return {
    sectionId: context.sections.get(block.sectionId),
    startTime: block.startTime,
    endTime: block.endTime,
    blockTypes: block.blockTypes,
    requestedDurationMin: Math.max(...tasks.map((task) => task.requestedDurationMin)),
    predictedDurationMin: Math.max(...tasks.map((task) => task.predictedDurationMin)),
    reservedDurationMin: block.reservedDurationMin,
    overrunProbability,
    overrunRiskClass: riskClass(overrunProbability),
    corridorAvailabilityScore: null,
    passengerTrainsAffected: block.passengerTrainsAffected,
    freightTrainsAffected: block.freightTrainsAffected,
    affectedTrainMinutes: block.affectedTrainMinutes,
    corridorAnalysisId: null,
    resourceMatchAnalysisId: null,
    blockAnalysisId: null,
    tasks: { create: tasks.map((task) => ({ maintenanceTaskId: task.id })) },
    resources: {
      create: block.resourceIds.map((resourceId) => ({
        resourceId: context.resources.get(resourceId).databaseId,
        availabilityProbability: context.resources.get(resourceId).availabilityProbability,
      })),
    },
  };
};

export const persistReplan = async (
  { replan, planningRun, sourcePlan, impact, attemptId, result, context, user },
  { client = prisma } = {},
) => {
  const movableBlocks = await addFinalTrafficImpact(result.blocks, context, { client });
  const preservedUnscheduled = sourcePlan.unscheduled.filter(
    (item) => !context.tasks.has(item.maintenanceTask.taskId),
  );
  return client.$transaction(async (transaction) => {
    const plan = await transaction.plan.create({
      data: {
        planningRunId: planningRun.id,
        kind: "REPLAN",
        plannerEngine: "CP_SAT",
        status: "DRAFT",
        plannerVersion: result.solverVersion,
        solverStatus: result.solverStatus,
        solverVersion: result.solverVersion,
        objectiveValue: result.objectiveValue,
        bestBound: result.bestBound,
        relativeGap: result.relativeGap,
        solverWallTimeMs: result.solverTimeMs,
        sourcePlanId: sourcePlan.id,
        blocks: {
          create: [
            ...impact.frozenBlocks.map(fixedBlockData),
            ...movableBlocks.map((block) => movableBlockData(block, context)),
          ],
        },
        unscheduled: {
          create: [
            ...preservedUnscheduled.map((item) => ({
              maintenanceTaskId: item.maintenanceTaskId,
              reasonCode: item.reasonCode,
              reasonMessage: item.reasonMessage,
            })),
            ...result.unscheduledTasks.map((item) => ({
              maintenanceTaskId: context.tasks.get(item.taskId).id,
              reasonCode: item.reason,
              reasonMessage: "Not selected by CP-SAT under current replan constraints",
            })),
          ],
        },
      },
      include: baselinePlanInclude,
    });
    await transaction.optimizationAttempt.update({
      where: { id: attemptId },
      data: {
        status: "SUCCEEDED",
        solverStatus: result.solverStatus,
        solverVersion: result.solverVersion,
        objectiveValue: result.objectiveValue,
        bestBound: result.bestBound,
        relativeGap: result.relativeGap,
        wallTimeMs: result.solverTimeMs,
        optimizedPlanId: plan.id,
        outputSummary: {
          blockCount: plan.blocks.length,
          frozenBlockCount: impact.frozenBlocks.length,
          scheduledTasks: plan.blocks.reduce((sum, block) => sum + block.tasks.length, 0),
          unscheduledTasks: plan.unscheduled.length,
        },
        completedAt: new Date(),
      },
    });
    const completedAt = new Date();
    await transaction.replanningRun.update({
      where: { id: replan.id },
      data: {
        resultPlanId: plan.id,
        activeSourcePlanId: null,
        status: "SUCCEEDED",
        completedAt,
      },
    });
    await transaction.planningRun.update({
      where: { id: planningRun.id },
      data: { status: "SUCCEEDED", completedAt },
    });
    await transaction.planAuditEvent.create({
      data: {
        planId: plan.id,
        action: "REPLAN_CREATED",
        actorUserId: user.id,
        fromStatus: null,
        toStatus: "DRAFT",
        reason: replan.reason,
        metadata: {
          replanId: replan.replanId,
          sourcePlanId: sourcePlan.planId,
          triggerType: replan.triggerType,
          mode: replan.mode,
        },
      },
    });
    return plan;
  });
};
