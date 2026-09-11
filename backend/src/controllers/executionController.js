import {
  completeBlockExecution,
  completeTaskExecution,
  startBlockExecution,
} from "../services/execution/executionLifecycleService.js";
import {
  executionView,
  getBlockExecution,
  getBlockExecutionEvents,
  getBlockExecutionFeedback,
  getPlanExecutionSummary,
  listExecutionFeedback,
} from "../services/execution/executionReadService.js";
import {
  parseCompleteExecutionBody,
  parseExecutionId,
  parseFeedbackQuery,
  parseStartExecutionBody,
  parseTaskExecutionBody,
} from "../utils/executionValidation.js";

export const startBlock = async (req, res, next) => {
  try {
    const block = await startBlockExecution(req.user, parseExecutionId(req.params.blockId, "blockId"), parseStartExecutionBody(req.body));
    return res.status(200).json({ success: true, message: "Block execution started successfully", data: executionView(block) });
  } catch (error) { return next(error); }
};

export const completeTask = async (req, res, next) => {
  try {
    const block = await completeTaskExecution(
      req.user,
      parseExecutionId(req.params.blockId, "blockId"),
      parseExecutionId(req.params.taskId, "taskId"),
      parseTaskExecutionBody(req.body),
    );
    return res.status(200).json({ success: true, message: "Task execution completed successfully", data: executionView(block) });
  } catch (error) { return next(error); }
};

export const completeBlock = async (req, res, next) => {
  try {
    const block = await completeBlockExecution(req.user, parseExecutionId(req.params.blockId, "blockId"), parseCompleteExecutionBody(req.body));
    return res.status(200).json({ success: true, message: "Block execution completed successfully", data: executionView(block) });
  } catch (error) { return next(error); }
};

export const getBlock = async (req, res, next) => {
  try {
    const data = await getBlockExecution(req.user, parseExecutionId(req.params.blockId, "blockId"));
    return res.status(200).json({ success: true, message: "Block execution fetched successfully", data });
  } catch (error) { return next(error); }
};

export const getFeedback = async (req, res, next) => {
  try {
    const data = await getBlockExecutionFeedback(req.user, parseExecutionId(req.params.blockId, "blockId"));
    return res.status(200).json({ success: true, message: "Execution feedback fetched successfully", data });
  } catch (error) { return next(error); }
};

export const getEvents = async (req, res, next) => {
  try {
    const data = await getBlockExecutionEvents(req.user, parseExecutionId(req.params.blockId, "blockId"));
    return res.status(200).json({ success: true, message: "Execution events fetched successfully", data });
  } catch (error) { return next(error); }
};

export const getPlanSummary = async (req, res, next) => {
  try {
    const data = await getPlanExecutionSummary(req.user, parseExecutionId(req.params.planId, "planId"));
    return res.status(200).json({ success: true, message: "Plan execution summary fetched successfully", data });
  } catch (error) { return next(error); }
};

export const listFeedback = async (req, res, next) => {
  try {
    const data = await listExecutionFeedback(req.user, parseFeedbackQuery(req.query));
    return res.status(200).json({ success: true, message: "Execution feedback fetched successfully", data });
  } catch (error) { return next(error); }
};
