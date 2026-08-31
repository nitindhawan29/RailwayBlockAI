import path from "node:path";
import { CsvDataError, readCsvFile, validateRequiredHeaders } from "./csvReader.js";
import { createImportContext } from "./datasetImporters.js";
import { DATASET_IMPORTERS } from "./importers.js";
import { ImportRowError, requiredString } from "./importUtils.js";
import {
  PROTOTYPE_DATA_MANIFEST,
  PROTOTYPE_IMPORT_ORDER,
} from "./prototypeDataManifest.js";

const IMPORT_KEYS = new Set(PROTOTYPE_IMPORT_ORDER);
const IMPORT_DEPENDENCIES = {
  sections: ["stations"],
  tms: ["sections"],
  smms: ["sections"],
  tdms: ["sections"],
  trains: ["sections"],
  goods_forecast: ["sections"],
  resources: ["stations", "sections"],
  historical_blocks: ["sections"],
};

const validateOptions = ({ directory, only, horizonStart, horizonEnd, timezoneOffset }) => {
  if (!directory) throw new Error("--dir is required");
  const unknown = only.filter((key) => !IMPORT_KEYS.has(key));
  if (unknown.length) throw new Error(`Unknown --only dataset key(s): ${unknown.join(", ")}`);
  if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(timezoneOffset)) {
    throw new Error("--timezone-offset must use ±HH:mm (for example +05:30)");
  }
  if ((horizonStart && !horizonEnd) || (!horizonStart && horizonEnd)) {
    throw new Error("--horizon-start and --horizon-end must be provided together");
  }
  if (horizonStart) {
    const start = requiredString(horizonStart, "horizonStart");
    const end = requiredString(horizonEnd, "horizonEnd");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      throw new Error("Import horizon must be valid YYYY-MM-DD values with start <= end");
    }
    const days = (new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86_400_000;
    if (days > 366) throw new Error("Import horizon cannot exceed 366 days");
  }
};

const errorDetails = (error) => ({
  code:
    error instanceof ImportRowError || error instanceof CsvDataError
      ? error.code
      : "IMPORT_WRITE_ERROR",
  message: error.message || "Unknown import error",
});

const persistError = async (prisma, jobId, rowNumber, error, rawData) => {
  const details = errorDetails(error);
  await prisma.importError.create({
    data: {
      importJobId: jobId,
      rowNumber,
      errorCode: details.code,
      message: details.message.slice(0, 2000),
      rawData: rawData || undefined,
    },
  });
};

const finishJob = async (prisma, id, counts) => {
  const accepted = counts.insertedRows + counts.updatedRows + counts.skippedRows;
  const status = counts.rejectedRows === 0 ? "SUCCEEDED" : accepted > 0 ? "PARTIAL" : "FAILED";
  await prisma.importJob.update({
    where: { id },
    data: { ...counts, status, completedAt: new Date() },
  });
  return status;
};

const importOneFile = async ({ key, directory, datasetCommit, dryRun, context }) => {
  const config = PROTOTYPE_DATA_MANIFEST[key];
  let job = null;
  if (!dryRun) {
    job = await context.prisma.importJob.create({
      data: {
        importType: config.importType,
        fileName: config.fileName,
        datasetCommit,
        status: "RUNNING",
        startedAt: new Date(),
      },
    });
  }

  let csv;
  try {
    csv = await readCsvFile(directory, config.fileName);
    validateRequiredHeaders(csv.headers, config.requiredHeaders, config.fileName);
  } catch (error) {
    if (job) {
      await persistError(context.prisma, job.id, null, error, { fileName: config.fileName });
      await context.prisma.importJob.update({
        where: { id: job.id },
        data: { status: "FAILED", rejectedRows: 1, completedAt: new Date() },
      });
    }
    return {
      key,
      importType: config.importType,
      fileName: config.fileName,
      jobId: job?.id || null,
      status: "FAILED",
      totalRows: 0,
      insertedRows: 0,
      updatedRows: 0,
      skippedRows: 0,
      rejectedRows: 1,
      errorSamples: [errorDetails(error)],
    };
  }

  const counts = {
    totalRows: csv.rows.length,
    insertedRows: 0,
    updatedRows: 0,
    skippedRows: 0,
    rejectedRows: 0,
  };
  const errorSamples = [];
  const seenStableIds = new Set();
  const importer = DATASET_IMPORTERS[key];

  for (const row of csv.rows) {
    try {
      const stableValue = requiredString(row.data[config.stableId], config.stableId).toUpperCase();
      if (seenStableIds.has(stableValue)) {
        throw new ImportRowError("DUPLICATE_STABLE_ID", `Duplicate ${config.stableId}: ${stableValue}`);
      }
      seenStableIds.add(stableValue);
      const result = await importer(row.data, context);
      counts[`${result}Rows`] += 1;
    } catch (error) {
      counts.rejectedRows += 1;
      const details = { rowNumber: row.rowNumber, ...errorDetails(error) };
      if (errorSamples.length < 20) errorSamples.push(details);
      if (job) await persistError(context.prisma, job.id, row.rowNumber, error, row.data);
    }
  }

  const status = dryRun
    ? counts.rejectedRows === 0
      ? "SUCCEEDED"
      : counts.insertedRows + counts.updatedRows + counts.skippedRows > 0
        ? "PARTIAL"
        : "FAILED"
    : await finishJob(context.prisma, job.id, counts);

  return {
    key,
    importType: config.importType,
    fileName: config.fileName,
    jobId: job?.id || null,
    status,
    ...counts,
    errorSamples,
  };
};

