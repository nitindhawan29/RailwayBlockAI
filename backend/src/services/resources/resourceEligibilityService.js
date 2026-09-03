import prisma from "../../config/prisma.js";
import { getResourceAccessWhere } from "../../utils/accessScope.js";

const resourceInclude = {
  baseStation: true,
  currentStation: true,
  availability: {
    orderBy: [{ availableFrom: "asc" }, { id: "asc" }],
  },
};

const evaluateResource = (resource, requirement, requiredStart, requiredEnd) => {
  const reasons = [];
  if (!resource.isActive) reasons.push("RESOURCE_INACTIVE");
  if (resource.status === "OUT_OF_SERVICE") reasons.push("OUT_OF_SERVICE");
  if (
    requirement.resourceType === "MAINTENANCE_CREW" &&
    resource.capacity < requirement.minimumCapacity
  ) {
    reasons.push("INSUFFICIENT_CAPACITY");
  }
  const fullyCovered = resource.availability.some(
    (interval) =>
      interval.availableFrom <= requiredStart && interval.availableTo >= requiredEnd,
  );
  if (!fullyCovered) reasons.push("AVAILABILITY_NOT_COVERED");

  return {
    requirementIndex: requirement.requirementIndex,
    resource,
    eligibleByRules: reasons.length === 0,
    reasons,
  };
};

export const evaluateResourceEligibility = async ({
  user,
  requirements,
  requiredStart,
  requiredEnd,
}) => {
  const evaluations = [];

  for (const requirement of requirements) {
    const resources = await prisma.resource.findMany({
      where: {
        AND: [
          getResourceAccessWhere(user),
          { resourceType: requirement.resourceType },
          {
            OR: [
              { department: requirement.department },
              { department: null },
            ],
          },
        ],
      },
      include: resourceInclude,
      orderBy: [{ resourceId: "asc" }, { id: "asc" }],
    });

    evaluations.push(
      ...resources.map((resource) =>
        evaluateResource(resource, requirement, requiredStart, requiredEnd),
      ),
    );
  }

  return evaluations;
};

export const buildRequirementResults = (requirements, evaluations) =>
  requirements.map((requirement) => {
    const hardEligibleCount = new Set(
      evaluations
        .filter(
          (candidate) =>
            candidate.requirementIndex === requirement.requirementIndex &&
            candidate.eligibleByRules,
        )
        .map((candidate) => candidate.resource.id),
    ).size;
    return {
      ...requirement,
      hardEligibleCount,
      satisfied: hardEligibleCount >= requirement.quantity,
    };
  });
