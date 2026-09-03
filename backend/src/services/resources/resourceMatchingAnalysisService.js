import prisma from "../../config/prisma.js";
import { canAccessSection } from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { matchResources } from "../ai/resourceMatchingService.js";
import {
  buildRequirementResults,
  evaluateResourceEligibility,
} from "./resourceEligibilityService.js";
import { buildResourceRequirements } from "./resourceRequirementBuilder.js";

const sectionInclude = { fromStation: true, toStation: true };
const analysisInclude = {
  section: { include: sectionInclude },
  corridorCandidateWindow: true,
  candidates: {
    include: { resource: { include: { baseStation: true, currentStation: true } } },
    orderBy: [{ requirementIndex: "asc" }, { resourceId: "asc" }],
  },
};

const asArray = (value) => (Array.isArray(value) ? value : []);

const candidateResponse = (candidate) => ({
  id: candidate.id,
  requirementIndex: candidate.requirementIndex,
  resource: {
    id: candidate.resource.id,
    resourceId: candidate.resource.resourceId,
    name: candidate.resource.name,
    resourceType: candidate.resource.resourceType,
    department: candidate.resource.department,
    baseStation: candidate.resource.baseStation.code,
    currentStation: candidate.resource.currentStation?.code ?? null,
    skills: candidate.resource.skills,
    capacity: candidate.resource.capacity,
    status: candidate.resource.status,
    isActive: candidate.resource.isActive,
  },
  eligibleByRules: candidate.eligibleByRules,
  availabilityProbability: candidate.availabilityProbability,
  predictionClass: candidate.predictionClass,
  reasons: asArray(candidate.reasons),
});

export const toResourceMatchAnalysisResponse = (analysis) => {
  const candidates = analysis.candidates.map(candidateResponse);
  const warnings = new Set();
  if (!asArray(analysis.requirements).length) warnings.add("NO_RESOURCE_REQUIREMENTS");
  if (
    asArray(analysis.requirements).length &&
    !candidates.some((candidate) => candidate.eligibleByRules)
  ) {
    warnings.add("NO_ELIGIBLE_RESOURCES");
  }
  if (
    candidates.some((candidate) =>
      candidate.reasons.includes("MODEL_INPUT_UNSUPPORTED"),
    )
  ) {
    warnings.add("MODEL_INPUT_UNSUPPORTED");
  }

  return {
    analysisId: analysis.id,
    status: analysis.status,
    section: {
      id: analysis.section.id,
      code: analysis.section.externalId,
      name: analysis.section.name,
      fromStation: analysis.section.fromStation.code,
      toStation: analysis.section.toStation.code,
    },
    candidateWindow: analysis.corridorCandidateWindow && {
      id: analysis.corridorCandidateWindow.id,
      startTime: analysis.corridorCandidateWindow.startTime,
      endTime: analysis.corridorCandidateWindow.endTime,
    },
    requiredStart: analysis.requiredStart,
    requiredEnd: analysis.requiredEnd,
    taskIds: asArray(analysis.taskIdsSnapshot),
    requirements: asArray(analysis.requirements),
    allRequirementsSatisfied: analysis.allRequirementsSatisfied,
    modelVersion: analysis.modelVersion,
    candidates,
    warnings: [...warnings],
    generatedAt: analysis.generatedAt,
    ...(analysis.status === "FAILED" && {
      error: { code: analysis.errorCode, message: analysis.errorMessage },
    }),
  };
};

const loadCandidateWindow = (id) =>
  prisma.corridorCandidateWindow.findUnique({
    where: { id },
    include: {
      corridorAnalysis: { include: { section: { include: sectionInclude } } },
    },
  });

const loadTasksInInputOrder = async (taskIds) => {
  const tasks = await prisma.maintenanceTask.findMany({
    where: { taskId: { in: taskIds } },
  });
  const byTaskId = new Map(tasks.map((task) => [task.taskId, task]));
  const missing = taskIds.find((taskId) => !byTaskId.has(taskId));
  if (missing) throw createHttpError(404, `MaintenanceTask ${missing} not found`);
  return taskIds.map((taskId) => byTaskId.get(taskId));
};

const validateTasksAndWindow = (tasks, candidateWindow) => {
  const invalidStatus = tasks.find((task) => task.status !== "VALIDATED");
  if (invalidStatus) {
    throw createHttpError(
      409,
      `MaintenanceTask ${invalidStatus.taskId} must be VALIDATED`,
    );
  }
  const sectionId = tasks[0].sectionId;
  if (tasks.some((task) => task.sectionId !== sectionId)) {
    throw createHttpError(409, "All MaintenanceTasks must belong to one Section");
  }
  if (candidateWindow.corridorAnalysis.sectionId !== sectionId) {
    throw createHttpError(
      409,
      "Corridor candidate window and MaintenanceTasks must belong to the same Section",
    );
  }
};

const toAiPayload = ({ section, requiredStart, requiredEnd, requirements, evaluations }) => {
  const resources = new Map();
  for (const candidate of evaluations.filter((item) => item.eligibleByRules)) {
    const resource = candidate.resource;
    resources.set(resource.resourceId, {
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      department: resource.department,
      baseStation: resource.baseStation.code,
      currentStation: resource.currentStation?.code ?? null,
      skills: resource.skills,
      capacity: resource.capacity,
    });
  }
  return {
    section: {
      sectionId: section.id,
      code: section.externalId,
      fromStation: section.fromStation.code,
      toStation: section.toStation.code,
    },
    requiredStart: requiredStart.toISOString(),
    requiredEnd: requiredEnd.toISOString(),
    requirements: requirements.map(({ resourceType, department, quantity }) => ({
      resourceType,
      department,
      quantity,
    })),
    candidateResources: [...resources.values()],
  };
};

