import createHttpError from "../../utils/httpError.js";
import {
  durationMinutes,
  roundNumber,
  safePercentage,
  unionDurationMinutes,
} from "./kpiMath.js";

const DURATION_TOLERANCE_MINUTES = 0.01;

const dataError = (code, message) => {
  const error = createHttpError(500, message);
  error.code = code;
  error.expose = true;
  return error;
};

const finiteOrZero = (value) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const taskFromItem = (item) => item.maintenanceTask;

export const getPlanTaskUniverseIds = (plan) => {
  const scheduled = plan.blocks.flatMap((block) =>
    block.tasks.map((item) => item.maintenanceTaskId),
  );
  const unscheduled = plan.unscheduled.map((item) => item.maintenanceTaskId);
  return new Set([...scheduled, ...unscheduled]);
};

const validatePlanData = (plan) => {
  const horizonStart = new Date(plan.planningRun.horizonStart);
  const horizonEnd = new Date(plan.planningRun.horizonEnd);
  if (
    !Number.isFinite(horizonStart.getTime()) ||
    !Number.isFinite(horizonEnd.getTime()) ||
    horizonStart >= horizonEnd
  ) {
    throw dataError("PLAN_KPI_HORIZON_INVALID", "Planning horizon is invalid for KPI calculation");
  }

  const seen = new Set();
  for (const block of plan.blocks) {
    const closureMinutes = durationMinutes(block.startTime, block.endTime);
    if (!Number.isFinite(closureMinutes) || closureMinutes <= 0) {
      throw dataError("PLAN_KPI_TIMING_INVALID", `Block ${block.blockId} has invalid timing`);
    }
    if (
      !Number.isFinite(block.reservedDurationMin) ||
      Math.abs(closureMinutes - block.reservedDurationMin) > DURATION_TOLERANCE_MINUTES
    ) {
      throw dataError(
        "PLAN_KPI_DURATION_MISMATCH",
        `Block ${block.blockId} timing does not match reservedDurationMin`,
      );
    }
    if (
      block.overrunProbability !== null &&
      block.overrunProbability !== undefined &&
      (!Number.isFinite(block.overrunProbability) ||
        block.overrunProbability < 0 ||
        block.overrunProbability > 1)
    ) {
      throw dataError("PLAN_KPI_RISK_INVALID", `Block ${block.blockId} has invalid overrun probability`);
    }
    for (const item of block.tasks) {
      if (item.maintenanceTask.sectionId !== block.sectionId) {
        throw dataError(
          "PLAN_KPI_TASK_SECTION_MISMATCH",
          `Task ${item.maintenanceTask.taskId} does not belong to block ${block.blockId} Section`,
        );
      }
      if (seen.has(item.maintenanceTaskId)) {
        throw dataError("PLAN_KPI_TASK_UNIVERSE_INVALID", "A task appears more than once in the Plan");
      }
      seen.add(item.maintenanceTaskId);
    }
  }
  for (const item of plan.unscheduled) {
    if (seen.has(item.maintenanceTaskId)) {
      throw dataError("PLAN_KPI_TASK_UNIVERSE_INVALID", "A task is both scheduled and unscheduled");
    }
    seen.add(item.maintenanceTaskId);
  }
  return { horizonStart, horizonEnd };
};

export const calculateDepartmentBreakdown = (scheduledTasks, unscheduledTasks) => {
  const departments = new Map();
  const rowFor = (department) => {
    if (!departments.has(department)) {
      departments.set(department, {
        department,
        consideredTasks: 0,
        scheduledTasks: 0,
        unscheduledTasks: 0,
        criticalTasks: 0,
        scheduledCriticalTasks: 0,
      });
    }
    return departments.get(department);
  };
  for (const task of scheduledTasks) {
    const row = rowFor(task.department);
    row.consideredTasks += 1;
    row.scheduledTasks += 1;
    if (task.defectSeverity === "CRITICAL") {
      row.criticalTasks += 1;
      row.scheduledCriticalTasks += 1;
    }
  }
  for (const task of unscheduledTasks) {
    const row = rowFor(task.department);
    row.consideredTasks += 1;
    row.unscheduledTasks += 1;
    if (task.defectSeverity === "CRITICAL") row.criticalTasks += 1;
  }
  return [...departments.values()]
    .sort((left, right) => left.department.localeCompare(right.department))
    .map((row) => ({
      ...row,
      coveragePct: safePercentage(row.scheduledTasks, row.consideredTasks),
      criticalCoveragePct: safePercentage(row.scheduledCriticalTasks, row.criticalTasks),
    }));
};

const sectionRows = (plan, taskUniverse, horizon) => {
  const sections = new Map();
  for (const task of taskUniverse) {
    if (!sections.has(task.sectionId)) {
      sections.set(task.sectionId, {
        sectionId: task.sectionId,
        sectionCode: task.section?.externalId ?? null,
        sectionName: task.section?.name ?? null,
        blockCount: 0,
        scheduledTaskCount: 0,
        affectedTrainMinutes: 0,
        intervals: [],
      });
    }
  }
  for (const block of plan.blocks) {
    const row = sections.get(block.sectionId);
    if (!row) continue;
    row.blockCount += 1;
    row.scheduledTaskCount += block.tasks.length;
    row.affectedTrainMinutes += finiteOrZero(block.affectedTrainMinutes);
    row.intervals.push({ start: block.startTime, end: block.endTime });
  }

  const horizonMinutes = durationMinutes(horizon.start, horizon.end);
  let totalClosureMinutes = 0;
  const rows = [...sections.values()]
    .sort((left, right) => left.sectionId - right.sectionId)
    .map(({ intervals, ...row }) => {
      const closureMinutes = unionDurationMinutes(intervals, horizon);
      totalClosureMinutes += closureMinutes;
      return {
        ...row,
        closureMinutes: roundNumber(closureMinutes, 2),
        availabilityPct: safePercentage(horizonMinutes - closureMinutes, horizonMinutes),
        affectedTrainMinutes: roundNumber(row.affectedTrainMinutes, 2),
      };
    });
  return { rows, totalClosureMinutes };
};

