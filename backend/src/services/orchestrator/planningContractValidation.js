import { createOrchestratorError } from "./orchestratorErrors.js";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const COMPONENTS = new Set(["MODEL_1", "MODEL_2", "MODEL_3", "MODEL_4", "MODEL_5", "MODEL_6", "CP_SAT"]);
const ERROR_CODES = new Set(["INVALID_INPUT", "AUTHENTICATION_FAILED", "MODEL_NOT_READY", "MODEL_EXECUTION_FAILED", "OPTIMIZER_FAILED", "TIMEOUT", "DEPENDENCY_FAILED", "REQUEST_IN_PROGRESS", "REQUEST_ID_CONFLICT", "INTERNAL_ERROR"]);

const fail = (message) => {
  throw createOrchestratorError("INVALID_INPUT", {
    status: 502,
    message: `Invalid ML orchestrator contract: ${message}`,
  });
};
const object = (value, path) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${path} must be an object`);
  return value;
};
const array = (value, path) => {
  if (!Array.isArray(value)) fail(`${path} must be an array`);
  return value;
};
const exactKeys = (value, keys, path) => {
  object(value, path);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(`${path} fields do not match V1`);
  }
};
const text = (value, path, { nullable = false } = {}) => {
  if (nullable && value === null) return value;
  if (typeof value !== "string" || !value.trim()) fail(`${path} must be a non-empty string`);
  return value;
};
const integer = (value, path, { min = 0, nullable = false } = {}) => {
  if (nullable && value === null) return value;
  if (!Number.isSafeInteger(value) || value < min) fail(`${path} must be an integer >= ${min}`);
  return value;
};
const number = (value, path, { min = -Infinity, max = Infinity, nullable = false } = {}) => {
  if (nullable && value === null) return value;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) fail(`${path} is outside its numeric range`);
  return value;
};
const boolean = (value, path) => {
  if (typeof value !== "boolean") fail(`${path} must be boolean`);
};
const timestamp = (value, path) => {
  text(value, path);
  const time = Date.parse(value);
  if (!Number.isFinite(time) || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) fail(`${path} must be RFC3339 with timezone`);
  return time;
};
const uuid = (value, path, { nullable = false } = {}) => {
  if (nullable && value === null) return;
  if (typeof value !== "string" || !UUID_V4.test(value)) fail(`${path} must be a UUID v4`);
};
const unique = (values, path) => {
  if (new Set(values).size !== values.length) fail(`${path} must contain unique values`);
};

const validatePlanningWindow = (window, path) => {
  exactKeys(window, ["start", "end"], path);
  if (timestamp(window.start, `${path}.start`) >= timestamp(window.end, `${path}.end`)) fail(`${path} start must precede end`);
};

export const validatePlanningRequest = (request) => {
  exactKeys(request, ["schemaVersion", "requestId", "requestedAt", "planningContext", "maintenanceTasks", "assets", "stations", "sections", "trainMovements", "freightForecasts", "resources", "historicalBlocks"], "request");
  if (request.schemaVersion !== "1.0") fail("request.schemaVersion must equal 1.0");
  uuid(request.requestId, "request.requestId");
  timestamp(request.requestedAt, "request.requestedAt");
  exactKeys(request.planningContext, ["division", "zone", "timezone", "planningWindow"], "request.planningContext");
  text(request.planningContext.division, "request.planningContext.division");
  text(request.planningContext.zone, "request.planningContext.zone");
  text(request.planningContext.timezone, "request.planningContext.timezone");
  validatePlanningWindow(request.planningContext.planningWindow, "request.planningContext.planningWindow");

  const tasks = array(request.maintenanceTasks, "request.maintenanceTasks");
  if (!tasks.length) fail("request.maintenanceTasks must not be empty");
  const taskIds = tasks.map((task, index) => {
    const path = `request.maintenanceTasks[${index}]`;
    exactKeys(task, ["taskId", "assetId", "sectionId", "department", "workType", "defectSeverity", "dueDate", "earliestStart", "latestFinish", "requestedDurationMin", "requestedCrewSize", "trafficBlockRequired", "machineRequired", "disconnectionRequired", "powerBlockRequired", "towerWagonRequired", "remarks"], path);
    text(task.taskId, `${path}.taskId`); text(task.assetId, `${path}.assetId`); integer(task.sectionId, `${path}.sectionId`, { min: 1 });
    if (!["ENGINEERING", "ST", "TRD"].includes(task.department)) fail(`${path}.department is invalid`);
    text(task.workType, `${path}.workType`);
    if (!["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(task.defectSeverity)) fail(`${path}.defectSeverity is invalid`);
    timestamp(task.dueDate, `${path}.dueDate`);
    const start = timestamp(task.earliestStart, `${path}.earliestStart`);
    const end = timestamp(task.latestFinish, `${path}.latestFinish`);
    integer(task.requestedDurationMin, `${path}.requestedDurationMin`, { min: 1 });
    if (end - start < task.requestedDurationMin * 60_000) fail(`${path} window is shorter than requested duration`);
    integer(task.requestedCrewSize, `${path}.requestedCrewSize`, { min: 1, nullable: true });
    boolean(task.trafficBlockRequired, `${path}.trafficBlockRequired`); text(task.machineRequired, `${path}.machineRequired`, { nullable: true });
    boolean(task.disconnectionRequired, `${path}.disconnectionRequired`); boolean(task.powerBlockRequired, `${path}.powerBlockRequired`); boolean(task.towerWagonRequired, `${path}.towerWagonRequired`);
    if (task.remarks !== null && typeof task.remarks !== "string") fail(`${path}.remarks must be string or null`);
    return task.taskId;
  });
  unique(taskIds, "request maintenance task IDs");

  const assets = array(request.assets, "request.assets");
  const assetIds = assets.map((asset, index) => {
    const path = `request.assets[${index}]`;
    exactKeys(asset, ["assetId", "department", "assetType", "sectionId", "kmFrom", "kmTo", "condition", "inspectionScore", "lastInspectionAt", "lastMaintenanceAt"], path);
    text(asset.assetId, `${path}.assetId`); text(asset.assetType, `${path}.assetType`); integer(asset.sectionId, `${path}.sectionId`, { min: 1 });
    if (!["ENGINEERING", "ST", "TRD"].includes(asset.department)) fail(`${path}.department is invalid`);
    number(asset.kmFrom, `${path}.kmFrom`, { min: 0, nullable: true }); number(asset.kmTo, `${path}.kmTo`, { min: 0, nullable: true });
    if (asset.condition !== null && !["GOOD", "FAIR", "POOR", "CRITICAL"].includes(asset.condition)) fail(`${path}.condition is invalid`);
    number(asset.inspectionScore, `${path}.inspectionScore`, { min: 0, max: 100, nullable: true });
    if (asset.lastInspectionAt !== null) timestamp(asset.lastInspectionAt, `${path}.lastInspectionAt`);
    if (asset.lastMaintenanceAt !== null) timestamp(asset.lastMaintenanceAt, `${path}.lastMaintenanceAt`);
    return asset.assetId;
  });
  unique(assetIds, "request asset IDs");

  const stations = array(request.stations, "request.stations");
  const stationCodes = stations.map((station, index) => {
    const path = `request.stations[${index}]`;
    exactKeys(station, ["code", "name", "division", "zone"], path);
    text(station.code, `${path}.code`); text(station.name, `${path}.name`);
    if (station.division !== null) text(station.division, `${path}.division`);
    if (station.zone !== null) text(station.zone, `${path}.zone`);
    return station.code;
  });
  unique(stationCodes, "request station codes");

  const sections = array(request.sections, "request.sections");
  const sectionIds = sections.map((section, index) => {
    const path = `request.sections[${index}]`;
    exactKeys(section, ["sectionId", "externalId", "name", "fromStationCode", "toStationCode", "distanceKm"], path);
    integer(section.sectionId, `${path}.sectionId`, { min: 1 }); if (section.externalId !== null) text(section.externalId, `${path}.externalId`);
    text(section.name, `${path}.name`); text(section.fromStationCode, `${path}.fromStationCode`); text(section.toStationCode, `${path}.toStationCode`); number(section.distanceKm, `${path}.distanceKm`, { min: Number.MIN_VALUE });
    if (!stationCodes.includes(section.fromStationCode) || !stationCodes.includes(section.toStationCode)) fail(`${path} references an unknown station`);
    return section.sectionId;
  });
  unique(sectionIds, "request section IDs");

  for (const task of tasks) {
    if (!assetIds.includes(task.assetId) || !sectionIds.includes(task.sectionId)) fail(`task ${task.taskId} has an unknown asset or section reference`);
  }

  const validateTraffic = (records, kind) => array(records, `request.${kind}`).map((record, index) => {
    const path = `request.${kind}[${index}]`;
    const freight = kind === "freightForecasts";
    exactKeys(record, freight ? ["forecastId", "trainId", "sectionId", "direction", "entryTime", "exitTime", "confidence", "delayMinutes", "forecastGeneratedAt"] : ["movementId", "trainId", "trainClass", "priorityCategory", "sectionId", "direction", "entryTime", "exitTime", "delayMinutes"], path);
    const id = freight ? record.forecastId : record.movementId; text(id, `${path}.id`); text(record.trainId, `${path}.trainId`); integer(record.sectionId, `${path}.sectionId`, { min: 1 });
    if (!sectionIds.includes(record.sectionId)) fail(`${path} references an unknown section`);
    if (record.direction !== null && !["UP", "DN"].includes(record.direction)) fail(`${path}.direction is invalid`);
    if (timestamp(record.entryTime, `${path}.entryTime`) >= timestamp(record.exitTime, `${path}.exitTime`)) fail(`${path} interval is invalid`);
    integer(record.delayMinutes, `${path}.delayMinutes`);
    if (freight) { number(record.confidence, `${path}.confidence`, { min: 0, max: 1, nullable: true }); timestamp(record.forecastGeneratedAt, `${path}.forecastGeneratedAt`); }
    else { text(record.trainClass, `${path}.trainClass`); if (record.priorityCategory !== null) text(record.priorityCategory, `${path}.priorityCategory`); }
    return id;
  });
  unique(validateTraffic(request.trainMovements, "trainMovements"), "movement IDs");
  unique(validateTraffic(request.freightForecasts, "freightForecasts"), "forecast IDs");

  const resources = array(request.resources, "request.resources");
  const resourceIds = resources.map((resource, index) => {
    const path = `request.resources[${index}]`;
    exactKeys(resource, ["resourceId", "resourceType", "department", "baseStationCode", "currentStationCode", "skills", "capacity", "status", "availability"], path);
    text(resource.resourceId, `${path}.resourceId`);
    if (!["MAINTENANCE_CREW", "TAMPING_MACHINE", "BCM", "TOWER_WAGON"].includes(resource.resourceType)) fail(`${path}.resourceType is invalid`);
    if (resource.department !== null && !["ENGINEERING", "ST", "TRD"].includes(resource.department)) fail(`${path}.department is invalid`);
    text(resource.baseStationCode, `${path}.baseStationCode`); if (resource.currentStationCode !== null) text(resource.currentStationCode, `${path}.currentStationCode`);
    const skills = array(resource.skills, `${path}.skills`); skills.forEach((skill, skillIndex) => text(skill, `${path}.skills[${skillIndex}]`)); unique(skills, `${path}.skills`);
    integer(resource.capacity, `${path}.capacity`, { min: 1 });
    if (!["AVAILABLE", "IN_USE", "UNDER_MAINTENANCE", "OUT_OF_SERVICE"].includes(resource.status)) fail(`${path}.status is invalid`);
    array(resource.availability, `${path}.availability`).forEach((interval, intervalIndex) => {
      const intervalPath = `${path}.availability[${intervalIndex}]`;
      exactKeys(interval, ["availableFrom", "availableTo"], intervalPath);
      validatePlanningWindow({ start: interval.availableFrom, end: interval.availableTo }, intervalPath);
    });
    return resource.resourceId;
  });
  unique(resourceIds, "request resource IDs");

  const historicalIds = array(request.historicalBlocks, "request.historicalBlocks").map((block, index) => {
    const path = `request.historicalBlocks[${index}]`;
    exactKeys(block, ["blockId", "department", "sectionId", "requestedDurationMin", "grantedDurationMin", "actualDurationMin", "blockOverrun", "previousConditionPoor", "assetFailedWithin30Days", "trainsAffected", "blockDate"], path);
    text(block.blockId, `${path}.blockId`);
    if (!["ENGINEERING", "ST", "TRD"].includes(block.department)) fail(`${path}.department is invalid`);
    integer(block.sectionId, `${path}.sectionId`, { min: 1 });
    if (!sectionIds.includes(block.sectionId)) fail(`${path} references an unknown section`);
    integer(block.requestedDurationMin, `${path}.requestedDurationMin`); integer(block.grantedDurationMin, `${path}.grantedDurationMin`, { nullable: true }); integer(block.actualDurationMin, `${path}.actualDurationMin`, { nullable: true });
    boolean(block.blockOverrun, `${path}.blockOverrun`); boolean(block.previousConditionPoor, `${path}.previousConditionPoor`); boolean(block.assetFailedWithin30Days, `${path}.assetFailedWithin30Days`); integer(block.trainsAffected, `${path}.trainsAffected`); if (block.blockDate !== null) timestamp(block.blockDate, `${path}.blockDate`);
    return block.blockId;
  });
  unique(historicalIds, "historical block IDs");
  return request;
};

export const validatePlanningResponse = (response, request) => {
  exactKeys(response, ["schemaVersion", "requestId", "status", "generatedAt", "planId", "summary", "recommendedBlocks", "unscheduledTasks", "kpis", "optimizer", "components", "warnings", "metadata"], "response");
  if (response.schemaVersion !== "1.0") fail("response.schemaVersion must equal 1.0");
  uuid(response.requestId, "response.requestId");
  if (response.requestId !== request.requestId) fail("response.requestId does not match request");
  if (!["SUCCESS", "NO_FEASIBLE_SOLUTION"].includes(response.status)) fail("response.status is invalid");
  timestamp(response.generatedAt, "response.generatedAt"); uuid(response.planId, "response.planId", { nullable: true });

  exactKeys(response.summary, ["planningWindow", "totalMaintenanceTasks", "scheduledMaintenanceTasks", "unscheduledMaintenanceTasks", "recommendedBlockCount", "totalBlockMinutes"], "response.summary");
  validatePlanningWindow(response.summary.planningWindow, "response.summary.planningWindow");
  if (response.summary.planningWindow.start !== request.planningContext.planningWindow.start || response.summary.planningWindow.end !== request.planningContext.planningWindow.end) fail("response planning window differs from request");
  for (const key of ["totalMaintenanceTasks", "scheduledMaintenanceTasks", "unscheduledMaintenanceTasks", "recommendedBlockCount", "totalBlockMinutes"]) integer(response.summary[key], `response.summary.${key}`);

  const inputTasks = new Map(request.maintenanceTasks.map((task) => [task.taskId, task]));
  const inputResources = new Map(request.resources.map((resource) => [resource.resourceId, resource]));
  const sectionIds = new Set(request.sections.map((section) => section.sectionId));
  const movementIds = new Set(request.trainMovements.map((item) => item.movementId));
  const forecastIds = new Set(request.freightForecasts.map((item) => item.forecastId));
  const scheduled = [];
  const blocks = array(response.recommendedBlocks, "response.recommendedBlocks");
  unique(blocks.map((block) => block.blockId), "response block IDs");
  let totalMinutes = 0;
  let assignmentCount = 0;
  const affectedMovements = new Set();
  const affectedForecasts = new Set();
  let estimatedDelayMinutes = 0;
  blocks.forEach((block, index) => {
    const path = `response.recommendedBlocks[${index}]`;
    exactKeys(block, ["blockId", "sectionId", "startTime", "endTime", "durationMin", "maintenanceTaskIds", "resourceAssignments", "requirements", "affectedTraffic"], path);
    uuid(block.blockId, `${path}.blockId`); if (!sectionIds.has(block.sectionId)) fail(`${path}.sectionId is not in the request`);
    const start = timestamp(block.startTime, `${path}.startTime`); const end = timestamp(block.endTime, `${path}.endTime`);
    integer(block.durationMin, `${path}.durationMin`, { min: 1 }); if ((end - start) / 60_000 !== block.durationMin) fail(`${path}.durationMin is inconsistent`);
    if (start < Date.parse(request.planningContext.planningWindow.start) || end > Date.parse(request.planningContext.planningWindow.end)) fail(`${path} is outside the planning window`);
    const blockTaskIds = array(block.maintenanceTaskIds, `${path}.maintenanceTaskIds`); if (!blockTaskIds.length) fail(`${path}.maintenanceTaskIds must not be empty`); unique(blockTaskIds, `${path}.maintenanceTaskIds`);
    blockTaskIds.forEach((taskId) => {
      const task = inputTasks.get(taskId);
      if (!task) fail(`${path} references an unknown task`);
      if (task.sectionId !== block.sectionId) fail(`${path} section differs from task ${taskId}`);
      if (start < Date.parse(task.earliestStart) || end > Date.parse(task.latestFinish)) {
        console.error("Window mismatch:", { start, earliestStart: Date.parse(task.earliestStart), end, latestFinish: Date.parse(task.latestFinish) });
        fail(`${path} is outside task ${taskId}'s scheduling window`);
      }
      scheduled.push(taskId);
    });
    const assignments = array(block.resourceAssignments, `${path}.resourceAssignments`);
    unique(assignments.map((assignment) => `${assignment.resourceId}|${assignment.role}`), `${path}.resourceAssignments`);
    assignments.forEach((assignment, assignmentIndex) => {
      const assignmentPath = `${path}.resourceAssignments[${assignmentIndex}]`;
      exactKeys(assignment, ["resourceId", "role", "units"], assignmentPath);
      if (!inputResources.has(assignment.resourceId)) fail(`${assignmentPath} references an unknown resource`);
      if (!["CREW", "MACHINE", "TOWER_WAGON"].includes(assignment.role)) fail(`${assignmentPath}.role is invalid`);
      integer(assignment.units, `${assignmentPath}.units`, { min: 1 });
      const resource = inputResources.get(assignment.resourceId);
      if (assignment.units > resource.capacity) fail(`${assignmentPath}.units exceeds resource capacity`);
      if (assignment.role === "CREW" && resource.resourceType !== "MAINTENANCE_CREW") fail(`${assignmentPath} has an invalid crew resource`);
      if (assignment.role === "MACHINE" && !["TAMPING_MACHINE", "BCM"].includes(resource.resourceType)) fail(`${assignmentPath} has an invalid machine resource`);
      if (assignment.role === "TOWER_WAGON" && resource.resourceType !== "TOWER_WAGON") fail(`${assignmentPath} has an invalid tower-wagon resource`);
    });
    for (const taskId of blockTaskIds) {
      const task = inputTasks.get(taskId);
      if (task.requestedCrewSize) {
        const validCrew = assignments.some((assignment) => {
          const resource = inputResources.get(assignment.resourceId);
          return assignment.role === "CREW" && assignment.units >= task.requestedCrewSize && resource.resourceType === "MAINTENANCE_CREW" && (resource.department === null || resource.department === task.department) && resource.capacity >= assignment.units;
        });
        if (!validCrew) fail(`${path} lacks required crew assignment for ${taskId}`);
      }
      if (task.machineRequired && !assignments.some((assignment) => assignment.role === "MACHINE" && inputResources.get(assignment.resourceId).resourceType === task.machineRequired)) fail(`${path} lacks required machine assignment for ${taskId}`);
      if (task.towerWagonRequired && !assignments.some((assignment) => assignment.role === "TOWER_WAGON" && inputResources.get(assignment.resourceId).resourceType === "TOWER_WAGON")) fail(`${path} lacks required tower wagon assignment for ${taskId}`);
    }
    exactKeys(block.requirements, ["trafficBlockRequired", "disconnectionRequired", "powerBlockRequired"], `${path}.requirements`); Object.values(block.requirements).forEach((value) => boolean(value, `${path}.requirements`));
    for (const [field, expected] of [
      ["trafficBlockRequired", blockTaskIds.some((taskId) => inputTasks.get(taskId).trafficBlockRequired)],
      ["disconnectionRequired", blockTaskIds.some((taskId) => inputTasks.get(taskId).disconnectionRequired)],
      ["powerBlockRequired", blockTaskIds.some((taskId) => inputTasks.get(taskId).powerBlockRequired)],
    ]) {
      if (block.requirements[field] !== expected) fail(`${path}.requirements.${field} does not reconcile with tasks`);
    }
    exactKeys(block.affectedTraffic, ["trainMovementIds", "freightForecastIds", "estimatedDelayMinutes"], `${path}.affectedTraffic`);
    const blockMovements = array(block.affectedTraffic.trainMovementIds, `${path}.affectedTraffic.trainMovementIds`); unique(blockMovements, `${path}.affectedTraffic.trainMovementIds`); blockMovements.forEach((id) => { if (!movementIds.has(id) || request.trainMovements.find((item) => item.movementId === id).sectionId !== block.sectionId) fail(`${path} references an invalid train movement`); affectedMovements.add(id); });
    const blockForecasts = array(block.affectedTraffic.freightForecastIds, `${path}.affectedTraffic.freightForecastIds`); unique(blockForecasts, `${path}.affectedTraffic.freightForecastIds`); blockForecasts.forEach((id) => { if (!forecastIds.has(id) || request.freightForecasts.find((item) => item.forecastId === id).sectionId !== block.sectionId) fail(`${path} references an invalid freight forecast`); affectedForecasts.add(id); });
    integer(block.affectedTraffic.estimatedDelayMinutes, `${path}.affectedTraffic.estimatedDelayMinutes`);
    totalMinutes += block.durationMin; assignmentCount += assignments.length; estimatedDelayMinutes += block.affectedTraffic.estimatedDelayMinutes;
  });
  unique(scheduled, "scheduled task IDs");

  const unscheduled = array(response.unscheduledTasks, "response.unscheduledTasks").map((item, index) => {
    const path = `response.unscheduledTasks[${index}]`;
    exactKeys(item, ["maintenanceTaskId", "reasonCode", "message"], path);
    if (!inputTasks.has(item.maintenanceTaskId)) fail(`${path} references an unknown task`);
    if (!["NO_WINDOW", "RESOURCE_UNAVAILABLE", "TRAFFIC_CONFLICT", "DEPENDENCY_CONFLICT", "CONSTRAINT_CONFLICT"].includes(item.reasonCode)) fail(`${path}.reasonCode is invalid`);
    text(item.message, `${path}.message`); return item.maintenanceTaskId;
  });
  unique(unscheduled, "unscheduled task IDs");
  if (scheduled.some((taskId) => unscheduled.includes(taskId))) fail("a task is both scheduled and unscheduled");
  if (scheduled.length + unscheduled.length !== inputTasks.size || [...inputTasks.keys()].some((taskId) => !scheduled.includes(taskId) && !unscheduled.includes(taskId))) fail("scheduled and unscheduled tasks do not reconcile with input");
  if (response.summary.totalMaintenanceTasks !== inputTasks.size || response.summary.scheduledMaintenanceTasks !== scheduled.length || response.summary.unscheduledMaintenanceTasks !== unscheduled.length || response.summary.recommendedBlockCount !== blocks.length || response.summary.totalBlockMinutes !== totalMinutes) fail("response summary counts do not reconcile");

  exactKeys(response.kpis, ["taskCoveragePct", "totalBlockMinutes", "resourceAssignments", "affectedTrainCount", "affectedFreightCount", "estimatedDelayMinutes"], "response.kpis");
  number(response.kpis.taskCoveragePct, "response.kpis.taskCoveragePct", { min: 0, max: 100 });
  if (response.kpis.totalBlockMinutes !== totalMinutes || response.kpis.resourceAssignments !== assignmentCount || response.kpis.affectedTrainCount !== affectedMovements.size || response.kpis.affectedFreightCount !== affectedForecasts.size || response.kpis.estimatedDelayMinutes !== estimatedDelayMinutes) fail("response KPIs do not reconcile");
  const expectedCoverage = inputTasks.size ? Math.round((scheduled.length / inputTasks.size) * 10_000) / 100 : 0;
  if (Math.abs(response.kpis.taskCoveragePct - expectedCoverage) > 0.01) fail("response task coverage does not reconcile");

  exactKeys(response.optimizer, ["solver", "status", "solveDurationMs", "objectiveValue", "bestBound", "gapPercent"], "response.optimizer");
  if (response.optimizer.solver !== "CP-SAT" || !["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"].includes(response.optimizer.status)) fail("response.optimizer is invalid");
  integer(response.optimizer.solveDurationMs, "response.optimizer.solveDurationMs"); number(response.optimizer.objectiveValue, "response.optimizer.objectiveValue", { nullable: true }); number(response.optimizer.bestBound, "response.optimizer.bestBound", { nullable: true }); number(response.optimizer.gapPercent, "response.optimizer.gapPercent", { min: 0, max: 100, nullable: true });

  const componentNames = array(response.components, "response.components").map((component, index) => {
    const path = `response.components[${index}]`; exactKeys(component, ["name", "status", "durationMs", "version"], path);
    if (!COMPONENTS.has(component.name) || component.status !== "SUCCEEDED") fail(`${path} is invalid`); integer(component.durationMs, `${path}.durationMs`); if (component.version !== null) text(component.version, `${path}.version`); return component.name;
  });
  unique(componentNames, "response component names"); if (componentNames.length !== COMPONENTS.size) fail("response must contain all seven pipeline components");
  array(response.warnings, "response.warnings").forEach((warning, index) => {
    const path = `response.warnings[${index}]`; exactKeys(warning, ["code", "message", "component", "entityRefs"], path);
    if (!["DATA_QUALITY", "RESOURCE_SHORTAGE", "TRAFFIC_CONFLICT", "FALLBACK_USED"].includes(warning.code)) fail(`${path}.code is invalid`); text(warning.message, `${path}.message`); if (warning.component !== null && !COMPONENTS.has(warning.component) && warning.component !== "ORCHESTRATOR") fail(`${path}.component is invalid`); array(warning.entityRefs, `${path}.entityRefs`).forEach((ref) => text(ref, `${path}.entityRefs`));
  });
  exactKeys(response.metadata, ["orchestratorVersion", "inputDigestSha256", "attempt"], "response.metadata"); text(response.metadata.orchestratorVersion, "response.metadata.orchestratorVersion"); if (!SHA256.test(response.metadata.inputDigestSha256)) fail("response.metadata.inputDigestSha256 is invalid"); integer(response.metadata.attempt, "response.metadata.attempt", { min: 1 });

  if (response.status === "SUCCESS") {
    if (response.planId === null || !blocks.length || !scheduled.length || !["OPTIMAL", "FEASIBLE"].includes(response.optimizer.status)) fail("SUCCESS response is structurally inconsistent");
  } else if (response.planId !== null || blocks.length || scheduled.length || unscheduled.length !== inputTasks.size || response.optimizer.status !== "INFEASIBLE") {
    fail("NO_FEASIBLE_SOLUTION response is structurally inconsistent");
  }
  return response;
};

