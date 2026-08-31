import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import prisma from "../src/config/prisma.js";
import { importPrototypeData } from "../src/services/import/prototypeImportService.js";

const suffix = Date.now();
const prefix = `S9TEST_${suffix}`;
const datasetCommit = `${prefix}_COMMIT`;
let checks = 0;
let directory;

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const check = (condition, message) => {
  assert(condition, message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
};
const write = (name, content) => fs.writeFile(path.join(directory, name), content, "utf8");
const run = (options = {}) =>
  importPrototypeData({
    prisma,
    directory,
    datasetCommit,
    horizonStart: "2026-09-01",
    horizonEnd: "2026-09-07",
    timezoneOffset: "+05:30",
    ...options,
  });

const stationCsv = `station_code,station_name,ignored_extra\n${prefix}A,"Alpha, Central",kept-out\n${prefix}B,Beta,kept-out\n`;
const sectionId = `${prefix}_SEC`;
const sectionCsv = `section_id,from_station,to_station,length_km,line_type,electrified\n${sectionId},${prefix}A,${prefix}B,12.5,Double,Yes\n`;

const cleanup = async () => {
  await prisma.importJob.deleteMany({ where: { datasetCommit } });
  await prisma.maintenanceTask.deleteMany({ where: { taskId: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { assetId: { startsWith: prefix } } });
  await prisma.trainMovement.deleteMany({ where: { trainId: { startsWith: prefix } } });
  await prisma.freightForecast.deleteMany({ where: { trainId: { startsWith: prefix } } });
  await prisma.resource.deleteMany({ where: { resourceId: { startsWith: prefix } } });
  await prisma.historicalBlock.deleteMany({ where: { blockId: { startsWith: prefix } } });
  await prisma.section.deleteMany({ where: { externalId: { startsWith: prefix } } });
  await prisma.station.deleteMany({ where: { code: { startsWith: prefix } } });
};

try {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "railway-stage9-"));

  let report = await run({ only: ["stations"], dryRun: true });
  check(report.files[0].status === "FAILED" && report.files[0].errorSamples[0].code === "DATASET_FILE_MISSING", "missing CSV fails with a controlled code");
  report = await run({ dryRun: true });
  check(report.files.find((file) => file.key === "sections").errorSamples[0].code === "DEPENDENCY_IMPORT_FAILED", "critical master failure stops dependent imports");

  await write("stations.csv", "");
  report = await run({ only: ["stations"], dryRun: true });
  check(report.files[0].errorSamples[0].code === "EMPTY_CSV", "empty CSV is rejected");

  await write("stations.csv", "station_code\nONLY_CODE\n");
  report = await run({ only: ["stations"], dryRun: true });
  check(report.files[0].errorSamples[0].code === "REQUIRED_HEADER_MISSING", "missing required headers are rejected");

  const jobsBeforeDryRun = await prisma.importJob.count({ where: { datasetCommit } });
  await write("stations.csv", stationCsv);
  report = await run({ only: ["stations"], dryRun: true });
  check(report.files[0].status === "SUCCEEDED" && report.files[0].insertedRows === 2, "dry run accepts quoted CSV and ignores extra columns");
  check((await prisma.station.count({ where: { code: { startsWith: prefix } } })) === 0, "dry run performs no domain writes");
  check((await prisma.importJob.count({ where: { datasetCommit } })) === jobsBeforeDryRun, "dry run creates no import jobs");

  await write("stations.csv", `${stationCsv}${prefix}A,Duplicate,extra\n,Bad,extra\n`);
  report = await run({ only: ["stations"], dryRun: true });
  check(report.files[0].rejectedRows === 2, "duplicate IDs and missing required values become row errors");

  let unknownOnlyRejected = false;
  try {
    await run({ only: ["not_a_dataset"], dryRun: true });
  } catch (error) {
    unknownOnlyRejected = error.message.includes("Unknown --only");
  }
  check(unknownOnlyRejected, "unknown selective import names are rejected");

  await write("sections.csv", `section_id,from_station,to_station,length_km\n${prefix}_BAD,UNKNOWN,${prefix}B,abc\n`);
  report = await run({ only: ["sections"], dryRun: true });
  check(report.files[0].rejectedRows === 1, "unresolved parent references are rejected");

  await write("stations.csv", stationCsv);
  await write("sections.csv", sectionCsv);
  report = await run({ only: ["stations", "sections"] });
  check(report.totals.insertedRows === 3 && report.totals.rejectedRows === 0, "dependency-ordered station and section import succeeds");
  const alpha = await prisma.station.findUnique({ where: { code: `${prefix}A` } });
  const section = await prisma.section.findUnique({ where: { externalId: sectionId } });
  check(alpha.name === "Alpha, Central" && section.distanceKm === 12.5, "canonical station and section mappings are preserved");

  report = await run({ only: ["stations", "sections"] });
  check(report.totals.insertedRows === 0 && report.totals.updatedRows === 3, "re-import updates stable identities without duplicates");
  check((await prisma.section.count({ where: { externalId: sectionId } })) === 1, "section upsert remains idempotent");

  await write(
    "resources.csv",
    `resource_id,resource_type,skills,working_hours,base_station,availability_status,next_available_date,current_location,capacity\n${prefix}_RES,"Maintenance Crew","Track, Welding",08:00-17:00,${prefix}A,Available,2026-09-08,${sectionId},4\n${prefix}_BADRES,Unknown,,08:00-17:00,${prefix}A,Available,,${sectionId},oops\n${prefix}_BADSTATION,BCM,,08:00-17:00,UNKNOWN,Available,,${sectionId},1\n`,
  );
  report = await run({ only: ["resources"] });
  check(report.files[0].insertedRows === 1 && report.files[0].rejectedRows === 2, "resource enum/number/reference failures are isolated per row");
  const resource = await prisma.resource.findUnique({ where: { resourceId: `${prefix}_RES` } });
  check(resource.source === "IMPORTED" && resource.currentStationId === section.fromStationId && resource.skills.includes("TRACK"), "resource source, section-location policy, and normalized skills are mapped");

  await write(
    "historical_blocks.csv",
    `block_id,department,section_id,requested_duration_min,granted_duration_min,actual_duration_min,block_overrun,overrun_reason,previous_condition_poor,asset_failed_within_30_days,trains_affected,crew_size,machine_type,number_of_tasks,time_of_day,historical_productivity,output_achieved,block_date,task_type,asset_type\n${prefix}_BLK,Engineering,${sectionId},60,55,70,Yes,Weather,No,Yes,3,5,BCM,2,23,1.5,10,2026-08-31,Preventive,${prefix}_ASSETREF\n${prefix}_BADBLK,Engineering,${sectionId},60,55,70,MAYBE,,No,Yes,3,5,BCM,2,23,1.5,10,2026-08-31,Preventive,ASSET\n${prefix}_BADSEC,Engineering,UNKNOWN,60,55,70,No,,No,No,0,5,,2,23,1.5,10,2026-08-31,Preventive,ASSET\n`,
  );
  report = await run({ only: ["historical_blocks"] });
  check(report.files[0].insertedRows === 1 && report.files[0].rejectedRows === 2, "historical boolean/reference failures are tracked without stopping import");
  const block = await prisma.historicalBlock.findUnique({ where: { blockId: `${prefix}_BLK` } });
  check(block.historicalFeatures.assetReference === `${prefix}_ASSETREF` && block.blockOverrun, "historical core fields and feature JSON are queryable");

  await write(
    "trains.csv",
    `train_id,train_class,priority_category,direction,operating_days,section_id,entry_time,occupancy_duration_min,expected_exit_time,specific_date\n${prefix}_ISO,Express,1,UP,Daily,${sectionId},2026-09-01T10:00:00+05:30,30,2026-09-01T10:30:00+05:30,\n${prefix}_REC,Passenger,2,DN,Daily,${sectionId},23:50,20,00:10,\n${prefix}_TUTH,Passenger,2,UP,TuThSa,${sectionId},08:00,20,08:20,\n${prefix}_SPEC,Express,1,UP,Specific,${sectionId},12:00,15,12:15,\n${prefix}_SPECOK,Express,1,UP,Specific,${sectionId},12:00,15,12:15,2026-09-03\n${prefix}_BADSEC,Express,1,UP,Daily,UNKNOWN,12:00,15,12:15,\n${prefix}_BADEXIT,Express,1,UP,Daily,${sectionId},2026-09-01T10:00:00+05:30,30,2026-09-01T09:00:00+05:30,\n`,
  );
  report = await run({ only: ["trains"] });
  check(report.files[0].insertedRows === 4 && report.files[0].rejectedRows === 3, "DateTime, recurrence, Specific, section, and exit validation behave correctly");
  const recurring = await prisma.trainMovement.findMany({ where: { trainId: `${prefix}_REC` }, orderBy: { entryTime: "asc" } });
  const localEntry = new Date(recurring[0].entryTime.getTime() + 330 * 60_000);
  const localExit = new Date(recurring[0].exitTime.getTime() + 330 * 60_000);
  check(recurring.length === 7 && localExit.getUTCDate() !== localEntry.getUTCDate(), "daily recurrence expands once per horizon day and crosses midnight safely");
  check((await prisma.trainMovement.count({ where: { trainId: `${prefix}_TUTH` } })) === 3, "TuThSa recurrence expands on the expected horizon days");

  await write(
    "goods_forecast.csv",
    `train_id,direction,operating_days,section_id,entry_time,occupancy_duration_min,expected_exit_time,confidence,forecast_generated_at\n${prefix}_FRC,DN,MWF,${sectionId},01:00,45,01:45,0.8,2026-08-31T00:00:00Z\n${prefix}_BADFRC,DN,Daily,${sectionId},01:00,45,01:45,1.5,2026-08-31T00:00:00Z\n`,
  );
  report = await run({ only: ["goods_forecast"] });
  check(report.files[0].insertedRows === 1 && report.files[0].rejectedRows === 1, "freight confidence validation is row-level");
  check((await prisma.freightForecast.count({ where: { trainId: `${prefix}_FRC` } })) === 3, "MWF freight recurrence expands deterministically");

  await prisma.asset.create({
    data: {
      assetId: `${prefix}_ASSET`,
      department: "ENGINEERING",
      assetType: "TRACK",
      sectionId: section.id,
      sourceSystem: "TMS",
    },
  });
  await write(
    "tms.csv",
    `task_id,asset_id,section_id,work_type,defect_severity,due_date,estimated_duration_min,earliest_start,latest_finish,machine_required,department\n${prefix}_TASK,${prefix}_ASSET,${sectionId},Tamping,High,2026-09-02,60,2026-09-01,2026-09-03,Tamping Machine,TRD\n${prefix}_BADTASK,UNKNOWN,${sectionId},Tamping,High,2026-09-02,60,2026-09-01,2026-09-03,,Engineering\n${prefix}_BADDATE,${prefix}_ASSET,${sectionId},Tamping,High,not-a-date,60,2026-09-01,2026-09-03,,Engineering\n`,
  );
  report = await run({ only: ["tms"] });
  check(report.files[0].insertedRows === 1 && report.files[0].rejectedRows === 2, "maintenance import requires a real asset and isolates invalid dates");
  const task = await prisma.maintenanceTask.findUnique({ where: { taskId: `${prefix}_TASK` } });
  check(task.requestedByUserId === null && task.sourceSystem === "TMS" && task.department === "ENGINEERING", "maintenance file fixes source/department and imported requester remains nullable");

  const partialJob = await prisma.importJob.findFirst({
    where: { datasetCommit, importType: "TMS" },
    orderBy: { id: "desc" },
    include: { errors: true },
  });
  check(partialJob.status === "PARTIAL" && partialJob.errors.length === 2 && partialJob.errors.some((error) => error.rawData.asset_id === "UNKNOWN"), "ImportJob counters and raw row errors are persisted");

  report = await run({ only: ["stations"] });
  check(report.files.length === 1 && report.files[0].key === "stations", "selective --only import does not require unrelated CSV files");

  console.log(`Stage 9 verification passed (${checks} checks).`);
} finally {
  if (directory) await fs.rm(directory, { recursive: true, force: true });
  await cleanup().catch((error) => console.error(`Cleanup warning: ${error.message}`));
  await prisma.$disconnect();
}
