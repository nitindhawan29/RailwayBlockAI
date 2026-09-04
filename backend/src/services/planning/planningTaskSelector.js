import prisma from "../../config/prisma.js";
import { getMaintenanceTaskAccessWhere } from "../../utils/accessScope.js";
import { latestPredictionQuery } from "../ai/maintenancePredictionService.js";

const SEVERITY_RANK = Object.freeze({ LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 });

const effectiveInterval = (task, horizonStart, horizonEnd) => ({
  effectiveStart: new Date(
    Math.max(task.earliestStart.getTime(), horizonStart.getTime()),
  ),
  effectiveEnd: new Date(
    Math.min(task.latestFinish.getTime(), horizonEnd.getTime()),
  ),
});

const priorityScore = (task) => {
  const value = task.predictions[0]?.priorityScore;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

export const comparePlanningTasks = (left, right, referenceDate) => {
  const leftPriority = priorityScore(left);
  const rightPriority = priorityScore(right);
  if (leftPriority !== rightPriority) {
    if (leftPriority === null) return 1;
    if (rightPriority === null) return -1;
    return rightPriority - leftPriority;
  }

  const severityDifference =
    SEVERITY_RANK[right.defectSeverity] - SEVERITY_RANK[left.defectSeverity];
  if (severityDifference) return severityDifference;

  const leftOverdue = left.dueDate.getTime() < referenceDate.getTime();
  const rightOverdue = right.dueDate.getTime() < referenceDate.getTime();
  if (leftOverdue !== rightOverdue) return leftOverdue ? -1 : 1;

  const dueDifference = left.dueDate.getTime() - right.dueDate.getTime();
  if (dueDifference) return dueDifference;
  if (left.taskId < right.taskId) return -1;
  if (left.taskId > right.taskId) return 1;
  return 0;
};

export const selectPlanningTasks = async (
  user,
  { horizonStart, horizonEnd },
  { client = prisma } = {},
) => {
  const tasks = await client.maintenanceTask.findMany({
    where: {
      AND: [
        getMaintenanceTaskAccessWhere(user),
        { status: "VALIDATED" },
        { earliestStart: { lt: horizonEnd } },
        { latestFinish: { gt: horizonStart } },
      ],
    },
    include: {
      asset: true,
      section: { include: { fromStation: true, toStation: true } },
      predictions: latestPredictionQuery,
    },
    orderBy: [{ taskId: "asc" }, { id: "asc" }],
  });

  return tasks
    .map((task) => ({
      ...task,
      ...effectiveInterval(task, horizonStart, horizonEnd),
      priorityScore: priorityScore(task),
    }))
    .filter((task) => task.effectiveStart < task.effectiveEnd)
    .sort((left, right) => comparePlanningTasks(left, right, horizonStart));
};
