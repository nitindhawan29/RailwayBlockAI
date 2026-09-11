import createHttpError from "../../utils/httpError.js";
import { calculateComparisonImprovement } from "../kpi/planComparisonService.js";
import { getOrCreatePlanKpisForLoadedPlan } from "../kpi/planKpiService.js";
import { getReplanningRun } from "./replanService.js";

const summary = (kpis) => ({
  planId: kpis.planId,
  kind: kpis.kind,
  status: kpis.status,
  plannerEngine: kpis.plannerEngine,
  solverStatus: kpis.solverStatus,
  solverVersion: kpis.solverVersion,
  calculatorVersion: kpis.calculatorVersion,
  maintenance: kpis.maintenance,
  coordination: kpis.coordination,
  operations: kpis.operations,
  traffic: kpis.traffic,
  risk: kpis.risk,
  resources: kpis.resources,
  departmentBreakdown: kpis.departmentBreakdown,
  sectionBreakdown: kpis.sectionBreakdown,
  taskUniverseCount: kpis.maintenance.taskUniverseCount,
  scheduledTaskCount: kpis.maintenance.scheduledTaskCount,
  unscheduledTaskCount: kpis.maintenance.unscheduledTaskCount,
  maintenanceCoveragePct: kpis.maintenance.maintenanceCoveragePct,
  criticalTaskCoveragePct: kpis.maintenance.criticalTaskCoveragePct,
  blockCount: kpis.coordination.blockCount,
  coordinatedBlockCount: kpis.coordination.coordinatedBlockCount,
  crossDepartmentBlockCount: kpis.coordination.crossDepartmentBlockCount,
  totalClosureMinutes: kpis.operations.totalClosureMinutes,
  affectedTrainMinutes: kpis.traffic.affectedTrainMinutes,
  networkAvailabilityPct: kpis.operations.networkAvailabilityPct,
});

const taskIds = (block) => block.tasks.map((item) => item.maintenanceTask.taskId).sort();
const resourceIds = (block) => block.resources.map((item) => item.resource.resourceId).sort();
const key = (values) => values.join("\u0000");
const equal = (left, right) => key(left) === key(right);

const structuralChanges = (source, result) => {
  const sourceByTasks = new Map(source.blocks.map((block) => [key(taskIds(block)), block]));
  const resultScheduled = new Set(result.blocks.flatMap(taskIds));
  const resultUnscheduled = new Set(result.unscheduled.map((item) => item.maintenanceTask.taskId));
  const sourceUniverse = new Set([
    ...source.blocks.flatMap(taskIds),
    ...source.unscheduled.map((item) => item.maintenanceTask.taskId),
  ]);
  let blocksMoved = 0;
  let resourceAssignmentChanges = 0;
  for (const block of result.blocks) {
    const previous = sourceByTasks.get(key(taskIds(block)));
    if (!previous) continue;
    if (
      previous.sectionId !== block.sectionId ||
      previous.startTime.getTime() !== block.startTime.getTime() ||
      previous.endTime.getTime() !== block.endTime.getTime()
    ) blocksMoved += 1;
    if (!equal(resourceIds(previous), resourceIds(block))) resourceAssignmentChanges += 1;
  }
  return {
    blocksMoved,
    newTasksScheduled: [...resultScheduled].filter((id) => !sourceUniverse.has(id)).sort(),
    tasksBecameUnscheduled: source.blocks
      .flatMap(taskIds)
      .filter((id) => resultUnscheduled.has(id))
      .sort(),
    resourceAssignmentChanges,
  };
};

export const getReplanComparison = async (user, replanId, options = {}) => {
  const run = await getReplanningRun(user, replanId, options);
  if (!run.resultPlan) {
    const error = createHttpError(409, "Replanning run has no proposed result Plan");
    error.code = "REPLAN_RESULT_NOT_AVAILABLE";
    error.expose = true;
    throw error;
  }
  const client = options.client;
  const [sourceKpis, resultKpis] = await Promise.all([
    getOrCreatePlanKpisForLoadedPlan(user, run.sourcePlan, { client, scopeChecked: true }),
    getOrCreatePlanKpisForLoadedPlan(user, run.resultPlan, { client, scopeChecked: true }),
  ]);
  const source = summary(sourceKpis);
  const proposed = summary(resultKpis);
  return {
    replanId: run.replanId,
    source,
    proposed,
    deltas: calculateComparisonImprovement(source, proposed),
    structuralChanges: structuralChanges(run.sourcePlan, run.resultPlan),
  };
};
