import { createAiError } from "../ai/aiErrors.js";
import { FASTAPI_HISTORICAL_PRODUCTIVITY_DEFAULT } from "../history/maintenanceHistoryFeatureService.js";

export const BLOCK_MODEL_CONTRACT = Object.freeze({
  dependency: "INDEPENDENT",
  timezone: "Asia/Kolkata",
  defaults: Object.freeze({
    previousConditionPoor: 0,
    crewSize: 10,
    historicalProductivity: FASTAPI_HISTORICAL_PRODUCTIVITY_DEFAULT,
    lineType: "Double",
    electrified: "Yes",
  }),
});

const departmentValues = {
  ENGINEERING: "Engineering",
  ST: "S&T",
  TRD: "TRD",
};

const missingFeature = (fieldName) =>
  createAiError("AI_FEATURE_MISSING", {
    message: `${fieldName} is unavailable`,
  });

const mapDepartment = (department) => {
  const mapped = departmentValues[department];
  if (!mapped) throw missingFeature("department");
  return mapped;
};

const indiaHour = (date) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw missingFeature("timeOfDay");
  }
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: BLOCK_MODEL_CONTRACT.timezone,
    hour: "numeric",
    hourCycle: "h23",
  }).format(date);
  const parsed = Number(hour);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 23) {
    throw missingFeature("timeOfDay");
  }
  return parsed;
};

const crewSize = (value) => {
  if (value === null || value === undefined) {
    return BLOCK_MODEL_CONTRACT.defaults.crewSize;
  }
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw missingFeature("crewSize");
  }
  return value;
};

export const buildBlockModelFeatures = ({
  tasks,
  section,
  candidateWindow,
  historicalProductivity,
  historicalProductivitySource,
  historicalBlockId,
}) => {
  if (!Array.isArray(tasks) || tasks.length !== 1) {
    throw missingFeature("singleTaskModelContext");
  }
  const task = tasks[0];
  if (!task.asset) throw missingFeature("maintenanceTaskAsset");
  if (!Number.isSafeInteger(task.requestedDurationMin) || task.requestedDurationMin <= 0) {
    throw missingFeature("requestedDurationMin");
  }
  if (!Number.isFinite(section?.distanceKm) || section.distanceKm <= 0) {
    throw missingFeature("lengthKm");
  }
  if (!Number.isFinite(historicalProductivity)) {
    throw missingFeature("historicalProductivity");
  }

  const features = {
    department: mapDepartment(task.department),
    requestedDurationMin: task.requestedDurationMin,
    previousConditionPoor:
      task.asset.condition === null || task.asset.condition === undefined
        ? BLOCK_MODEL_CONTRACT.defaults.previousConditionPoor
        : ["POOR", "CRITICAL"].includes(task.asset.condition)
          ? 1
          : 0,
    crewSize: crewSize(task.requestedCrewSize),
    numberOfTasks: tasks.length,
    timeOfDay: indiaHour(candidateWindow.startTime),
    historicalProductivity,
    lengthKm: section.distanceKm,
    lineType: BLOCK_MODEL_CONTRACT.defaults.lineType,
    electrified: BLOCK_MODEL_CONTRACT.defaults.electrified,
  };

  return {
    requestedDurationMin: task.requestedDurationMin,
    duration: { ...features },
    overrun: { ...features },
    featureSources: {
      department: "MAINTENANCE_TASK",
      requestedDurationMin: "MAINTENANCE_TASK",
      previousConditionPoor:
        task.asset.condition === null || task.asset.condition === undefined
          ? "FASTAPI_CONTRACT_DEFAULT"
          : "ASSET_CONDITION_POOR_OR_CRITICAL",
      crewSize:
        task.requestedCrewSize === null || task.requestedCrewSize === undefined
          ? "FASTAPI_CONTRACT_DEFAULT"
          : "MAINTENANCE_TASK",
      numberOfTasks: "TASK_IDS_COUNT",
      timeOfDay: `CANDIDATE_START_${BLOCK_MODEL_CONTRACT.timezone}`,
      historicalProductivity: historicalProductivitySource,
      historicalBlockId,
      lengthKm: "SECTION_DISTANCE_KM",
      lineType: "FASTAPI_CONTRACT_DEFAULT_SECTION_FIELD_UNAVAILABLE",
      electrified: "FASTAPI_CONTRACT_DEFAULT_SECTION_FIELD_UNAVAILABLE",
    },
  };
};