const dependencyFailure = async ({ key, failedDependencies, datasetCommit, dryRun, context }) => {
  const config = PROTOTYPE_DATA_MANIFEST[key];
  const error = new ImportRowError(
    "DEPENDENCY_IMPORT_FAILED",
    `Skipped because critical import(s) failed: ${failedDependencies.join(", ")}`,
  );
  let job = null;
  if (!dryRun) {
    job = await context.prisma.importJob.create({
      data: {
        importType: config.importType,
        fileName: config.fileName,
        datasetCommit,
        status: "FAILED",
        rejectedRows: 1,
        startedAt: new Date(),
        completedAt: new Date(),
      },
    });
    await persistError(context.prisma, job.id, null, error, { failedDependencies });
  }
  return {
    key,
    importType: config.importType,
    fileName: config.fileName,
    jobId: job?.id || null,
    status: "FAILED",
    totalRows: 0,
    insertedRows: 0,
    updatedRows: 0,
    skippedRows: 0,
    rejectedRows: 1,
    errorSamples: [errorDetails(error)],
  };
};

export const importPrototypeData = async ({
  prisma,
  directory,
  dryRun = false,
  only = [],
  datasetCommit = null,
  horizonStart = null,
  horizonEnd = null,
  timezoneOffset = "+05:30",
}) => {
  const normalizedOnly = only.map((key) => key.trim().toLowerCase()).filter(Boolean);
  const selected = normalizedOnly.length
    ? PROTOTYPE_IMPORT_ORDER.filter((key) => normalizedOnly.includes(key))
    : [...PROTOTYPE_IMPORT_ORDER];
  validateOptions({ directory, only: normalizedOnly, horizonStart, horizonEnd, timezoneOffset });

  const context = await createImportContext({
    prisma,
    dryRun,
    horizonStart,
    horizonEnd,
    timezoneOffset,
  });
  const files = [];
  const results = new Map();
  for (const key of selected) {
    const failedDependencies = (IMPORT_DEPENDENCIES[key] || []).filter(
      (dependency) => results.get(dependency)?.status === "FAILED",
    );
    const result = failedDependencies.length
      ? await dependencyFailure({ key, failedDependencies, datasetCommit, dryRun, context })
      : await importOneFile({ key, directory: path.resolve(directory), datasetCommit, dryRun, context });
    files.push(result);
    results.set(key, result);
  }

  const totals = files.reduce(
    (accumulator, item) => {
      for (const field of ["totalRows", "insertedRows", "updatedRows", "skippedRows", "rejectedRows"]) {
        accumulator[field] += item[field];
      }
      return accumulator;
    },
    { totalRows: 0, insertedRows: 0, updatedRows: 0, skippedRows: 0, rejectedRows: 0 },
  );

  return {
    directory: path.resolve(directory),
    dryRun,
    datasetCommit,
    horizon: horizonStart ? { start: horizonStart, end: horizonEnd, timezoneOffset } : null,
    files,
    totals,
  };
};
