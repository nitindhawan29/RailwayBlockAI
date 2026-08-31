import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";

export class CsvDataError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "CsvDataError";
    this.code = code;
    this.details = details;
  }
}

export const readCsvFile = async (directory, fileName) => {
  const filePath = path.resolve(directory, fileName);
  let content;

  try {
    content = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new CsvDataError(
        "DATASET_FILE_MISSING",
        `Required dataset file is missing: ${fileName}`,
        { fileName },
      );
    }
    throw error;
  }

  let records;
  try {
    records = parse(content, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: false,
    });
  } catch (error) {
    throw new CsvDataError("CSV_PARSE_ERROR", `${fileName}: ${error.message}`, {
      fileName,
    });
  }

  if (!records.length) {
    throw new CsvDataError("EMPTY_CSV", `Dataset file is empty: ${fileName}`, {
      fileName,
    });
  }

  const headers = records[0].map((header) => String(header).trim());
  if (!headers.length || headers.some((header) => !header)) {
    throw new CsvDataError(
      "INVALID_CSV_HEADERS",
      `Dataset has invalid headers: ${fileName}`,
      { fileName, headers },
    );
  }
  if (new Set(headers).size !== headers.length) {
    throw new CsvDataError(
      "DUPLICATE_CSV_HEADER",
      `Dataset has duplicate headers: ${fileName}`,
      { fileName, headers },
    );
  }

  const rows = records.slice(1).map((values, index) => ({
    rowNumber: index + 2,
    data: Object.fromEntries(
      headers.map((header, columnIndex) => [header, values[columnIndex] ?? ""]),
    ),
  }));

  return { filePath, headers, rows };
};

export const validateRequiredHeaders = (headers, requiredHeaders, fileName) => {
  const missingHeaders = requiredHeaders.filter(
    (header) => !headers.includes(header),
  );
  if (missingHeaders.length) {
    throw new CsvDataError(
      "REQUIRED_HEADER_MISSING",
      `${fileName} is missing required headers: ${missingHeaders.join(", ")}`,
      { fileName, missingHeaders },
    );
  }
  return headers.filter((header) => !requiredHeaders.includes(header));
};
