import prisma from "../../config/prisma.js";
import { createAiError } from "./aiErrors.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_DAYS = 365.25;

const departmentValues = {
  ENGINEERING: "Engineering",
  ST: "S&T",
  TRD: "TRD",
};

export const predictionTaskInclude = {
  asset: true,
  section: {
    include: {
      fromStation: true,
      toStation: true,
    },
  },
};

export const getPredictionTask = (id) =>
  prisma.maintenanceTask.findUnique({
    where: { id },
    include: predictionTaskInclude,
  });

const missingFeature = (fieldName) =>
  createAiError("AI_FEATURE_MISSING", {
    message: `${fieldName} is unavailable`,
  });

const requiredDate = (value, fieldName, referenceDate) => {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw missingFeature(fieldName);
  }

  const elapsedMs = referenceDate.getTime() - value.getTime();
  if (elapsedMs < 0) {
    throw missingFeature(fieldName);
  }

  return elapsedMs;
};

const mapDepartment = (department) => {
  const mapped = departmentValues[department];
  if (!mapped) throw missingFeature("department");
  return mapped;
};

const requiredText = (value, fieldName) => {
  if (typeof value !== "string" || !value.trim()) {
    throw missingFeature(fieldName);
  }
  return value.trim();
};

const daysSince = (value, fieldName, referenceDate) =>
  Math.floor(requiredDate(value, fieldName, referenceDate) / DAY_MS);

const assetAgeYears = (commissionedAt, referenceDate) =>
  Number(
    (
      requiredDate(commissionedAt, "assetAge", referenceDate) /
      DAY_MS /
      YEAR_DAYS
    ).toFixed(4),
  );

const overdueDays = (dueDate, referenceDate) => {
  if (!(dueDate instanceof Date) || Number.isNaN(dueDate.getTime())) {
    throw missingFeature("overdueDays");
  }

  return dueDate < referenceDate
    ? Math.ceil((referenceDate.getTime() - dueDate.getTime()) / DAY_MS)
    : 0;
};

const assertRelations = (task) => {
  if (!task?.asset || !task?.section) {
    throw missingFeature("maintenanceTaskRelations");
  }
};

export const buildFailureRiskPayload = (
  task,
  { referenceDate = new Date() } = {},
) => {
  assertRelations(task);

  const department = mapDepartment(task.department);
  const defectSeverity = requiredText(
    task.defectSeverity,
    "defectSeverity",
  );
  const lastMaintenanceDays = daysSince(
    task.asset.lastMaintenanceAt,
    "daysSinceLastMaintenance",
    referenceDate,
  );

  return {
    department,
    defectSeverity,
    assetAge: assetAgeYears(task.asset.commissionedAt, referenceDate),
    daysSinceLastMaintenance: lastMaintenanceDays,
    ...(typeof task.asset.inspectionScore === "number" &&
      Number.isFinite(task.asset.inspectionScore) && {
        inspectionScore: task.asset.inspectionScore,
      }),
  };
};

export const buildPriorityPayload = (
  task,
  { referenceDate = new Date() } = {},
) => {
  assertRelations(task);

  const priority = {
    department: mapDepartment(task.department),
    workType: requiredText(task.workType, "workType"),
    defectSeverity: requiredText(task.defectSeverity, "defectSeverity"),
    overdueDays: overdueDays(task.dueDate, referenceDate),
    lengthKm: task.section.distanceKm,
    towerWagonRequired: task.towerWagonRequired ? 1 : 0,
    ...(task.asset.lastMaintenanceAt instanceof Date && {
      daysSinceLastMaintenance: daysSince(
        task.asset.lastMaintenanceAt,
        "daysSinceLastMaintenance",
        referenceDate,
      ),
    }),
  };

  if (!Number.isFinite(priority.lengthKm) || priority.lengthKm < 0) {
    throw missingFeature("lengthKm");
  }

  return priority;
};

export const buildMaintenanceModelPayloads = (task, options) => {
  const failureRisk = buildFailureRiskPayload(task, options);
  const priority = buildPriorityPayload(task, options);
  return { failureRisk, priority };
};