export const validateOrchestratorHealth = (body) => {
  exactKeys(body, ["schemaVersion", "service", "status", "checkedAt", "components"], "health");
  if (body.schemaVersion !== "1.0" || body.service !== "railway-ml-orchestrator") fail("health identity is invalid");
  if (!["READY", "DEGRADED", "NOT_READY"].includes(body.status)) fail("health status is invalid"); timestamp(body.checkedAt, "health.checkedAt");
  const expected = new Set(["ORCHESTRATOR", ...COMPONENTS]);
  const names = array(body.components, "health.components").map((component, index) => {
    const path = `health.components[${index}]`; exactKeys(component, ["name", "status", "version"], path);
    if (!expected.has(component.name) || !["READY", "DEGRADED", "NOT_READY"].includes(component.status)) fail(`${path} is invalid`); text(component.version, `${path}.version`); return component.name;
  });
  unique(names, "health component names"); if (names.length !== expected.size) fail("health must report all eight components");
  return body;
};

export const validateErrorEnvelope = (body) => {
  exactKeys(body, ["schemaVersion", "requestId", "status", "generatedAt", "error"], "error response");
  if (body.schemaVersion !== "1.0" || body.status !== "ERROR") fail("error response identity is invalid");
  if (body.requestId !== null) uuid(body.requestId, "error response.requestId"); timestamp(body.generatedAt, "error response.generatedAt");
  exactKeys(body.error, ["code", "message", "component", "retryable", "details"], "error response.error");
  if (!ERROR_CODES.has(body.error.code)) fail("error response.error.code is invalid"); text(body.error.message, "error response.error.message"); text(body.error.component, "error response.error.component"); boolean(body.error.retryable, "error response.error.retryable");
  array(body.error.details, "error response.error.details").forEach((detail, index) => { exactKeys(detail, ["path", "issue", "rejectedValue"], `error detail ${index}`); text(detail.path, `error detail ${index}.path`); text(detail.issue, `error detail ${index}.issue`); if (detail.rejectedValue !== null && typeof detail.rejectedValue !== "string") fail(`error detail ${index}.rejectedValue is invalid`); });
  return body;
};