export const calculatePlanKpis = (plan) => {
  const validated = validatePlanData(plan);
  const horizon = { start: validated.horizonStart, end: validated.horizonEnd };
  const scheduledTasks = plan.blocks.flatMap((block) => block.tasks.map(taskFromItem));
  const unscheduledTasks = plan.unscheduled.map(taskFromItem);
  const taskUniverse = [...scheduledTasks, ...unscheduledTasks];
  const criticalTaskCount = taskUniverse.filter((task) => task.defectSeverity === "CRITICAL").length;
  const scheduledCriticalTaskCount = scheduledTasks.filter(
    (task) => task.defectSeverity === "CRITICAL",
  ).length;
  const blockDurations = plan.blocks.map((block) => ({
    block,
    duration: durationMinutes(block.startTime, block.endTime),
  }));
  const sectionResult = sectionRows(plan, taskUniverse, horizon);
  const sectionBreakdown = sectionResult.rows;
  const horizonMinutes = durationMinutes(horizon.start, horizon.end);
  const networkCapacityMinutes = horizonMinutes * sectionBreakdown.length;
  const totalSectionClosureMinutes = sectionResult.totalClosureMinutes;
  const predictedRiskBlocks = blockDurations.filter(
    ({ block }) => block.overrunProbability !== null && block.overrunProbability !== undefined,
  );
  const weightedDuration = predictedRiskBlocks.reduce((total, item) => total + item.duration, 0);
  const weightedProbability = predictedRiskBlocks.reduce(
    (total, item) => total + item.block.overrunProbability * item.duration,
    0,
  );

  return {
    metrics: {
      maintenance: {
        taskUniverseCount: taskUniverse.length,
        scheduledTaskCount: scheduledTasks.length,
        unscheduledTaskCount: unscheduledTasks.length,
        criticalTaskCount,
        scheduledCriticalTaskCount,
        maintenanceCoveragePct: safePercentage(scheduledTasks.length, taskUniverse.length),
        criticalTaskCoveragePct: safePercentage(scheduledCriticalTaskCount, criticalTaskCount),
      },
      coordination: {
        blockCount: plan.blocks.length,
        coordinatedBlockCount: plan.blocks.filter((block) => block.tasks.length >= 2).length,
        crossDepartmentBlockCount: plan.blocks.filter(
          (block) => new Set(block.tasks.map((item) => item.maintenanceTask.department)).size >= 2,
        ).length,
        averageTasksPerBlock:
          plan.blocks.length === 0
            ? null
            : roundNumber(scheduledTasks.length / plan.blocks.length, 2),
      },
      operations: {
        totalClosureMinutes: roundNumber(
          blockDurations.reduce((total, item) => total + item.duration, 0),
          2,
        ),
        totalSectionClosureMinutes: roundNumber(totalSectionClosureMinutes, 2),
        networkCapacityMinutes: roundNumber(networkCapacityMinutes, 2),
        networkAvailabilityPct: safePercentage(
          networkCapacityMinutes - totalSectionClosureMinutes,
          networkCapacityMinutes,
        ),
      },
      traffic: {
        passengerImpactEvents: plan.blocks.reduce(
          (total, block) => total + finiteOrZero(block.passengerTrainsAffected),
          0,
        ),
        freightImpactEvents: plan.blocks.reduce(
          (total, block) => total + finiteOrZero(block.freightTrainsAffected),
          0,
        ),
        affectedTrainMinutes: roundNumber(
          plan.blocks.reduce(
            (total, block) => total + finiteOrZero(block.affectedTrainMinutes),
            0,
          ),
          2,
        ),
      },
      risk: {
        highOverrunRiskBlockCount: plan.blocks.filter((block) =>
          ["HIGH", "CRITICAL"].includes(block.overrunRiskClass?.toUpperCase()),
        ).length,
        weightedOverrunProbability:
          weightedDuration === 0
            ? null
            : roundNumber(weightedProbability / weightedDuration, 4),
      },
      resources: {
        resourceAssignmentCount: plan.blocks.reduce(
          (total, block) => total + block.resources.length,
          0,
        ),
      },
    },
    departmentBreakdown: calculateDepartmentBreakdown(scheduledTasks, unscheduledTasks),
    sectionBreakdown,
  };
};

export const calculateDepartmentView = (plan, department) => {
  const { horizonStart, horizonEnd } = validatePlanData(plan);
  const scheduled = [];
  const unscheduled = [];
  for (const block of plan.blocks) {
    for (const item of block.tasks) {
      if (item.maintenanceTask.department === department) scheduled.push(item.maintenanceTask);
    }
  }
  for (const item of plan.unscheduled) {
    if (item.maintenanceTask.department === department) unscheduled.push(item.maintenanceTask);
  }
  const row = departmentRows(scheduled, unscheduled)[0] || {
    department,
    consideredTasks: 0,
    scheduledTasks: 0,
    unscheduledTasks: 0,
    criticalTasks: 0,
    scheduledCriticalTasks: 0,
    coveragePct: null,
    criticalCoveragePct: null,
  };
  return { row, horizon: { start: horizonStart, end: horizonEnd } };
};
