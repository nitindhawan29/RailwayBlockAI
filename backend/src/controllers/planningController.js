import createHttpError from "../utils/httpError.js";
import {
  executePlanningRun as executePlanningRunService,
  getPlanningResult,
  getPlanningRun,
  listPlanningRuns,
} from "../services/planningService.js";

const RFC3339_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const parseDate = (value, defaultDate) => {
  if (!value) return defaultDate;
  if (!RFC3339_WITH_OFFSET.test(value)) throw createHttpError(400, "Invalid date format. Expected RFC3339 with timezone offset");
  const d = new Date(value);
  if (isNaN(d.getTime())) throw createHttpError(400, "Invalid date value");
  return d;
};

const parsePlanningWindow = (body) => {
  if (body.start && !body.end) throw createHttpError(400, "If start is provided, end must also be provided");
  if (body.end && !body.start) throw createHttpError(400, "If end is provided, start must also be provided");
  
  const start = parseDate(body.start, new Date());
  const end = parseDate(body.end, new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000));

  if (end <= start) throw createHttpError(400, "End date must be strictly after start date");
  
  return { start, end };
};

const parseId = (value) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw createHttpError(400, "Planning run id must be a positive integer");
  return id;
};

const parsePage = (value, fallback, maximum = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) throw createHttpError(400, "Pagination values must be positive integers");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw createHttpError(400, "Pagination values are outside the supported range");
  }
  return parsed;
};

export const createPlanningRun = async (req, res, next) => {
  try {
    const planningWindow = parsePlanningWindow(req.body);
    const run = await executePlanningRunService({ user: req.user, ...planningWindow });
    return res.status(201).json({ success: true, data: run });
  } catch (error) {
    return next(error);
  }
};

export const getPlanningRuns = async (req, res, next) => {
  try {
    const data = await listPlanningRuns({
      user: req.user,
      page: parsePage(req.query.page, 1),
      limit: parsePage(req.query.limit, 20, 100),
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

export const getPlanningRunById = async (req, res, next) => {
  try {
    const data = await getPlanningRun({ user: req.user, id: parseId(req.params.id) });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

export const getPlanningRunResult = async (req, res, next) => {
  try {
    const data = await getPlanningResult({ user: req.user, id: parseId(req.params.id) });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

export const executePlanningRun = async (req, res, next) => {
  try {
    const { executePlanningRunTasks } = await import("../services/planningService.js");
    const data = await executePlanningRunTasks({ user: req.user, id: parseId(req.params.id), blockId: req.body?.blockId });
    return res.json(data);
  } catch (error) {
    return next(error);
  }
};

