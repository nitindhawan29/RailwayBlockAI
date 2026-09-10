import prisma from "../../config/prisma.js";
import { BASELINE_PLANNER_VERSION } from "./planningConstants.js";

const blockCreateData = (block) => ({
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
    create: block.tasks.map((task) => ({ maintenanceTaskId: task.id })),
  },
  resources: {
    create: block.resources.map((resource) => ({
      resourceId: resource.resourceId,
      availabilityProbability: resource.availabilityProbability,
    })),
  },
});

export const baselinePlanInclude = {
  blocks: {
    include: {
      section: { include: { fromStation: true, toStation: true } },
      tasks: { include: { maintenanceTask: true } },
      resources: {
        include: {
          resource: { include: { baseStation: true, currentStation: true } },
        },
      },
    },
    orderBy: [{ startTime: "asc" }, { blockId: "asc" }],
  },
  unscheduled: {
    include: {
      maintenanceTask: {
        include: {
          section: { include: { fromStation: true, toStation: true } },
        },
      },
    },
    orderBy: [{ maintenanceTaskId: "asc" }],
  },
};

export const persistBaselinePlan = async (
  planningRunId,
  result,
  { client = prisma } = {},
) =>
  client.$transaction((transaction) =>
    transaction.plan.create({
      data: {
        planningRunId,
        kind: "BASELINE",
        plannerEngine: "BASELINE_HEURISTIC",
        status: "DRAFT",
        plannerVersion: BASELINE_PLANNER_VERSION,
        blocks: { create: result.blocks.map(blockCreateData) },
        unscheduled: {
          create: result.unscheduledTasks.map((item) => ({
            maintenanceTaskId: item.task.id,
            reasonCode: item.reasonCode,
            reasonMessage: item.reasonMessage,
          })),
        },
      },
      include: baselinePlanInclude,
    }),
  );