const mergeAiResults = (evaluations, aiResult) => {
  const scored = new Map(
    aiResult.matches.map((match) => [
      `${match.requirementIndex}:${match.resourceId}`,
      match,
    ]),
  );
  const unscored = new Set(
    aiResult.unscoredResources.map(
      (item) => `${item.requirementIndex}:${item.resourceId}`,
    ),
  );

  return evaluations.map((candidate) => {
    const key = `${candidate.requirementIndex}:${candidate.resource.resourceId}`;
    const match = candidate.eligibleByRules ? scored.get(key) : null;
    return {
      ...candidate,
      availabilityProbability: match?.availabilityProbability ?? null,
      predictionClass: match?.predictionClass ?? null,
      reasons: [
        ...candidate.reasons,
        ...(candidate.eligibleByRules && unscored.has(key)
          ? ["MODEL_INPUT_UNSUPPORTED"]
          : []),
      ],
    };
  });
};

const safeAnalysisError = (error) => {
  if (error?.expose === true && typeof error.code === "string") return error;
  const safe = createHttpError(500, "Resource matching analysis failed");
  safe.code = "RESOURCE_MATCHING_FAILED";
  return safe;
};

export const generateResourceMatchAnalysis = async (user, input) => {
  const candidateWindow = await loadCandidateWindow(input.corridorCandidateWindowId);
  if (!candidateWindow) throw createHttpError(404, "Corridor candidate window not found");
  const section = candidateWindow.corridorAnalysis.section;
  if (!canAccessSection(user, section)) {
    throw createHttpError(403, "Section is outside your access scope");
  }

  const tasks = await loadTasksInInputOrder(input.taskIds);
  validateTasksAndWindow(tasks, candidateWindow);
  const requirements = buildResourceRequirements(tasks).map((requirement, index) => ({
    requirementIndex: index,
    ...requirement,
  }));
  const requiredStart = candidateWindow.startTime;
  const requiredEnd = candidateWindow.endTime;
  const evaluations = await evaluateResourceEligibility({
    user,
    requirements,
    requiredStart,
    requiredEnd,
  });
  const requirementResults = buildRequirementResults(requirements, evaluations);
  const allRequirementsSatisfied = requirementResults.every(
    (requirement) => requirement.satisfied,
  );
  const aiPayload = toAiPayload({
    section,
    requiredStart,
    requiredEnd,
    requirements,
    evaluations,
  });
  const analysis = await prisma.resourceMatchAnalysis.create({
    data: {
      sectionId: section.id,
      corridorCandidateWindowId: candidateWindow.id,
      requiredStart,
      requiredEnd,
      status: "RUNNING",
      requirements: requirementResults,
      taskIdsSnapshot: input.taskIds,
      allRequirementsSatisfied,
      inputSnapshot: aiPayload,
    },
  });
  let finalized = false;

  try {
    const eligibleEvaluations = evaluations.filter((item) => item.eligibleByRules);
    let merged = evaluations.map((candidate) => ({
      ...candidate,
      availabilityProbability: null,
      predictionClass: null,
    }));
    let modelVersion = null;

    if (requirements.length && eligibleEvaluations.length) {
      const aiResult = await matchResources(aiPayload, {
        requirementCount: requirements.length,
        submittedResourceIds: new Set(
          aiPayload.candidateResources.map((resource) => resource.resourceId),
        ),
      }, {
        logContext: {
          analysisId: analysis.id,
          sectionId: section.id,
          requirementCount: requirements.length,
          candidateResourceCount: aiPayload.candidateResources.length,
        },
      });
      merged = mergeAiResults(evaluations, aiResult);
      modelVersion = aiResult.modelVersion;
    }

    const completed = await prisma.$transaction((transaction) =>
      transaction.resourceMatchAnalysis.update({
        where: { id: analysis.id },
        data: {
          status: allRequirementsSatisfied ? "SUCCEEDED" : "PARTIAL",
          modelVersion,
          candidates: {
            create: merged.map((candidate) => ({
              requirementIndex: candidate.requirementIndex,
              resourceId: candidate.resource.id,
              availabilityProbability: candidate.availabilityProbability,
              predictionClass: candidate.predictionClass,
              eligibleByRules: candidate.eligibleByRules,
              reasons: candidate.reasons,
            })),
          },
        },
        include: analysisInclude,
      }),
    );
    finalized = true;
    return completed;
  } catch (error) {
    const safeError = safeAnalysisError(error);
    if (!finalized) {
      await prisma.resourceMatchAnalysis
        .update({
          where: { id: analysis.id },
          data: {
            status: "FAILED",
            errorCode: safeError.code || "RESOURCE_MATCHING_FAILED",
            errorMessage:
              safeError.expose === true
                ? safeError.message
                : "Resource matching analysis failed",
          },
        })
        .catch(() => undefined);
    }
    throw safeError;
  }
};

export const getStoredResourceMatchAnalysis = async (user, analysisId) => {
  const analysis = await prisma.resourceMatchAnalysis.findUnique({
    where: { id: analysisId },
    include: analysisInclude,
  });
  if (!analysis) throw createHttpError(404, "Resource match analysis not found");
  if (!canAccessSection(user, analysis.section)) {
    throw createHttpError(403, "Resource match analysis is outside your access scope");
  }
  return analysis;
};
