import createHttpError from "../utils/httpError.js";

const DEFAULT_MAX_TASKS_PER_RUN = 200;
const MAX_CONFIGURED_TASKS_PER_RUN = 10_000;

const configurationError = (message) => {
  const error = createHttpError(500, `Invalid planning configuration: ${message}`);
  error.code = "PLANNING_CONFIGURATION_INVALID";
  error.expose = true;
  return error;
};

const parseMaxTasks = (value) => {
  const raw = value ?? String(DEFAULT_MAX_TASKS_PER_RUN);
  if (!/^\d+$/.test(String(raw).trim())) {
    throw configurationError("PLANNING_MAX_TASKS_PER_RUN must be a positive integer");
  }
  const parsed = Number(raw);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed <= 0 ||
    parsed > MAX_CONFIGURED_TASKS_PER_RUN
  ) {
    throw configurationError(
      `PLANNING_MAX_TASKS_PER_RUN must be between 1 and ${MAX_CONFIGURED_TASKS_PER_RUN}`,
    );
  }
  return parsed;
};

export const getPlanningConfig = (environment = process.env) => ({
  maxTasksPerRun: parseMaxTasks(environment.PLANNING_MAX_TASKS_PER_RUN),
});

export const PLANNING_CONFIG_DEFAULTS = Object.freeze({
  maxTasksPerRun: DEFAULT_MAX_TASKS_PER_RUN,
});
