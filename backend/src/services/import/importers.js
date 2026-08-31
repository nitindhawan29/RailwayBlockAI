import { importFreightForecastRow } from "./freightForecastImporter.js";
import { importHistoricalBlockRow } from "./historicalBlockImporter.js";
import { importSmmsRow, importTdmsRow, importTmsRow } from "./maintenanceImporter.js";
import { importResourceRow } from "./resourceImporter.js";
import { importSectionRow } from "./sectionImporter.js";
import { importStationRow } from "./stationImporter.js";
import { importTrainMovementRow } from "./trainMovementImporter.js";

export const DATASET_IMPORTERS = {
  stations: importStationRow,
  sections: importSectionRow,
  tms: importTmsRow,
  smms: importSmmsRow,
  tdms: importTdmsRow,
  trains: importTrainMovementRow,
  goods_forecast: importFreightForecastRow,
  resources: importResourceRow,
  historical_blocks: importHistoricalBlockRow,
};
