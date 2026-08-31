import prisma from "../src/config/prisma.js";
import { importPrototypeData } from "../src/services/import/prototypeImportService.js";

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};

const directory = option("--dir");
const only = (option("--only") || "").split(",").filter(Boolean);

try {
  const report = await importPrototypeData({
    prisma,
    directory,
    dryRun: args.includes("--dry-run"),
    only,
    datasetCommit: option("--dataset-commit") || process.env.PROTOTYPE_DATASET_COMMIT || null,
    horizonStart:
      option("--horizon-start") ||
      process.env.PROTOTYPE_HORIZON_START ||
      process.env.IMPORT_HORIZON_START ||
      null,
    horizonEnd:
      option("--horizon-end") ||
      process.env.PROTOTYPE_HORIZON_END ||
      process.env.IMPORT_HORIZON_END ||
      null,
    timezoneOffset: option("--timezone-offset") || process.env.IMPORT_TIMEZONE_OFFSET || "+05:30",
  });
  console.log(JSON.stringify(report, null, 2));
  if (report.totals.rejectedRows > 0) process.exitCode = 2;
} catch (error) {
  console.error(JSON.stringify({ error: error.message }, null, 2));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
