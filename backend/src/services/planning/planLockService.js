import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import {
  evaluatePlanLockReadiness,
  loadPlanForLock,
} from "./planLockValidationService.js";

const MAX_SERIALIZATION_ATTEMPTS = 3;

const conflictError = (code, message) => {
  const error = createHttpError(409, message);
  error.code = code;
  error.expose = true;
  return error;
};

const isRetryable = (error) => error?.code === "P2034";

const advisoryLock = (transaction, namespace, id) =>
  transaction.$executeRaw`SELECT pg_advisory_xact_lock(${namespace}, ${id})`;

const throwReadinessConflict = (plan, readiness) => {
  if (plan.status === "LOCKED") {
    throw conflictError("PLAN_ALREADY_LOCKED", "Plan is already locked");
  }
  if (plan.planningRun.operationalPlanId !== null) {
    throw conflictError(
      "OPERATIONAL_PLAN_ALREADY_EXISTS",
      "Planning run already has an operational plan",
    );
  }
  const conflict = readiness.conflicts[0] || { code: "PLAN_NOT_LOCKABLE" };
  throw conflictError(conflict.code, "Plan is not ready to lock");
};

const lockOnce = async (user, planId, remarks, client) =>
  client.$transaction(
    async (transaction) => {
      const initial = await loadPlanForLock(user, planId, { client: transaction });
      await advisoryLock(transaction, 1800, initial.planningRunId);
      let plan = await loadPlanForLock(user, planId, { client: transaction });

      const sectionIds = [...new Set(plan.blocks.map((block) => block.sectionId))].sort((a, b) => a - b);
      const resourceIds = [...new Set(plan.blocks.flatMap((block) => block.resources.map((item) => item.resourceId)))].sort((a, b) => a - b);
      for (const sectionId of sectionIds) await advisoryLock(transaction, 1801, sectionId);
      for (const resourceId of resourceIds) await advisoryLock(transaction, 1802, resourceId);

      plan = await loadPlanForLock(user, planId, { client: transaction });
      const readiness = await evaluatePlanLockReadiness(plan, { client: transaction });
      if (!readiness.ready) throwReadinessConflict(plan, readiness);

      const locked = await transaction.plan.updateMany({
        where: { id: plan.id, status: "APPROVED" },
        data: { status: "LOCKED" },
      });
      if (locked.count !== 1) {
        throw conflictError("INVALID_PLAN_TRANSITION", "Plan is no longer APPROVED");
      }

      const transitionedTasks = await transaction.maintenanceTask.updateMany({
        where: { id: { in: readiness.scheduledTaskIds }, status: "VALIDATED" },
        data: { status: "PLANNED" },
      });
      if (transitionedTasks.count !== readiness.scheduledTaskIds.length) {
        throw conflictError(
          "TASK_STATE_CONFLICT",
          "One or more scheduled tasks changed state while locking",
        );
      }

      const selected = await transaction.planningRun.updateMany({
        where: { id: plan.planningRunId, operationalPlanId: null },
        data: { operationalPlanId: plan.id },
      });
      if (selected.count !== 1) {
        throw conflictError(
          "OPERATIONAL_PLAN_ALREADY_EXISTS",
          "Planning run already has an operational plan",
        );
      }

      const siblings = await transaction.plan.findMany({
        where: {
          planningRunId: plan.planningRunId,
          id: { not: plan.id },
          status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] },
        },
        select: { id: true, planId: true, status: true },
        orderBy: [{ id: "asc" }],
      });
      for (const sibling of siblings) {
        const changed = await transaction.plan.updateMany({
          where: { id: sibling.id, status: sibling.status },
          data: { status: "REJECTED" },
        });
        if (changed.count !== 1) {
          throw conflictError(
            "CONCURRENT_PLAN_CHANGE",
            "An alternative plan changed while locking",
          );
        }
        await transaction.planAuditEvent.create({
          data: {
            planId: sibling.id,
            action: "ALTERNATIVE_REJECTED",
            actorUserId: user.id,
            fromStatus: sibling.status,
            toStatus: "REJECTED",
            reason: "ALTERNATIVE_PLAN_NOT_SELECTED",
            metadata: { automatic: true, selectedPlanId: plan.planId },
          },
        });
      }
      await transaction.planAuditEvent.create({
        data: {
          planId: plan.id,
          action: "LOCKED",
          actorUserId: user.id,
          fromStatus: "APPROVED",
          toStatus: "LOCKED",
          reason: remarks,
          metadata: {
            scheduledTaskCount: readiness.scheduledTaskIds.length,
            rejectedAlternativeCount: siblings.length,
          },
        },
      });
      return transaction.plan.findUnique({
        where: { id: plan.id },
        include: { planningRun: true },
      });
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
  );

export const lockPlan = async (
  user,
  planId,
  remarks,
  { client = prisma } = {},
) => {
  let lastError;
  for (let attempt = 1; attempt <= MAX_SERIALIZATION_ATTEMPTS; attempt += 1) {
    try {
      return await lockOnce(user, planId, remarks, client);
    } catch (error) {
      if (!isRetryable(error)) throw error;
      lastError = error;
    }
  }
  throw conflictError(
    "CONCURRENT_LOCK_CONFLICT",
    `Plan locking could not complete after ${MAX_SERIALIZATION_ATTEMPTS} attempts: ${lastError?.code || "transaction conflict"}`,
  );
};
