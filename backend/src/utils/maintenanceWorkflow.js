import createHttpError from "./httpError.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export const ACTIVE_OVERDUE_STATUSES = [
  "PENDING",
  "VALIDATED",
  "PLANNED",
  "APPROVED",
  "IN_PROGRESS",
];

export const CANCELLABLE_STATUSES = ["PENDING", "VALIDATED"];

export const getOverdueState = (task, now = new Date()) => {
  const dueTime = new Date(task.dueDate).getTime();
  const overdue =
    ACTIVE_OVERDUE_STATUSES.includes(task.status) && dueTime < now.getTime();

  return {
    isOverdue: overdue,
    overdueDays: overdue ? Math.ceil((now.getTime() - dueTime) / DAY_MS) : 0,
  };
};

export const getOverdueWhere = (overdue, now = new Date()) => {
  if (overdue === true) {
    return {
      AND: [
        { dueDate: { lt: now } },
        { status: { in: ACTIVE_OVERDUE_STATUSES } },
      ],
    };
  }

  if (overdue === false) {
    return {
      OR: [
        { dueDate: { gte: now } },
        { status: { notIn: ACTIVE_OVERDUE_STATUSES } },
      ],
    };
  }

  return {};
};

export const canValidateMaintenanceTask = (user, task) =>
  ["ADMIN", "CONTROLLER"].includes(user?.role) && task?.status === "PENDING";

export const canCancelMaintenanceTask = (user, task) => {
  if (!CANCELLABLE_STATUSES.includes(task?.status)) {
    return false;
  }

  if (user?.role === "ADMIN") {
    return true;
  }

  return (
    user?.role === "DEPARTMENT_USER" &&
    task?.requestedByUserId === user.id
  );
};

export const getAllowedActions = (user, task, { authorized = false } = {}) => {
  if (!authorized) {
    return [];
  }

  const actions = [];

  if (
    task.status === "PENDING" &&
    (user.role === "ADMIN" ||
      (user.role === "DEPARTMENT_USER" &&
        task.requestedByUserId === user.id))
  ) {
    actions.push("EDIT");
  }

  if (canValidateMaintenanceTask(user, task)) {
    actions.push("VALIDATE");
  }

  if (canCancelMaintenanceTask(user, task)) {
    actions.push("CANCEL");
  }

  return actions;
};

export const parseCancellationReason = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, "Request body must be a JSON object");
  }

  const unsupportedField = Object.keys(body).find((field) => field !== "reason");

  if (unsupportedField) {
    throw createHttpError(400, `${unsupportedField} is not a supported field`);
  }

  if (typeof body.reason !== "string" || !body.reason.trim()) {
    throw createHttpError(400, "Cancellation reason is required");
  }

  const reason = body.reason.trim();

  if (reason.length > 500) {
    throw createHttpError(400, "Cancellation reason cannot exceed 500 characters");
  }

  return reason;
};
