import { hasResourceConflict } from "./planningConflictService.js";

const asArray = (value) => (Array.isArray(value) ? value : []);

const compareCandidates = (left, right) => {
  const leftProbability =
    typeof left.availabilityProbability === "number"
      ? left.availabilityProbability
      : Number.NEGATIVE_INFINITY;
  const rightProbability =
    typeof right.availabilityProbability === "number"
      ? right.availabilityProbability
      : Number.NEGATIVE_INFINITY;
  return rightProbability - leftProbability || left.resourceId - right.resourceId;
};

export const allocateBaselineResources = ({
  resourceMatchAnalysis,
  selectedBlocks,
  startTime,
  endTime,
}) => {
  const requirements = asArray(resourceMatchAnalysis.requirements).sort(
    (left, right) => left.requirementIndex - right.requirementIndex,
  );
  if (!requirements.length) return { ok: true, resources: [] };

  const selected = [];
  const selectedIds = new Set();
  let conflictObserved = false;

  for (const requirement of requirements) {
    const candidates = resourceMatchAnalysis.candidates
      .filter(
        (candidate) =>
          candidate.requirementIndex === requirement.requirementIndex &&
          candidate.eligibleByRules,
      )
      .sort(compareCandidates);

    if (candidates.length < requirement.quantity) {
      return { ok: false, reasonCode: "NO_AVAILABLE_RESOURCE" };
    }

    let assigned = 0;
    for (const candidate of candidates) {
      if (selectedIds.has(candidate.resourceId)) continue;
      if (
        hasResourceConflict(
          selectedBlocks,
          candidate.resourceId,
          startTime,
          endTime,
        )
      ) {
        conflictObserved = true;
        continue;
      }
      selected.push({
        resourceId: candidate.resourceId,
        publicResourceId: candidate.resource.resourceId,
        availabilityProbability: candidate.availabilityProbability,
      });
      selectedIds.add(candidate.resourceId);
      assigned += 1;
      if (assigned === requirement.quantity) break;
    }

    if (assigned < requirement.quantity) {
      return {
        ok: false,
        reasonCode: conflictObserved
          ? "RESOURCE_CONFLICT"
          : "NO_AVAILABLE_RESOURCE",
      };
    }
  }

  return { ok: true, resources: selected };
};
