import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  readCsvFile,
  validateRequiredHeaders,
} from "../src/services/import/csvReader.js";
import {
  ImportRowError,
  isNullishValue,
  parseBooleanValue,
  parseDateValue,
  parseFloatValue,
  parseInteger,
  parseTimeRangeValue,
  parseTimeValue,
} from "../src/services/import/importUtils.js";
import {
  PROTOTYPE_DATA_MANIFEST,
  PROTOTYPE_IMPORT_ORDER,
} from "../src/services/import/prototypeDataManifest.js";

const getArgument = (name, argv = process.argv.slice(2)) => {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
};

const increment = (object, key) => {
  object[key] = (object[key] || 0) + 1;
};

const validateProfileValue = (kind, value, fieldName) => {
  const options = { nullable: true };
  if (kind === "booleans") parseBooleanValue(value, fieldName, options);
  if (kind === "integers") parseInteger(value, fieldName, options);
  if (kind === "floats") parseFloatValue(value, fieldName, options);
  if (kind === "dates") parseDateValue(value, fieldName, options);
  if (kind === "times") parseTimeValue(value, fieldName, options);
  if (kind === "timeRanges") parseTimeRangeValue(value, fieldName, options);
};

const buildFileReport = async (directory, key, config) => {
  const { headers, rows } = await readCsvFile(directory, config.fileName);
  const extraColumns = validateRequiredHeaders(
    headers,
    config.requiredHeaders,
    config.fileName,
  );
  const missingRequiredValues = Object.fromEntries(
    config.requiredFields.map((field) => [field, 0]),
  );
  const stableIds = new Map();
  const invalidValues = {};
  const distributions = {};

  for (const { data } of rows) {
    for (const field of config.requiredFields) {
      if (isNullishValue(data[field])) missingRequiredValues[field] += 1;
    }
    const stableId = String(data[config.stableId] || "").trim().toUpperCase();
    if (stableId) stableIds.set(stableId, (stableIds.get(stableId) || 0) + 1);

    for (const kind of [
      "booleans",
      "integers",
      "floats",
      "dates",
      "times",
      "timeRanges",
    ]) {
      for (const field of config.profile[kind] || []) {
        try {
          validateProfileValue(kind, data[field], field);
        } catch (error) {
          if (!(error instanceof ImportRowError)) throw error;
          increment(invalidValues, field);
        }
      }
    }
    for (const field of config.profile.enums || []) {
      const value = isNullishValue(data[field])
        ? "<NULL>"
        : String(data[field]).trim();
      distributions[field] ||= {};
      increment(distributions[field], value);
    }
  }

  return {
    key,
    fileName: config.fileName,
    rowCount: rows.length,
    headers,
    extraColumns,
    missingRequiredValues,
    duplicateStableIds: [...stableIds.entries()]
      .filter(([, count]) => count > 1)
      .map(([value, count]) => ({ value, count })),
    invalidValues,
    distributions,
    rows,
  };
};

const unresolvedValues = (rows, field, knownValues) => [
  ...new Set(
    rows
      .map(({ data }) => String(data[field] || "").trim().toUpperCase())
      .filter((value) => value && !knownValues.has(value)),
  ),
];

export const profilePrototypeData = async (directory) => {
  if (!directory) throw new Error("--dir is required");
  const resolvedDirectory = path.resolve(directory);
  const fileReports = {};

  for (const key of PROTOTYPE_IMPORT_ORDER) {
    fileReports[key] = await buildFileReport(
      resolvedDirectory,
      key,
      PROTOTYPE_DATA_MANIFEST[key],
    );
  }

  const stationCodes = new Set(
    fileReports.stations.rows.map(({ data }) =>
      String(data.station_code).trim().toUpperCase(),
    ),
  );
  const sectionIds = new Set(
    fileReports.sections.rows.map(({ data }) =>
      String(data.section_id).trim().toUpperCase(),
    ),
  );
  const references = {
    sections: {
      unresolvedFromStations: unresolvedValues(
        fileReports.sections.rows,
        "from_station",
        stationCodes,
      ),
      unresolvedToStations: unresolvedValues(
        fileReports.sections.rows,
        "to_station",
        stationCodes,
      ),
    },
  };

  for (const key of [
    "tms",
    "smms",
    "tdms",
    "trains",
    "goods_forecast",
    "historical_blocks",
  ]) {
    references[key] = {
      unresolvedSections: unresolvedValues(
        fileReports[key].rows,
        "section_id",
        sectionIds,
      ),
    };
  }
  references.resources = {
    unresolvedBaseStations: unresolvedValues(
      fileReports.resources.rows,
      "base_station",
      stationCodes,
    ),
    unresolvedCurrentSections: unresolvedValues(
      fileReports.resources.rows,
      "current_location",
      sectionIds,
    ),
  };

  const specificScheduleIssues = {};
  for (const key of ["trains", "goods_forecast"]) {
    specificScheduleIssues[key] = fileReports[key].rows.filter(
      ({ data }) =>
        String(data.operating_days).trim().toUpperCase() === "SPECIFIC" &&
        isNullishValue(data.specific_date),
    ).length;
  }

  return {
    directory: resolvedDirectory,
    files: Object.fromEntries(
      Object.entries(fileReports).map(([key, report]) => [
        key,
        {
          fileName: report.fileName,
          rowCount: report.rowCount,
          headers: report.headers,
          extraColumns: report.extraColumns,
          missingRequiredValues: report.missingRequiredValues,
          duplicateStableIds: report.duplicateStableIds,
          invalidValues: report.invalidValues,
          distributions: report.distributions,
        },
      ]),
    ),
    references,
    specificScheduleIssues,
    maintenanceAssetReferences: Object.fromEntries(
      ["tms", "smms", "tdms"].map((key) => [
        key,
        new Set(
          fileReports[key].rows.map(({ data }) =>
            String(data.asset_id).trim().toUpperCase(),
          ),
        ).size,
      ]),
    ),
  };
};

const isMain =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  try {
    const report = await profilePrototypeData(getArgument("--dir"));
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(`${error.code ? `${error.code}: ` : ""}${error.message}`);
    process.exitCode = 1;
  }
}
