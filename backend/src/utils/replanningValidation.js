import createHttpError from "./httpError.js";
import { parseTrafficTimestamp } from "./trafficValidation.js";

const TRIGGER_TYPES = new Set([
  "TRAIN_DELAY",
  "RESOURCE_UNAVAILABLE",
  "EMERGENCY_MAINTENANCE",
  "BLOCK_DISRUPTION",
  "MANUAL",
]);
const MODES = new Set(["IMPACTED_ONLY", "FULL_REMAINING_HORIZON"]);
const BODY_FIELDS = new Set([
  "sourcePlanId",
  "triggerType",
  "mode",
  "effectiveAt",
  "reason",
  "trigger",
]);

const invalid = (message) => {
  const error = createHttpError(400, message);
  error.code = "REPLANNING_REQUEST_INVALID";
  error.expose = true;
  return error;
};

const object = (value, name) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalid(`${name} must be a JSON object`);
  }
  return value;
};

const identifier = (value, name) => {
  if (typeof value !== "string" || !value.trim() || value.length > 128) {
    throw invalid(`${name} must be a non-empty string`);
  }
  return value.trim();
};

const date = (value, name) => {
  try {
    return parseTrafficTimestamp(value, name);
  } catch {
    throw invalid(`${name} must be a full ISO-8601 timestamp with timezone`);
  }
};

const exactFields = (value, expected, required = expected) => {
  const unsupported = Object.keys(value).find((key) => !expected.includes(key));
  if (unsupported) throw invalid(`trigger.${unsupported} is not supported for this trigger type`);
  for (const field of required) {
    if (!Object.hasOwn(value, field)) throw invalid(`trigger.${field} is required`);
  }
};

const idArray = (value, name) => {
  if (!Array.isArray(value)) throw invalid(`trigger.${name} must be an array`);
  const values = value.map((item) => identifier(item, `trigger.${name}`));
  if (values.length !== new Set(values).size) throw invalid(`trigger.${name} must not contain duplicates`);
  return values;
};

const parseTrigger = (triggerType, raw) => {
  const trigger = object(raw, "trigger");
  if (triggerType === "RESOURCE_UNAVAILABLE") {
    exactFields(trigger, ["resourceId", "unavailableFrom", "unavailableTo"]);
    const unavailableFrom = date(trigger.unavailableFrom, "trigger.unavailableFrom");
    const unavailableTo = date(trigger.unavailableTo, "trigger.unavailableTo");
    if (unavailableFrom >= unavailableTo) throw invalid("trigger.unavailableFrom must be before trigger.unavailableTo");
    return { resourceId: identifier(trigger.resourceId, "trigger.resourceId"), unavailableFrom, unavailableTo };
  }
  if (triggerType === "TRAIN_DELAY") {
    exactFields(trigger, ["movementId", "delayedEntryTime", "delayedExitTime"]);
    const delayedEntryTime = date(trigger.delayedEntryTime, "trigger.delayedEntryTime");
    const delayedExitTime = date(trigger.delayedExitTime, "trigger.delayedExitTime");
    if (delayedEntryTime >= delayedExitTime) throw invalid("trigger.delayedEntryTime must be before trigger.delayedExitTime");
    return { movementId: identifier(trigger.movementId, "trigger.movementId"), delayedEntryTime, delayedExitTime };
  }
  if (triggerType === "EMERGENCY_MAINTENANCE") {
    exactFields(trigger, ["taskId"]);
    return { taskId: identifier(trigger.taskId, "trigger.taskId") };
  }
  if (triggerType === "BLOCK_DISRUPTION") {
    exactFields(trigger, ["blockId"]);
    return { blockId: identifier(trigger.blockId, "trigger.blockId") };
  }
  exactFields(
    trigger,
    ["affectedBlockIds", "affectedSectionIds", "affectedResourceIds"],
    [],
  );
  const parsed = {
    affectedBlockIds: idArray(trigger.affectedBlockIds ?? [], "affectedBlockIds"),
    affectedSectionIds: idArray(trigger.affectedSectionIds ?? [], "affectedSectionIds"),
    affectedResourceIds: idArray(trigger.affectedResourceIds ?? [], "affectedResourceIds"),
  };
  if (!Object.values(parsed).some((values) => values.length)) {
    throw invalid("MANUAL trigger must identify at least one affected entity");
  }
  return parsed;
};

export const parseReplanningRunBody = (body) => {
  object(body, "Request body");
  const unsupported = Object.keys(body).find((field) => !BODY_FIELDS.has(field));
  if (unsupported) throw invalid(`${unsupported} is not a supported field`);
  for (const field of ["sourcePlanId", "triggerType", "effectiveAt", "trigger"]) {
    if (!Object.hasOwn(body, field)) throw invalid(`${field} is required`);
  }
  if (!TRIGGER_TYPES.has(body.triggerType)) throw invalid("triggerType is invalid");
  const mode = body.mode ?? "IMPACTED_ONLY";
  if (!MODES.has(mode)) throw invalid("mode is invalid");
  if (body.reason !== undefined && body.reason !== null &&
      (typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 1000)) {
    throw invalid("reason must be a non-empty string of at most 1000 characters");
  }
  return {
    sourcePlanId: identifier(body.sourcePlanId, "sourcePlanId"),
    triggerType: body.triggerType,
    mode,
    effectiveAt: date(body.effectiveAt, "effectiveAt"),
    reason: body.reason?.trim() ?? null,
    trigger: parseTrigger(body.triggerType, body.trigger),
  };
};

export const parseReplanId = (value) => identifier(value, "replanId");
