import { importMaintenance } from "./datasetImporters.js";

export const importTmsRow = (row, context) => importMaintenance(row, context, "tms");
export const importSmmsRow = (row, context) => importMaintenance(row, context, "smms");
export const importTdmsRow = (row, context) => importMaintenance(row, context, "tdms");
