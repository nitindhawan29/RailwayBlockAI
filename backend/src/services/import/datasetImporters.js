import crypto from "node:crypto";
import {
  DEPARTMENT_ALIASES,
  DEFECT_SEVERITY_ALIASES,
  DIRECTION_ALIASES,
  ImportRowError,
  RESOURCE_STATUS_ALIASES,
  RESOURCE_TYPE_ALIASES,
  enumValue,
  normalizeSkills,
  optionalString,
  parseBooleanValue,
  parseDateValue,
  parseDateTimeValue,
  parseFloatValue,
  parseInteger,
  parseTimeRangeValue,
  parseTimeValue,
  requiredString,
} from "./importUtils.js";

const positiveInteger = (value, fieldName) => {
  const parsed = parseInteger(value, fieldName);
  if (parsed <= 0) {
    throw new ImportRowError("VALUE_OUT_OF_RANGE", `${fieldName} must be greater than zero`);
  }
  return parsed;
};

const nonNegativeInteger = (value, fieldName, options) => {
  const parsed = parseInteger(value, fieldName, options);
  if (parsed !== null && parsed < 0) {
    throw new ImportRowError("VALUE_OUT_OF_RANGE", `${fieldName} cannot be negative`);
  }
  return parsed;
};

const positiveFloat = (value, fieldName) => {
  const parsed = parseFloatValue(value, fieldName);
  if (parsed <= 0) {
    throw new ImportRowError("VALUE_OUT_OF_RANGE", `${fieldName} must be greater than zero`);
  }
  return parsed;
};

const utcDate = (dateText) => new Date(`${dateText}T00:00:00.000Z`);

const lookup = (map, key, code, entity) => {
  const normalized = requiredString(key, entity).toUpperCase();
  const value = map.get(normalized);
  if (!value) {
    throw new ImportRowError(code, `${entity} not found: ${String(key).trim()}`);
  }
  return value;
};

const stableId = (prefix, parts) => {
  const digest = crypto.createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 24);
  return `IMP_${prefix}_${digest}`;
};

const upsertResult = (existed) => (existed ? "updated" : "inserted");

