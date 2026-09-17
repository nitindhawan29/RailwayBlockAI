import { randomUUID } from "node:crypto";
import prisma from "../../config/prisma.js";
import {
  getAccessScope,
  getMaintenanceTaskAccessWhere,
  getResourceAccessWhere,
} from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { validatePlanningRequest } from "./planningContractValidation.js";

const iso = (value) => value?.toISOString() ?? null;
const uniqueBy = (items, key) => [...new Map(items.map((item) => [item[key], item])).values()];

const stationRecord = (station) => ({
  code: station.code,
  name: station.name,
  division: station.division,
  zone: station.zone,
});

const resolveContext = (user, tasks) => {
  const scope = getAccessScope(user);
  const station = tasks[0]?.section?.fromStation;
  const division = scope.unrestricted ? station?.division : scope.division;
  const zone = scope.unrestricted ? station?.zone : scope.zone;

  if (!division || !zone) {
    throw createHttpError(422, "Planning division and zone could not be resolved from the authorized data scope");
  }
  return { division, zone };
};

export const loadPlanningSnapshot = async ({ user, planningStart, planningEnd }) => {
  const tasks = await prisma.maintenanceTask.findMany({
    where: {
      AND: [
        getMaintenanceTaskAccessWhere(user),
        { status: "VALIDATED" },
        { earliestStart: { lt: planningEnd } },
        { latestFinish: { gt: planningStart } },
      ],
    },
    include: {
      asset: true,
      section: { include: { fromStation: true, toStation: true } },
    },
    orderBy: [{ dueDate: "asc" }, { taskId: "asc" }],
  });

  if (!tasks.length) {
    throw createHttpError(409, "No validated maintenance tasks are eligible in this planning window");
  }

  const context = resolveContext(user, tasks);
  const scopedTasks = tasks.filter((task) =>
    task.section.fromStation.division === context.division &&
    task.section.toStation.division === context.division,
  );
  const eligibleTasks = scopedTasks.filter((task) => {
    const start = Math.max(task.earliestStart.getTime(), planningStart.getTime());
    const end = Math.min(task.latestFinish.getTime(), planningEnd.getTime());
    return end - start >= task.requestedDurationMin * 60_000;
  });

  if (!eligibleTasks.length) {
    throw createHttpError(409, "No validated maintenance tasks can fit within this planning window");
  }

  const sections = uniqueBy(eligibleTasks.map((task) => task.section), "id");
  const sectionIds = sections.map((section) => section.id);
  const [trainMovements, freightForecasts, resources, historicalBlocks] = await Promise.all([
    prisma.trainMovement.findMany({
      where: {
        sectionId: { in: sectionIds },
        entryTime: { lt: planningEnd },
        exitTime: { gt: planningStart },
      },
      orderBy: [{ entryTime: "asc" }, { movementId: "asc" }],
    }),
    prisma.freightForecast.findMany({
      where: {
        sectionId: { in: sectionIds },
        entryTime: { lt: planningEnd },
        exitTime: { gt: planningStart },
      },
      orderBy: [{ entryTime: "asc" }, { forecastId: "asc" }],
    }),
    prisma.resource.findMany({
      where: {
        AND: [
          getResourceAccessWhere(user),
          { isActive: true },
          { baseStation: { is: { division: context.division } } },
        ],
      },
      include: {
        baseStation: true,
        currentStation: true,
        availability: {
          where: {
            availableFrom: { lt: planningEnd },
            availableTo: { gt: planningStart },
          },
          orderBy: { availableFrom: "asc" },
        },
      },
      orderBy: { resourceId: "asc" },
    }),
    prisma.historicalBlock.findMany({
      where: {
        sectionId: { in: sectionIds },
        OR: [{ blockDate: null }, { blockDate: { lt: planningStart } }],
      },
      orderBy: [{ blockDate: "desc" }, { blockId: "asc" }],
      take: 500,
    }),
  ]);

  return {
    context,
    tasks: eligibleTasks,
    sections,
    trainMovements,
    freightForecasts,
    resources,
    historicalBlocks,
    planningStart,
    planningEnd,
  };
};

