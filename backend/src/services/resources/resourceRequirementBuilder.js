import createHttpError from "../../utils/httpError.js";

const machineResourceType = (value, taskId) => {
  if (value === null || value === undefined || !String(value).trim()) return null;
  const normalized = String(value).trim().toUpperCase();
  if (normalized === "NONE") return null;
  if (["TAMPING_MACHINE", "BCM"].includes(normalized)) return normalized;
  throw createHttpError(
    422,
    `Unsupported machineRequired value for task ${taskId}`,
  );
};

export const buildResourceRequirements = (tasks) => {
  const requirements = [];

  for (const task of tasks) {
    if (Number.isInteger(task.requestedCrewSize) && task.requestedCrewSize > 0) {
      requirements.push({
        taskId: task.taskId,
        resourceType: "MAINTENANCE_CREW",
        department: task.department,
        quantity: 1,
        minimumCapacity: task.requestedCrewSize,
      });
    }

    const machine = machineResourceType(task.machineRequired, task.taskId);
    if (machine) {
      requirements.push({
        taskId: task.taskId,
        resourceType: machine,
        department: task.department,
        quantity: 1,
        minimumCapacity: null,
      });
    }

    if (task.towerWagonRequired === true) {
      requirements.push({
        taskId: task.taskId,
        resourceType: "TOWER_WAGON",
        department: task.department,
        quantity: 1,
        minimumCapacity: null,
      });
    }
  }

  return requirements;
};
