import { buildOptimizerInput } from "../optimizer/optimizerInputBuilder.js";

const toFixedBlock = (block) => ({
  blockId: block.blockId,
  sectionId: block.section.externalId,
  startTime: block.startTime.toISOString(),
  endTime: block.endTime.toISOString(),
  taskIds: block.tasks.map((item) => item.maintenanceTask.taskId),
  resourceIds: block.resources.map((item) => item.resource.resourceId),
  blockTypes: Array.isArray(block.blockTypes) ? block.blockTypes : [],
});

export const buildReplanOptimizerInput = async (
  { user, planningRun, sourcePlan, impact, input },
  options = {},
) => {
  const unavailableResources = input.triggerType === "RESOURCE_UNAVAILABLE"
    ? [{
        resourceId: input.trigger.resourceId,
        unavailableFrom: input.trigger.unavailableFrom.toISOString(),
        unavailableTo: input.trigger.unavailableTo.toISOString(),
      }]
    : [];
  const unavailableSectionIntervals = impact.resolved.movement
    ? [{
        sectionId: impact.resolved.movement.section.externalId,
        unavailableFrom: input.trigger.delayedEntryTime.toISOString(),
        unavailableTo: input.trigger.delayedExitTime.toISOString(),
      }]
    : impact.resolved.block
      ? [{
          sectionId: impact.resolved.block.section.externalId,
          unavailableFrom: impact.resolved.block.startTime.toISOString(),
          unavailableTo: impact.resolved.block.endTime.toISOString(),
        }]
      : [];
  const built = await buildOptimizerInput(
    {
      user,
      run: planningRun,
      baseline: sourcePlan,
      taskIds: impact.taskIds,
      allowedTaskStatuses: ["PLANNED", "VALIDATED"],
      fixedBlocks: impact.frozenBlocks.map(toFixedBlock),
      optimizerMode: "REPLAN",
      effectiveAt: input.effectiveAt,
      disruptions: { unavailableResources, unavailableSectionIntervals },
      delayedTrain: impact.resolved.movement
        ? {
            movementId: impact.resolved.movement.movementId,
            sectionId: impact.resolved.movement.sectionId,
            entryTime: input.trigger.delayedEntryTime,
            exitTime: input.trigger.delayedExitTime,
            trainId: impact.resolved.movement.trainId,
          }
        : null,
    },
    options,
  );
  return {
    ...built,
    snapshot: {
      ...built.snapshot,
      sourcePlanId: sourcePlan.planId,
      effectiveAt: input.effectiveAt.toISOString(),
      triggerType: input.triggerType,
      replanMode: input.mode,
    },
  };
};
