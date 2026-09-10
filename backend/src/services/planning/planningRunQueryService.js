import prisma from "../../config/prisma.js";
import { getPlanningRunAccessWhere } from "./planningReadAccessService.js";

const toPlanReference = (plan) => plan && ({
  planId: plan.planId,
  kind: plan.kind,
  plannerEngine: plan.plannerEngine,
  plannerVersion: plan.plannerVersion,
  status: plan.status,
  solverStatus: plan.solverStatus,
  solverVersion: plan.solverVersion,
});

export const listPlanningRuns = async (
  user,
  filters,
  { client = prisma } = {},
) => {
  const direct = {
    ...(filters.planningType && { planningType: filters.planningType }),
    ...(filters.strategy && { strategy: filters.strategy }),
    ...(filters.status && { status: filters.status }),
    ...(filters.to && { horizonStart: { lt: filters.to } }),
    ...(filters.from && { horizonEnd: { gt: filters.from } }),
  };
  const where = { AND: [getPlanningRunAccessWhere(user), direct] };
  const [total, runs] = await client.$transaction([
    client.planningRun.count({ where }),
    client.planningRun.findMany({
      where,
      select: {
        id: true,
        runId: true,
        planningType: true,
        strategy: true,
        status: true,
        horizonStart: true,
        horizonEnd: true,
        createdAt: true,
        completedAt: true,
        plans: {
          select: {
            planId: true,
            kind: true,
            plannerEngine: true,
            plannerVersion: true,
            status: true,
            solverStatus: true,
            solverVersion: true,
          },
          orderBy: [{ kind: "asc" }, { id: "asc" }],
        },
      },
      orderBy: [
        { [filters.sortBy]: filters.sortOrder },
        { id: filters.sortOrder },
      ],
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
    }),
  ]);

  return {
    items: runs.map((run) => ({
      runId: run.runId,
      planningType: run.planningType,
      strategy: run.strategy,
      status: run.status,
      horizonStart: run.horizonStart,
      horizonEnd: run.horizonEnd,
      plans: {
        baseline: toPlanReference(run.plans.find((plan) => plan.kind === "BASELINE")),
        optimized: toPlanReference(run.plans.find((plan) => plan.kind === "OPTIMIZED")),
      },
      createdAt: run.createdAt,
      completedAt: run.completedAt,
    })),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};