export const buildPlanningRequest = (
  snapshot,
  { requestId = randomUUID(), requestedAt = new Date(), timezone = process.env.PLANNING_TIMEZONE || "Asia/Kolkata" } = {},
) => {
  const {
    context, tasks, sections, trainMovements, freightForecasts, resources,
    historicalBlocks, planningStart, planningEnd,
  } = snapshot;
  const assets = uniqueBy(tasks.map((task) => task.asset), "assetId");
  const stations = uniqueBy([
    ...sections.flatMap((section) => [section.fromStation, section.toStation]),
    ...resources.flatMap((resource) => [resource.baseStation, resource.currentStation].filter(Boolean)),
  ], "code");

  const request = {
    schemaVersion: "1.0",
    requestId,
    requestedAt: iso(requestedAt),
    planningContext: {
      division: context.division,
      zone: context.zone,
      timezone,
      planningWindow: { start: iso(planningStart), end: iso(planningEnd) },
    },
    maintenanceTasks: tasks.map((task) => ({
      taskId: task.taskId,
      assetId: task.asset.assetId,
      sectionId: task.sectionId,
      department: task.department,
      workType: task.workType,
      defectSeverity: task.defectSeverity,
      dueDate: iso(task.dueDate),
      earliestStart: iso(new Date(Math.max(task.earliestStart.getTime(), planningStart.getTime()))),
      latestFinish: iso(new Date(Math.min(task.latestFinish.getTime(), planningEnd.getTime()))),
      requestedDurationMin: task.requestedDurationMin,
      requestedCrewSize: task.requestedCrewSize,
      trafficBlockRequired: task.trafficBlockRequired,
      machineRequired: task.machineRequired,
      disconnectionRequired: task.disconnectionRequired,
      powerBlockRequired: task.powerBlockRequired,
      towerWagonRequired: task.towerWagonRequired,
      remarks: task.remarks,
    })),
    assets: assets.map((asset) => ({
      assetId: asset.assetId,
      department: asset.department,
      assetType: asset.assetType,
      sectionId: asset.sectionId,
      kmFrom: asset.kmFrom,
      kmTo: asset.kmTo,
      condition: asset.condition,
      inspectionScore: asset.inspectionScore,
      lastInspectionAt: iso(asset.lastInspectionAt),
      lastMaintenanceAt: iso(asset.lastMaintenanceAt),
    })),
    stations: stations.map(stationRecord),
    sections: sections.map((section) => ({
      sectionId: section.id,
      externalId: section.externalId,
      name: section.name,
      fromStationCode: section.fromStation.code,
      toStationCode: section.toStation.code,
      distanceKm: section.distanceKm,
    })),
    trainMovements: trainMovements.map((movement) => ({
      movementId: movement.movementId,
      trainId: movement.trainId,
      trainClass: movement.trainClass,
      priorityCategory: movement.priorityCategory,
      sectionId: movement.sectionId,
      direction: movement.direction,
      entryTime: iso(movement.entryTime),
      exitTime: iso(movement.exitTime),
      delayMinutes: movement.delayMinutes,
    })),
    freightForecasts: freightForecasts.map((forecast) => ({
      forecastId: forecast.forecastId,
      trainId: forecast.trainId,
      sectionId: forecast.sectionId,
      direction: forecast.direction,
      entryTime: iso(forecast.entryTime),
      exitTime: iso(forecast.exitTime),
      confidence: forecast.confidence,
      delayMinutes: forecast.delayMinutes,
      forecastGeneratedAt: iso(forecast.forecastGeneratedAt),
    })),
    resources: resources.map((resource) => ({
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      department: resource.department,
      baseStationCode: resource.baseStation?.code ?? null,
      currentStationCode: resource.currentStation?.code ?? null,
      skills: [...new Set(resource.skills.map((skill) => skill.trim()).filter(Boolean))],
      capacity: resource.capacity,
      status: resource.status,
      availability: resource.availability.map((interval) => ({
        availableFrom: iso(interval.availableFrom),
        availableTo: iso(interval.availableTo),
      })),
    })),
    historicalBlocks: historicalBlocks.map((block) => ({
      blockId: block.blockId,
      department: block.department,
      sectionId: block.sectionId,
      requestedDurationMin: block.requestedDurationMin,
      grantedDurationMin: block.grantedDurationMin,
      actualDurationMin: block.actualDurationMin,
      blockOverrun: block.blockOverrun,
      previousConditionPoor: block.previousConditionPoor,
      assetFailedWithin30Days: block.assetFailedWithin30Days,
      trainsAffected: block.trainsAffected,
      blockDate: iso(block.blockDate),
    })),
  };

  return validatePlanningRequest(request);
};
