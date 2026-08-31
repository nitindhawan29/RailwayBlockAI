import path from "node:path";
import prisma from "../src/config/prisma.js";
import { readCsvFile, validateRequiredHeaders } from "../src/services/import/csvReader.js";
import { expandTrafficOccurrences } from "../src/services/import/datasetImporters.js";
import { ImportRowError } from "../src/services/import/importUtils.js";
import { PROTOTYPE_DATA_MANIFEST } from "../src/services/import/prototypeDataManifest.js";

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};
const directory = option("--dir");
const datasetCommit = option("--dataset-commit") || process.env.PROTOTYPE_DATASET_COMMIT;
const horizonStart = option("--horizon-start") || process.env.PROTOTYPE_HORIZON_START || process.env.IMPORT_HORIZON_START;
const horizonEnd = option("--horizon-end") || process.env.PROTOTYPE_HORIZON_END || process.env.IMPORT_HORIZON_END;
const timezoneOffset = option("--timezone-offset") || process.env.IMPORT_TIMEZONE_OFFSET || "+05:30";

if (!directory || !datasetCommit || !horizonStart || !horizonEnd) {
  throw new Error("--dir, --dataset-commit, --horizon-start, and --horizon-end are required");
}

const read = async (key) => {
  const config = PROTOTYPE_DATA_MANIFEST[key];
  const csv = await readCsvFile(path.resolve(directory), config.fileName);
  validateRequiredHeaders(csv.headers, config.requiredHeaders, config.fileName);
  return csv.rows.map((row) => row.data);
};
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const countValues = async (values, counter) => {
  let count = 0;
  for (let index = 0; index < values.length; index += 500) {
    count += await counter(values.slice(index, index + 500));
  }
  return count;
};

try {
  const [stationRows, sectionRows, resourceRows, blockRows, trainRows, freightRows] = await Promise.all([
    read("stations"),
    read("sections"),
    read("resources"),
    read("historical_blocks"),
    read("trains"),
    read("goods_forecast"),
  ]);
  const stationCodes = stationRows.map((row) => row.station_code.trim().toUpperCase());
  const sectionIds = sectionRows.map((row) => row.section_id.trim().toUpperCase());
  const resourceIds = resourceRows.map((row) => row.resource_id.trim().toUpperCase());
  const blockIds = blockRows.map((row) => row.block_id.trim().toUpperCase());
  const stationCount = await prisma.station.count({ where: { code: { in: stationCodes } } });
  const sectionCount = await prisma.section.count({ where: { externalId: { in: sectionIds } } });
  const resourceCount = await countValues(resourceIds, (chunk) => prisma.resource.count({ where: { resourceId: { in: chunk }, source: "IMPORTED" } }));
  const blockCount = await countValues(blockIds, (chunk) => prisma.historicalBlock.count({ where: { blockId: { in: chunk } } }));
  assert(stationCount === new Set(stationCodes).size, "Imported station count does not match the dataset");
  assert(sectionCount === new Set(sectionIds).size, "Imported section count does not match the dataset");
  assert(resourceCount === new Set(resourceIds).size, "Imported resource count/source does not match the dataset");
  assert(blockCount === new Set(blockIds).size, "Historical block count does not match the dataset");

  const trafficContext = { horizonStart, horizonEnd, timezoneOffset };
  const expectedOccurrences = (rows) =>
    rows.reduce((total, row) => {
      try {
        return total + expandTrafficOccurrences(row, trafficContext).length;
      } catch (error) {
        if (error instanceof ImportRowError && error.code === "SPECIFIC_OPERATING_DATE_MISSING") return total;
        throw error;
      }
    }, 0);
  const trainIds = trainRows.map((row) => row.train_id.trim());
  const freightIds = freightRows.map((row) => row.train_id.trim());
  const movementCount = await countValues(trainIds, (chunk) => prisma.trainMovement.count({ where: { trainId: { in: chunk }, source: "TIMETABLE" } }));
  const forecastCount = await countValues(freightIds, (chunk) => prisma.freightForecast.count({ where: { trainId: { in: chunk }, source: "GOODS_FORECAST" } }));
  assert(movementCount === expectedOccurrences(trainRows), "Expanded train movement count does not match the recurrence policy");
  assert(forecastCount === expectedOccurrences(freightRows), "Expanded freight forecast count does not match the recurrence policy");

  const jobs = await prisma.importJob.findMany({
    where: { datasetCommit },
    orderBy: { id: "desc" },
    include: { _count: { select: { errors: true } } },
  });
  const latest = new Map();
  for (const job of jobs) if (!latest.has(job.importType)) latest.set(job.importType, job);
  assert(latest.size === 9, "Latest import jobs do not cover all nine dataset types");
  for (const job of latest.values()) {
    assert(job.status !== "RUNNING" && job.status !== "PENDING", `${job.importType} job did not finish`);
    assert(job.rejectedRows === job._count.errors, `${job.importType} rejected/error counters differ`);
  }
  assert(latest.get("TMS").status === "FAILED" && latest.get("TMS").rejectedRows === 10000, "TMS incomplete assets were not recorded safely");
  assert(latest.get("SMMS").status === "FAILED" && latest.get("SMMS").rejectedRows === 10000, "SMMS incomplete assets were not recorded safely");
  assert(latest.get("TDMS").status === "FAILED" && latest.get("TDMS").rejectedRows === 10000, "TDMS incomplete assets were not recorded safely");
  assert(latest.get("TRAINS").rejectedRows === 2052, "Train Specific-date rejection count changed");
  assert(latest.get("GOODS_FORECAST").rejectedRows === 2025, "Freight Specific-date rejection count changed");

  console.log(
    JSON.stringify(
      {
        verified: true,
        datasetCommit,
        canonicalRecords: {
          stations: stationCount,
          sections: sectionCount,
          trainMovements: movementCount,
          freightForecasts: forecastCount,
          resources: resourceCount,
          historicalBlocks: blockCount,
        },
        latestJobs: [...latest.values()].map(({ importType, status, totalRows, insertedRows, updatedRows, rejectedRows }) => ({
          importType,
          status,
          totalRows,
          insertedRows,
          updatedRows,
          rejectedRows,
        })),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}
