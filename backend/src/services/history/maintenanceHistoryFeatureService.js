import prisma from "../../config/prisma.js";

export const FASTAPI_HISTORICAL_PRODUCTIVITY_DEFAULT = 0.8;

const validProductivity = (value) =>
  typeof value === "number" && Number.isFinite(value);

export const getHistoricalProductivityFeature = async (
  { sectionId, department },
  { prismaClient = prisma } = {},
) => {
  const blocks = await prismaClient.historicalBlock.findMany({
    where: { sectionId, department },
    select: { id: true, blockDate: true, historicalFeatures: true },
    orderBy: [
      { blockDate: { sort: "desc", nulls: "last" } },
      { id: "desc" },
    ],
  });
  const latest = blocks.find((block) =>
    validProductivity(block.historicalFeatures?.historicalProductivity),
  );

  if (latest) {
    return {
      value: latest.historicalFeatures.historicalProductivity,
      source: "LATEST_SECTION_DEPARTMENT_HISTORY",
      historicalBlockId: latest.id,
    };
  }

  return {
    value: FASTAPI_HISTORICAL_PRODUCTIVITY_DEFAULT,
    source: "FASTAPI_CONTRACT_DEFAULT",
    historicalBlockId: null,
  };
};
