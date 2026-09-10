import prisma from "../../config/prisma.js";
import { loadPlanAccessContext } from "./planningReadAccessService.js";

export const toPlanAuditEventResponse = (event) => ({
  id: event.id,
  action: event.action,
  fromStatus: event.fromStatus,
  toStatus: event.toStatus,
  reason: event.reason,
  metadata: event.metadata,
  actor: {
    id: event.actor.id,
    name: event.actor.name,
    role: event.actor.role,
  },
  createdAt: event.createdAt,
});

export const getPlanAudit = async (user, planId, { client = prisma } = {}) => {
  const plan = await loadPlanAccessContext(user, planId, { client });
  const events = await client.planAuditEvent.findMany({
    where: { planId: plan.id },
    include: {
      actor: { select: { id: true, name: true, role: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return events.map(toPlanAuditEventResponse);
};
