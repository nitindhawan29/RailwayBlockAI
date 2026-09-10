import prisma from "../../config/prisma.js";
import { resolvePlanRange } from "../../utils/planningReadValidation.js";
import {
  assertRequestedSectionAccess,
  loadPlanAccessContext,
} from "./planningReadAccessService.js";

export const getPlanTrafficOverlay = async (
  user,
  planId,
  filters,
  { client = prisma } = {},
) => {
  const plan = await loadPlanAccessContext(user, planId, { client });
  await assertRequestedSectionAccess(user, filters.sectionId, { client });
  const range = resolvePlanRange(filters, plan.planningRun);
  const planSectionIds = [...new Set(plan.blocks.map((block) => block.section.id))];
  const sectionIds = filters.sectionId === undefined
    ? planSectionIds
    : planSectionIds.filter((id) => id === filters.sectionId);
  const where = {
    sectionId: { in: sectionIds },
    entryTime: { lt: range.to },
    exitTime: { gt: range.from },
  };
  const [passenger, freight] = await Promise.all([
    client.trainMovement.findMany({
      where,
      orderBy: [{ entryTime: "asc" }, { sectionId: "asc" }, { trainId: "asc" }, { id: "asc" }],
    }),
    client.freightForecast.findMany({
      where,
      orderBy: [{ entryTime: "asc" }, { sectionId: "asc" }, { trainId: "asc" }, { id: "asc" }],
    }),
  ]);
  return {
    plan: { planId: plan.planId, kind: plan.kind, status: plan.status },
    range,
    passengerMovements: passenger.map((item) => ({
      movementId: item.movementId,
      trainId: item.trainId,
      trainClass: item.trainClass,
      priorityCategory: item.priorityCategory,
      sectionId: item.sectionId,
      entryTime: item.entryTime,
      exitTime: item.exitTime,
      direction: item.direction,
      delayMinutes: item.delayMinutes,
      source: item.source,
    })),
    freightMovements: freight.map((item) => ({
      forecastId: item.forecastId,
      trainId: item.trainId,
      sectionId: item.sectionId,
      entryTime: item.entryTime,
      exitTime: item.exitTime,
      direction: item.direction,
      confidence: item.confidence,
      delayMinutes: item.delayMinutes,
      forecastGeneratedAt: item.forecastGeneratedAt,
      source: item.source,
    })),
  };
};