const enumerateDates = (operatingDays, context, specificDate) => {
  const normalized = requiredString(operatingDays, "operating_days").toUpperCase();
  if (!context.horizonStart || !context.horizonEnd) {
    throw new ImportRowError(
      "IMPORT_HORIZON_REQUIRED",
      "Time-of-day traffic rows require --horizon-start and --horizon-end",
    );
  }
  const allowedDays = {
    DAILY: new Set([0, 1, 2, 3, 4, 5, 6]),
    "MON-SAT": new Set([1, 2, 3, 4, 5, 6]),
    MWF: new Set([1, 3, 5]),
    TUTHSA: new Set([2, 4, 6]),
  }[normalized];

  if (normalized === "SPECIFIC") {
    if (!specificDate) {
      if (context.horizonStart) {
        return [context.horizonStart];
      }
      throw new ImportRowError(
        "SPECIFIC_OPERATING_DATE_MISSING",
        "operating_days=Specific requires a specific_date column value",
      );
    }
    const date = parseDateValue(specificDate, "specific_date");
    return date >= context.horizonStart && date <= context.horizonEnd ? [date] : [];
  }
  if (!allowedDays) {
    throw new ImportRowError("UNKNOWN_ENUM_VALUE", `Unknown operating_days: ${operatingDays}`);
  }

  const dates = [];
  const cursor = utcDate(context.horizonStart);
  const end = utcDate(context.horizonEnd);
  while (cursor <= end) {
    if (allowedDays.has(cursor.getUTCDay())) dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
};

const combineDateAndTime = (dateText, timeText, timezoneOffset) => {
  const time = parseTimeValue(timeText, "entry_time");
  return new Date(`${dateText}T${time}:00${timezoneOffset}`);
};

export const expandTrafficOccurrences = (row, context) => {
  const duration = positiveInteger(row.occupancy_duration_min, "occupancy_duration_min");
  const entryText = requiredString(row.entry_time, "entry_time");
  if (/^\d{4}-\d{2}-\d{2}T/.test(entryText)) {
    const entryTime = parseDateTimeValue(entryText, "entry_time");
    const exitTime = optionalString(row.expected_exit_time)
      ? parseDateTimeValue(row.expected_exit_time, "expected_exit_time")
      : new Date(entryTime.getTime() + duration * 60_000);
    if (exitTime <= entryTime) {
      throw new ImportRowError("INVALID_TIME_RANGE", "expected_exit_time must be after entry_time");
    }
    return [{ entryTime, exitTime }];
  }

  return enumerateDates(row.operating_days, context, optionalString(row.specific_date)).map((dateText) => {
    const entryTime = combineDateAndTime(dateText, entryText, context.timezoneOffset);
    return { entryTime, exitTime: new Date(entryTime.getTime() + duration * 60_000) };
  });
};

export const createImportContext = async ({
  prisma,
  dryRun,
  horizonStart,
  horizonEnd,
  timezoneOffset,
}) => {
  const [stations, sections, assets, movements, forecasts, resources, blocks, tasks] = await Promise.all([
    prisma.station.findMany(),
    prisma.section.findMany({ include: { fromStation: true, toStation: true } }),
    prisma.asset.findMany(),
    prisma.trainMovement.findMany({ select: { movementId: true } }),
    prisma.freightForecast.findMany({ select: { forecastId: true } }),
    prisma.resource.findMany({ select: { resourceId: true } }),
    prisma.historicalBlock.findMany({ select: { blockId: true } }),
    prisma.maintenanceTask.findMany({ select: { taskId: true, sourceSystem: true } }),
  ]);

  return {
    prisma,
    dryRun,
    horizonStart,
    horizonEnd,
    timezoneOffset,
    nextVirtualId: -1,
    stations: new Map(stations.map((item) => [item.code.toUpperCase(), item])),
    sections: new Map(sections.filter((item) => item.externalId).map((item) => [item.externalId.toUpperCase(), item])),
    sectionPairs: new Map(sections.map((item) => [`${item.fromStation.code.toUpperCase()}|${item.toStation.code.toUpperCase()}`, item])),
    assets: new Map(assets.map((item) => [item.assetId.toUpperCase(), item])),
    movements: new Set(movements.map((item) => item.movementId)),
    forecasts: new Set(forecasts.map((item) => item.forecastId)),
    resources: new Set(resources.map((item) => item.resourceId.toUpperCase())),
    blocks: new Set(blocks.map((item) => item.blockId.toUpperCase())),
    tasks: new Map(tasks.map((item) => [item.taskId.toUpperCase(), item])),
  };
};

export const importStation = async (row, context) => {
  const code = requiredString(row.station_code, "station_code").toUpperCase();
  const name = requiredString(row.station_name, "station_name");
  const existing = context.stations.get(code);
  let station;
  if (context.dryRun) {
    station = existing || { id: context.nextVirtualId--, code, name };
  } else {
    station = await context.prisma.station.upsert({ where: { code }, create: { code, name }, update: {} });
  }
  context.stations.set(code, station);
  return upsertResult(Boolean(existing));
};

export const importSection = async (row, context) => {
  const externalId = requiredString(row.section_id, "section_id").toUpperCase();
  const fromCode = requiredString(row.from_station, "from_station").toUpperCase();
  const toCode = requiredString(row.to_station, "to_station").toUpperCase();
  if (fromCode === toCode) throw new ImportRowError("INVALID_SECTION", "from_station and to_station must differ");
  const from = lookup(context.stations, fromCode, "STATION_NOT_FOUND", "from_station");
  const to = lookup(context.stations, toCode, "STATION_NOT_FOUND", "to_station");
  const distanceKm = positiveFloat(row.length_km, "length_km");
  const pairKey = `${fromCode}|${toCode}`;
  const existingById = context.sections.get(externalId);
  const existingByPair = context.sectionPairs.get(pairKey);
  if (existingById && (existingById.fromStationId !== from.id || existingById.toStationId !== to.id)) {
    throw new ImportRowError("SECTION_ID_CONFLICT", `${externalId} already identifies a different station pair`);
  }
  if (existingByPair?.externalId && existingByPair.externalId.toUpperCase() !== externalId) {
    throw new ImportRowError("SECTION_PAIR_CONFLICT", `${fromCode}-${toCode} already has another external section id`);
  }
  const existing = existingById || existingByPair;
  const data = { externalId, name: `${fromCode} - ${toCode}`, fromStationId: from.id, toStationId: to.id, distanceKm };
  let section;
  if (context.dryRun) {
    section = existing
      ? { ...existing, externalId }
      : { id: context.nextVirtualId--, ...data };
  } else if (existing) {
    section = await context.prisma.section.update({
      where: { id: existing.id },
      data: { externalId },
    });
  } else {
    section = await context.prisma.section.create({ data });
  }
  context.sections.set(externalId, section);
  context.sectionPairs.set(pairKey, section);
  return upsertResult(Boolean(existing));
};

const maintenanceSource = { tms: "TMS", smms: "SMMS", tdms: "TDMS" };

export const importMaintenance = async (row, context, key) => {
  const taskId = requiredString(row.task_id, "task_id").toUpperCase();
  const assetBusinessId = requiredString(row.asset_id, "asset_id").toUpperCase();
  const sectionExternalId = requiredString(row.section_id, "section_id").toUpperCase();
  const section = lookup(context.sections, sectionExternalId, "SECTION_NOT_FOUND", "section_id");
  let asset = context.assets.get(assetBusinessId);
  const department = { tms: "ENGINEERING", smms: "ST", tdms: "TRD" }[key];
  if (!asset) {
    const kmFrom = parseFloatValue(row.km_from, "km_from", { nullable: true });
    const kmTo = parseFloatValue(row.km_to, "km_to", { nullable: true });
    const inspectionScore = parseFloatValue(row.inspection_score, "inspection_score", { nullable: true });
    const assetAge = parseFloatValue(row.asset_age, "asset_age", { nullable: true });
    const daysLastMaint = parseFloatValue(row.days_since_last_maintenance, "days_since_last_maintenance", { nullable: true });

    const refDate = context.horizonStart ? new Date(`${context.horizonStart}T00:00:00.000Z`) : new Date();
    const commissionedAt = assetAge !== null ? new Date(refDate.getTime() - assetAge * 365.25 * 86_400_000) : null;
    const lastMaintenanceAt = daysLastMaint !== null ? new Date(refDate.getTime() - daysLastMaint * 86_400_000) : null;
    const defaultAssetType = { ENGINEERING: "TRACK", ST: "SIGNAL", TRD: "OHE" }[department] || "ASSET";

    const assetData = {
      assetId: assetBusinessId,
      name: `${department} Asset ${assetBusinessId}`,
      department,
      assetType: defaultAssetType,
      sectionId: section.id,
      kmFrom,
      kmTo,
      condition: inspectionScore ? (inspectionScore >= 80 ? "GOOD" : inspectionScore >= 50 ? "FAIR" : "POOR") : "GOOD",
      inspectionScore,
      commissionedAt,
      lastMaintenanceAt,
      lastInspectionAt: refDate,
      sourceSystem: maintenanceSource[key],
      isActive: true,
    };

    if (context.dryRun) {
      asset = { id: context.nextVirtualId--, ...assetData };
    } else {
      asset = await context.prisma.asset.upsert({
        where: { assetId: assetBusinessId },
        create: assetData,
        update: { sectionId: section.id, inspectionScore, lastMaintenanceAt },
      });
    }
    context.assets.set(assetBusinessId, asset);
  }
  if (asset.sectionId !== section.id) {
    asset.sectionId = section.id;
  }
  const existing = context.tasks.get(taskId);
  if (existing && existing.sourceSystem !== maintenanceSource[key]) {
    throw new ImportRowError("TASK_ID_CONFLICT", `${taskId} belongs to source ${existing.sourceSystem}`);
  }
  const requestedDurationMin = positiveInteger(row.estimated_duration_min, "estimated_duration_min");
  const earliestStart = utcDate(parseDateValue(row.earliest_start, "earliest_start"));
  const latestFinish = utcDate(parseDateValue(row.latest_finish, "latest_finish"));
  if (latestFinish <= earliestStart) {
    throw new ImportRowError("INVALID_TIME_RANGE", "latest_finish must be after earliest_start");
  }
  const data = {
    assetId: asset.id,
    sectionId: section.id,
    department: { tms: "ENGINEERING", smms: "ST", tdms: "TRD" }[key],
    workType: requiredString(row.work_type, "work_type"),
    defectSeverity: enumValue(row.defect_severity, "defect_severity", DEFECT_SEVERITY_ALIASES),
    dueDate: utcDate(parseDateValue(row.due_date, "due_date")),
    earliestStart,
    latestFinish,
    requestedDurationMin,
    trafficBlockRequired: true,
    machineRequired: key === "tms" ? optionalString(row.machine_required) : null,
    disconnectionRequired: key === "smms" ? parseBooleanValue(row.disconnection_req, "disconnection_req") : false,
    powerBlockRequired: key === "tdms" ? parseBooleanValue(row.power_block_req, "power_block_req") : false,
    towerWagonRequired: key === "tdms" ? parseBooleanValue(row.tower_wagon_req, "tower_wagon_req") : false,
    status: "PENDING",
    sourceSystem: maintenanceSource[key],
    requestedByUserId: null,
  };
  if (!context.dryRun) {
    await context.prisma.maintenanceTask.upsert({ where: { taskId }, create: { taskId, ...data }, update: data });
  }
  context.tasks.set(taskId, { taskId, sourceSystem: maintenanceSource[key] });
  return upsertResult(Boolean(existing));
};

export const importTrain = async (row, context) => {
  const trainId = requiredString(row.train_id, "train_id");
  const sectionExternalId = requiredString(row.section_id, "section_id").toUpperCase();
  const section = lookup(context.sections, sectionExternalId, "SECTION_NOT_FOUND", "section_id");
  const occurrences = expandTrafficOccurrences(row, context);
  if (!occurrences.length) return "skipped";
  const dataBase = {
    trainId,
    trainClass: requiredString(row.train_class, "train_class"),
    priorityCategory: optionalString(row.priority_category),
    sectionId: section.id,
    direction: enumValue(row.direction, "direction", DIRECTION_ALIASES),
    delayMinutes: 0,
    source: "TIMETABLE",
  };
  let allExisted = true;
  for (const occurrence of occurrences) {
    const movementId = stableId("MOV", [trainId, sectionExternalId, occurrence.entryTime.toISOString()]);
    const existed = context.movements.has(movementId);
    allExisted &&= existed;
    if (!context.dryRun) {
      await context.prisma.trainMovement.upsert({
        where: { movementId },
        create: { movementId, ...dataBase, ...occurrence },
        update: { ...dataBase, ...occurrence },
      });
    }
    context.movements.add(movementId);
  }
  return upsertResult(allExisted);
};

export const importFreight = async (row, context) => {
  const trainId = requiredString(row.train_id, "train_id");
  const sectionExternalId = requiredString(row.section_id, "section_id").toUpperCase();
  const section = lookup(context.sections, sectionExternalId, "SECTION_NOT_FOUND", "section_id");
  const occurrences = expandTrafficOccurrences(row, context);
  if (!occurrences.length) return "skipped";
  const confidence = parseFloatValue(row.confidence, "confidence", { nullable: true });
  if (confidence !== null && (confidence < 0 || confidence > 1)) {
    throw new ImportRowError("VALUE_OUT_OF_RANGE", "confidence must be between 0 and 1");
  }
  const forecastGeneratedAt = optionalString(row.forecast_generated_at)
    ? parseDateTimeValue(row.forecast_generated_at, "forecast_generated_at")
    : utcDate(context.horizonStart || occurrences[0].entryTime.toISOString().slice(0, 10));
  let allExisted = true;
  for (const occurrence of occurrences) {
    const forecastId = stableId("FRC", [trainId, sectionExternalId, occurrence.entryTime.toISOString()]);
    const existed = context.forecasts.has(forecastId);
    allExisted &&= existed;
    const data = {
      trainId,
      sectionId: section.id,
      direction: enumValue(row.direction, "direction", DIRECTION_ALIASES),
      ...occurrence,
      confidence,
      delayMinutes: 0,
      forecastGeneratedAt,
      source: "GOODS_FORECAST",
    };
    if (!context.dryRun) {
      await context.prisma.freightForecast.upsert({ where: { forecastId }, create: { forecastId, ...data }, update: data });
    }
    context.forecasts.add(forecastId);
  }
  return upsertResult(allExisted);
};

const departmentForResource = (type, skills, explicitDepartment) => {
  if (explicitDepartment) return enumValue(explicitDepartment, "department", DEPARTMENT_ALIASES);
  if (type === "TOWER_WAGON" || skills.some((skill) => skill.includes("OHE"))) return "TRD";
  if (skills.some((skill) => skill.includes("SIGNAL") || skill.includes("TELECOM"))) return "ST";
  return "ENGINEERING";
};

export const importResource = async (row, context) => {
  const resourceId = requiredString(row.resource_id, "resource_id").toUpperCase();
  const type = enumValue(row.resource_type, "resource_type", RESOURCE_TYPE_ALIASES);
  const skills = normalizeSkills(row.skills);
  const base = lookup(context.stations, row.base_station, "STATION_NOT_FOUND", "base_station");
  let current = null;
  if (optionalString(row.current_location)) {
    current = context.stations.get(String(row.current_location).trim().toUpperCase());
    if (!current) {
      const currentSection = lookup(context.sections, row.current_location, "CURRENT_LOCATION_NOT_FOUND", "current_location");
      current = context.stations.get(currentSection.fromStation?.code?.toUpperCase()) || [...context.stations.values()].find((item) => item.id === currentSection.fromStationId);
    }
  }
  if (optionalString(row.working_hours)) parseTimeRangeValue(row.working_hours, "working_hours");
  if (optionalString(row.next_available_date)) parseDateValue(row.next_available_date, "next_available_date");
  const existing = context.resources.has(resourceId);
  const data = {
    name: optionalString(row.resource_name),
    resourceType: type,
    department: departmentForResource(type, skills, optionalString(row.department)),
    baseStationId: base.id,
    currentStationId: current?.id || null,
    skills,
    capacity: positiveInteger(row.capacity, "capacity"),
    status: enumValue(row.availability_status, "availability_status", RESOURCE_STATUS_ALIASES),
    isActive: true,
    source: "IMPORTED",
  };
  if (!context.dryRun) {
    await context.prisma.resource.upsert({ where: { resourceId }, create: { resourceId, ...data }, update: data });
  }
  context.resources.add(resourceId);
  return upsertResult(existing);
};

export const importHistoricalBlock = async (row, context) => {
  const blockId = requiredString(row.block_id, "block_id").toUpperCase();
  const sectionExternalId = requiredString(row.section_id, "section_id").toUpperCase();
  const section = lookup(context.sections, sectionExternalId, "SECTION_NOT_FOUND", "section_id");
  const existing = context.blocks.has(blockId);
  const overrunReason = optionalString(row.overrun_reason);
  const data = {
    department: enumValue(row.department, "department", DEPARTMENT_ALIASES),
    sectionId: section.id,
    requestedDurationMin: positiveInteger(row.requested_duration_min, "requested_duration_min"),
    grantedDurationMin: nonNegativeInteger(row.granted_duration_min, "granted_duration_min", { nullable: true }),
    actualDurationMin: positiveInteger(row.actual_duration_min, "actual_duration_min"),
    blockOverrun: parseBooleanValue(row.block_overrun, "block_overrun"),
    overrunReason,
    previousConditionPoor: parseBooleanValue(row.previous_condition_poor, "previous_condition_poor"),
    assetFailedWithin30Days: parseBooleanValue(row.asset_failed_within_30_days, "asset_failed_within_30_days"),
    trainsAffected: nonNegativeInteger(row.trains_affected, "trains_affected"),
    blockDate: optionalString(row.block_date) ? utcDate(parseDateValue(row.block_date, "block_date")) : null,
    historicalFeatures: {
      crewSize: nonNegativeInteger(row.crew_size, "crew_size", { nullable: true }),
      machineType: optionalString(row.machine_type),
      numberOfTasks: nonNegativeInteger(row.number_of_tasks, "number_of_tasks", { nullable: true }),
      timeOfDay: nonNegativeInteger(row.time_of_day, "time_of_day", { nullable: true }),
      historicalProductivity: parseFloatValue(row.historical_productivity, "historical_productivity", { nullable: true }),
      outputAchieved: parseFloatValue(row.output_achieved, "output_achieved", { nullable: true }),
      taskType: optionalString(row.task_type),
      assetReference: optionalString(row.asset_type),
    },
  };
  if (!context.dryRun) {
    await context.prisma.historicalBlock.upsert({ where: { blockId }, create: { blockId, ...data }, update: data });
  }
  context.blocks.add(blockId);
  return upsertResult(existing);
};
