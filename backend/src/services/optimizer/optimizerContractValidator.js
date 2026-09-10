import createHttpError from "../../utils/httpError.js";

const SUCCESS_STATUSES = new Set(["OPTIMAL", "FEASIBLE"]);
const SOLVER_STATUSES = new Set([
  "OPTIMAL",
  "FEASIBLE",
  "INFEASIBLE",
  "UNKNOWN",
  "MODEL_INVALID",
]);

const badResponse = (message) => {
  const error = createHttpError(502, message);
  error.code = "OPTIMIZER_BAD_RESPONSE";
  error.expose = true;
  throw error;
};

const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const finiteOrNull = (value) => value === null || (typeof value === "number" && Number.isFinite(value));
const overlaps = (left, right) => left.startTime < right.endTime && left.endTime > right.startTime;

const requirementList = (task) => [
  ...(Number.isSafeInteger(task.requestedCrewSize) && task.requestedCrewSize > 0
    ? [{ type: "MAINTENANCE_CREW", capacity: task.requestedCrewSize }]
    : []),
  ...(task.machineRequired && String(task.machineRequired).toUpperCase() !== "NONE"
    ? [{ type: String(task.machineRequired).toUpperCase(), capacity: 1 }]
    : []),
  ...(task.towerWagonRequired ? [{ type: "TOWER_WAGON", capacity: 1 }] : []),
].map((requirement) => ({ ...requirement, task }));

const resourceMatches = (resource, requirement) =>
  resource.resourceType === requirement.type &&
  resource.capacity >= requirement.capacity &&
  (resource.department === null || resource.department === requirement.task.department) &&
  (!resource.eligibleTaskIds.length ||
    resource.eligibleTaskIds.includes(requirement.task.taskId));

const requirementsCovered = (tasks, resourceIds, resources) => {
  const requirements = tasks.flatMap(requirementList);
  const candidates = resourceIds.map((id) => resources.get(id));
  const assign = (index, used) => {
    if (index === requirements.length) return true;
    for (let resourceIndex = 0; resourceIndex < candidates.length; resourceIndex += 1) {
      if (used.has(resourceIndex) || !resourceMatches(candidates[resourceIndex], requirements[index])) continue;
      used.add(resourceIndex);
      if (assign(index + 1, used)) return true;
      used.delete(resourceIndex);
    }
    return false;
  };
  return assign(0, new Set());
};

export const validateOptimizerResponse = (body, context) => {
  if (
    !isObject(body) ||
    !SOLVER_STATUSES.has(body.solverStatus) ||
    !Number.isSafeInteger(body.solverTimeMs) ||
    body.solverTimeMs < 0 ||
    typeof body.solverVersion !== "string" ||
    !body.solverVersion.trim() ||
    !Array.isArray(body.blocks) ||
    !Array.isArray(body.unscheduledTasks) ||
    !Array.isArray(body.warnings) ||
    !body.warnings.every((warning) => typeof warning === "string") ||
    !finiteOrNull(body.objectiveValue ?? null) ||
    !finiteOrNull(body.bestBound ?? null) ||
    !finiteOrNull(body.relativeGap ?? null)
  ) {
    return badResponse("Optimizer returned an invalid response envelope");
  }

  const seenTasks = new Set();
  const normalizedBlocks = body.blocks.map((block, index) => {
    if (
      !isObject(block) ||
      typeof block.blockId !== "string" ||
      !block.blockId ||
      typeof block.sectionId !== "string" ||
      !Array.isArray(block.taskIds) ||
      !block.taskIds.length ||
      !Array.isArray(block.resourceIds) ||
      !Array.isArray(block.blockTypes) ||
      !Number.isSafeInteger(block.reservedDurationMin) ||
      block.reservedDurationMin <= 0
    ) {
      return badResponse(`Optimizer block ${index} is malformed`);
    }
    const startTime = new Date(block.startTime);
    const endTime = new Date(block.endTime);
    if (
      !Number.isFinite(startTime.getTime()) ||
      !Number.isFinite(endTime.getTime()) ||
      startTime >= endTime ||
      startTime < context.horizonStart ||
      endTime > context.horizonEnd ||
      endTime.getTime() - startTime.getTime() !== block.reservedDurationMin * 60_000
    ) {
      return badResponse(`Optimizer block ${index} has an invalid interval`);
    }
    if (new Set(block.taskIds).size !== block.taskIds.length ||
        new Set(block.resourceIds).size !== block.resourceIds.length) {
      return badResponse(`Optimizer block ${index} contains duplicate IDs`);
    }
    const tasks = block.taskIds.map((taskId) => {
      const task = context.tasks.get(taskId);
      if (!task || seenTasks.has(taskId)) {
        return badResponse(`Optimizer returned unknown or duplicate task ${taskId}`);
      }
      if (task.sectionCode !== block.sectionId) {
        return badResponse(`Optimizer returned task ${taskId} in the wrong section`);
      }
      seenTasks.add(taskId);
      return task;
    });
    for (const resourceId of block.resourceIds) {
      if (!context.resources.has(resourceId)) {
        return badResponse(`Optimizer returned unknown resource ${resourceId}`);
      }
    }
    if (!requirementsCovered(tasks, block.resourceIds, context.resources)) {
      return badResponse(`Optimizer block ${index} does not satisfy resource requirements`);
    }
    return {
      blockId: block.blockId,
      sectionId: block.sectionId,
      startTime,
      endTime,
      taskIds: block.taskIds,
      resourceIds: block.resourceIds,
      blockTypes: block.blockTypes,
      reservedDurationMin: block.reservedDurationMin,
    };
  });

  for (let leftIndex = 0; leftIndex < normalizedBlocks.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < normalizedBlocks.length; rightIndex += 1) {
      const left = normalizedBlocks[leftIndex];
      const right = normalizedBlocks[rightIndex];
      if (!overlaps(left, right)) continue;
      if (left.sectionId === right.sectionId) {
        return badResponse("Optimizer returned overlapping blocks on one section");
      }
      if (left.resourceIds.some((id) => right.resourceIds.includes(id))) {
        return badResponse("Optimizer returned an overlapping resource assignment");
      }
    }
  }

  const unscheduledTasks = body.unscheduledTasks.map((item) => {
    if (!isObject(item) || typeof item.taskId !== "string" ||
        typeof item.reason !== "string" || !context.tasks.has(item.taskId) ||
        seenTasks.has(item.taskId)) {
      return badResponse("Optimizer returned an invalid unscheduled task");
    }
    seenTasks.add(item.taskId);
    return { taskId: item.taskId, reason: item.reason };
  });
  if (seenTasks.size !== context.tasks.size) {
    return badResponse("Optimizer response does not cover the baseline task universe");
  }
  if (!SUCCESS_STATUSES.has(body.solverStatus) && normalizedBlocks.length) {
    return badResponse("A non-success solver response must not contain blocks");
  }

  return {
    solverStatus: body.solverStatus,
    solverTimeMs: body.solverTimeMs,
    solverVersion: body.solverVersion.trim(),
    objectiveValue: body.objectiveValue ?? null,
    bestBound: body.bestBound ?? null,
    relativeGap: body.relativeGap ?? null,
    blocks: normalizedBlocks,
    unscheduledTasks,
    warnings: body.warnings,
  };
};
