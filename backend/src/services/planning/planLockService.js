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

const sameTaskSet = (left, right) => {
  if (left.length !== right.length) return false;
  const expected = new Set(left.map((item) => item.maintenanceTaskId));
  return right.every((item) => expected.has(item.maintenanceTaskId));
};

const transferFrozenExecutionTruth = async (plan, transaction) => {
  const sourceBlocks = await transaction.maintenanceBlock.findMany({
    where: {
      planId: plan.sourcePlanId,
      execution: { is: { status: { in: ["IN_PROGRESS", "COMPLETED"] } } },
    },
    include: {
      execution: true,
      tasks: { include: { execution: true }, orderBy: [{ maintenanceTaskId: "asc" }] },
    },
    orderBy: [{ id: "asc" }],
  });
  for (const sourceBlock of sourceBlocks) {
    const targetBlock = plan.blocks.find((candidate) =>
      candidate.sectionId === sourceBlock.sectionId &&
      candidate.startTime.getTime() === sourceBlock.startTime.getTime() &&
      candidate.endTime.getTime() === sourceBlock.endTime.getTime() &&
      sameTaskSet(sourceBlock.tasks, candidate.tasks),
    );
    if (!targetBlock) {
      throw conflictError(
        "EXECUTION_STATE_TRANSFER_CONFLICT",
        `Executing or completed block ${sourceBlock.blockId} was not preserved exactly in the replacement Plan`,
      );
    }
    for (const sourceTask of sourceBlock.tasks) {
      if (!sourceTask.execution) continue;
      const targetTask = targetBlock.tasks.find(
        (candidate) => candidate.maintenanceTaskId === sourceTask.maintenanceTaskId,
      );
      const moved = await transaction.taskExecution.updateMany({
        where: { id: sourceTask.execution.id, blockTaskId: sourceTask.id },
        data: { blockTaskId: targetTask.id },
      });
      if (moved.count !== 1) {
        throw conflictError("EXECUTION_STATE_TRANSFER_CONFLICT", "Task execution changed while locking the replacement Plan");
      }
    }
    const moved = await transaction.blockExecution.updateMany({
      where: { id: sourceBlock.execution.id, blockId: sourceBlock.id },
      data: { blockId: targetBlock.id },
    });
    if (moved.count !== 1) {
      throw conflictError("EXECUTION_STATE_TRANSFER_CONFLICT", "Block execution changed while locking the replacement Plan");
    }
  }
  return sourceBlocks.length;
};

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
  if (conflict.code === "REPLAN_SOURCE_SUPERSEDED") {
    throw conflictError("REPLAN_SOURCE_SUPERSEDED", "Replan source is no longer the current operational Plan");
  }
  throw conflictError(conflict.code, "Plan is not ready to lock");
};

const lockOnce = async (user, planId, remarks, client) =>
  client.$transaction(
    async (transaction) => {
      const initial = await loadPlanForLock(user, planId, { client: transaction });
      await advisoryLock(transaction, 1800, initial.planningRunId);
      if (initial.kind === "REPLAN" && initial.sourcePlanId) {
        await advisoryLock(transaction, 1803, initial.sourcePlanId);
        await advisoryLock(transaction, 1800, initial.sourcePlan.planningRunId);
        const sourceBlockIds = await transaction.maintenanceBlock.findMany({
          where: { planId: initial.sourcePlanId },
          select: { id: true },
          orderBy: [{ id: "asc" }],
        });
        for (const block of sourceBlockIds) await advisoryLock(transaction, 2100, block.id);
      }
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

      let displacedTaskCount = 0;
      let newlyPlannedTaskCount = 0;
      let transferredExecutionCount = 0;
      if (plan.kind === "REPLAN") {
        transferredExecutionCount = await transferFrozenExecutionTruth(plan, transaction);
        const sourceTasks = await transaction.blockTask.findMany({
          where: { block: { is: { planId: plan.sourcePlanId } } },
          select: { maintenanceTaskId: true },
        });
        const sourceIds = new Set(sourceTasks.map((item) => item.maintenanceTaskId));
        const replacementIds = new Set(readiness.scheduledTaskIds);
        const displacedIds = [...sourceIds].filter((id) => !replacementIds.has(id));
        const newIds = [...replacementIds].filter((id) => !sourceIds.has(id));
        const displaced = await transaction.maintenanceTask.updateMany({
          where: { id: { in: displacedIds }, status: "PLANNED" },
          data: { status: "VALIDATED" },
        });
        if (displaced.count !== displacedIds.length) {
          throw conflictError("TASK_STATE_CONFLICT", "A displaced source task changed state while locking");
        }
        const newlyPlanned = await transaction.maintenanceTask.updateMany({
          where: { id: { in: newIds }, status: "VALIDATED" },
          data: { status: "PLANNED" },
        });
        if (newlyPlanned.count !== newIds.length) {
          throw conflictError("TASK_STATE_CONFLICT", "A new replan task changed state while locking");
        }
        displacedTaskCount = displaced.count;
        newlyPlannedTaskCount = newlyPlanned.count;
        const supersededAt = new Date();
        const superseded = await transaction.plan.updateMany({
          where: { id: plan.sourcePlanId, status: "LOCKED" },
          data: { status: "SUPERSEDED", supersededAt },
        });
        if (superseded.count !== 1) {
          throw conflictError("REPLAN_SOURCE_SUPERSEDED", "Replan source is no longer LOCKED");
        }
        const released = await transaction.planningRun.updateMany({
          where: {
            id: plan.sourcePlan.planningRunId,
            operationalPlanId: plan.sourcePlanId,
          },
          data: { operationalPlanId: null },
        });
        if (released.count !== 1) {
          throw conflictError("REPLAN_SOURCE_SUPERSEDED", "Replan source is no longer operational");
        }
        await transaction.planAuditEvent.create({
          data: {
            planId: plan.sourcePlanId,
            action: "SUPERSEDED",
            actorUserId: user.id,
            fromStatus: "LOCKED",
            toStatus: "SUPERSEDED",
            reason: plan.resultReplanningRun?.reason ?? remarks,
            metadata: {
              replacementPlanId: plan.planId,
              replanId: plan.resultReplanningRun?.replanId ?? null,
              triggerType: plan.resultReplanningRun?.triggerType ?? null,
            },
          },
        });
      } else {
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
        newlyPlannedTaskCount = transitionedTasks.count;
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
            replanId: plan.resultReplanningRun?.replanId ?? null,
            sourcePlanId: plan.sourcePlan?.planId ?? null,
            displacedTaskCount,
            newlyPlannedTaskCount,
            transferredExecutionCount,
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
