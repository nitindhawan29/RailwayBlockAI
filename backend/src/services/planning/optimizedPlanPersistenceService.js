import prisma from "../../config/prisma.js";
import { calculateWindowImpact } from "../corridor/trafficImpactService.js";
import { baselinePlanInclude } from "./planPersistenceService.js";

const riskClass = (probability) =>
  probability >= 0.7 ? "HIGH" : probability >= 0.35 ? "MEDIUM" : "LOW";

export const addFinalTrafficImpact = async (
  blocks,
  context,
  { client = prisma } = {},
) =>
  Promise.all(
    blocks.map(async (block) => {
      const sectionId = context.sections.get(block.sectionId);
      const where = {
        sectionId,
        entryTime: { lt: block.endTime },
        exitTime: { gt: block.startTime },
      };
      const [passenger, freight] = await Promise.all([
        client.trainMovement.findMany({ where }),
        client.freightForecast.findMany({ where }),
      ]);
      return {
        ...block,
        ...calculateWindowImpact(block, passenger, freight),
      };
    }),
  );

export const persistOptimizedPlan = async (
  { run, attemptId, result, context },
  { client = prisma } = {},
) => {
  const blocks = await addFinalTrafficImpact(result.blocks, context, { client });
  return client.$transaction(async (transaction) => {
    const plan = await transaction.plan.create({
      data: {
        planningRunId: run.id,
        kind: "OPTIMIZED",
        plannerEngine: "CP_SAT",
        status: "DRAFT",
        plannerVersion: result.solverVersion,
        solverStatus: result.solverStatus,
        solverVersion: result.solverVersion,
        objectiveValue: result.objectiveValue,
        bestBound: result.bestBound,
        relativeGap: result.relativeGap,
        solverWallTimeMs: result.solverTimeMs,
        blocks: {
          create: blocks.map((block) => {
            const tasks = block.taskIds.map((taskId) => context.tasks.get(taskId));
            const overrunProbability = Math.max(
              0,
              ...tasks.map((task) => task.overrunProbability),
            );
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
              tasks: {
                create: tasks.map((task) => ({ maintenanceTaskId: task.id })),
              },
              resources: {
                create: block.resourceIds.map((resourceId) => {
                  const resource = context.resources.get(resourceId);
                  return {
                    resourceId: resource.databaseId,
                    availabilityProbability: resource.availabilityProbability,
                  };
                }),
              },
            };
          }),
        },
        unscheduled: {
          create: result.unscheduledTasks.map((item) => ({
            maintenanceTaskId: context.tasks.get(item.taskId).id,
            reasonCode: item.reason,
            reasonMessage: "Not selected by CP-SAT under joint constraints",
          })),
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
          blockCount: blocks.length,
          scheduledTasks: blocks.reduce((sum, block) => sum + block.taskIds.length, 0),
          unscheduledTasks: result.unscheduledTasks.length,
        },
        completedAt: new Date(),
      },
    });
    return plan;
  });
};

export const optimizedPlanInclude = baselinePlanInclude;
