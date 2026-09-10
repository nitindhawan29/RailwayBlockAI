import prisma from "../../config/prisma.js";
import createHttpError from "../../utils/httpError.js";
import { loadPlanAccessContext } from "./planningReadAccessService.js";

const workflowError = (code, message) => {
  const error = createHttpError(409, message);
  error.code = code;
  error.expose = true;
  return error;
};

const TRANSITIONS = Object.freeze({
  SUBMITTED: { from: "DRAFT", action: "SUBMITTED" },
  APPROVED: { from: "SUBMITTED", action: "APPROVED" },
  REJECTED: { from: "SUBMITTED", action: "REJECTED" },
});

const transitionPlan = async (
  user,
  planId,
  toStatus,
  reason,
  { client = prisma } = {},
) => {
  const rule = TRANSITIONS[toStatus];
  const visible = await loadPlanAccessContext(user, planId, { client });
  if (visible.status !== rule.from) {
    throw workflowError(
      "INVALID_PLAN_TRANSITION",
      `Plan cannot transition from ${visible.status} to ${toStatus}`,
    );
  }
  return client.$transaction(async (transaction) => {
    const changed = await transaction.plan.updateMany({
      where: { id: visible.id, status: rule.from },
      data: { status: toStatus },
    });
    if (changed.count !== 1) {
      throw workflowError(
        "INVALID_PLAN_TRANSITION",
        `Plan is no longer ${rule.from}`,
      );
    }
    await transaction.planAuditEvent.create({
      data: {
        planId: visible.id,
        action: rule.action,
        actorUserId: user.id,
        fromStatus: rule.from,
        toStatus,
        reason,
      },
    });
    return transaction.plan.findUnique({ where: { id: visible.id } });
  });
};

export const submitPlan = (user, planId, remarks, options) =>
  transitionPlan(user, planId, "SUBMITTED", remarks, options);

export const approvePlan = (user, planId, remarks, options) =>
  transitionPlan(user, planId, "APPROVED", remarks, options);

export const rejectPlan = (user, planId, reason, options) =>
  transitionPlan(user, planId, "REJECTED", reason, options);
