import bcrypt from "bcryptjs";
import prisma from "../src/config/prisma.js";

async function main() {
  const demoPassword = process.env.DEMO_USER_PASSWORD;

  if (!demoPassword) {
    throw new Error("DEMO_USER_PASSWORD is required to seed demo users");
  }

  const passwordHash = await bcrypt.hash(demoPassword, 12);

  const demoUsers = [
    {
      name: "Admin User",
      email: "admin@example.com",
      role: "ADMIN",
      department: null,
      division: null,
      zone: null,
    },
    {
      name: "Bhopal Controller",
      email: "controller@example.com",
      role: "CONTROLLER",
      department: null,
      division: "Bhopal",
      zone: "WCR",
    },
    {
      name: "Engineering User",
      email: "engineering.user@example.com",
      role: "DEPARTMENT_USER",
      department: "ENGINEERING",
      division: "Bhopal",
      zone: "WCR",
    },
    {
      name: "S&T User",
      email: "st.user@example.com",
      role: "DEPARTMENT_USER",
      department: "ST",
      division: "Bhopal",
      zone: "WCR",
    },
    {
      name: "TRD User",
      email: "trd.user@example.com",
      role: "DEPARTMENT_USER",
      department: "TRD",
      division: "Bhopal",
      zone: "WCR",
    },
  ];

  await Promise.all(
    demoUsers.map(({ email, ...profile }) =>
      prisma.user.upsert({
        where: { email },
        update: {
          ...profile,
          passwordHash,
          isActive: true,
        },
        create: {
          email,
          ...profile,
          passwordHash,
        },
      }),
    ),
  );

  const bpl = await prisma.station.upsert({
    where: { code: "BPL" },
    update: {},
    create: {
      code: "BPL",
      name: "Bhopal Junction",
      division: "Bhopal",
      zone: "West Central Railway",
    },
  });

  const rkmp = await prisma.station.upsert({
    where: { code: "RKMP" },
    update: {},
    create: {
      code: "RKMP",
      name: "Rani Kamlapati",
      division: "Bhopal",
      zone: "West Central Railway",
    },
  });

  const vid = await prisma.station.upsert({
    where: { code: "VID" },
    update: {},
    create: {
      code: "VID",
      name: "Vidisha",
      division: "Bhopal",
      zone: "West Central Railway",
    },
  });

  const bplRkmp = await prisma.section.upsert({
    where: {
      fromStationId_toStationId: {
        fromStationId: bpl.id,
        toStationId: rkmp.id,
      },
    },
    update: {},
    create: {
      name: "Bhopal - Rani Kamlapati",
      fromStationId: bpl.id,
      toStationId: rkmp.id,
      distanceKm: 7,
    },
  });

  const bplVid = await prisma.section.upsert({
    where: {
      fromStationId_toStationId: {
        fromStationId: bpl.id,
        toStationId: vid.id,
      },
    },
    update: {},
    create: {
      name: "Bhopal - Vidisha",
      fromStationId: bpl.id,
      toStationId: vid.id,
      distanceKm: 56,
    },
  });

  const demoAssets = [
    {
      assetId: "ENG_TRACK_001",
      name: "Bhopal Main Line Track",
      department: "ENGINEERING",
      assetType: "TRACK",
      sectionId: bplRkmp.id,
      kmFrom: 0,
      kmTo: 7,
      condition: "GOOD",
      inspectionScore: 92,
      commissionedAt: new Date("2012-04-01T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-08-01T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-07-15T00:00:00.000Z"),
      sourceSystem: "TMS",
      isActive: true,
    },
    {
      assetId: "ENG_TURNOUT_002",
      name: "Bhopal Yard Turnout 002",
      department: "ENGINEERING",
      assetType: "TURNOUT",
      sectionId: bplRkmp.id,
      kmFrom: 1.2,
      kmTo: 1.2,
      condition: "FAIR",
      inspectionScore: 74,
      commissionedAt: new Date("2016-06-10T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-07-20T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-06-18T00:00:00.000Z"),
      sourceSystem: "TMS",
      isActive: true,
    },
    {
      assetId: "ST_SIGNAL_014",
      name: "Automatic Signal 014",
      department: "ST",
      assetType: "SIGNAL",
      sectionId: bplRkmp.id,
      kmFrom: 2.5,
      kmTo: 2.5,
      condition: "GOOD",
      inspectionScore: 88,
      commissionedAt: new Date("2018-01-12T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-08-05T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-07-01T00:00:00.000Z"),
      sourceSystem: "SMMS",
      isActive: true,
    },
    {
      assetId: "ST_POINT_MACHINE_015",
      name: "Point Machine 015",
      department: "ST",
      assetType: "POINT_MACHINE",
      sectionId: bplRkmp.id,
      kmFrom: 4.5,
      kmTo: 4.5,
      condition: "POOR",
      inspectionScore: 48,
      commissionedAt: new Date("2014-09-15T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-08-10T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-05-22T00:00:00.000Z"),
      sourceSystem: "SMMS",
      isActive: false,
    },
    {
      assetId: "TRD_OHE_021",
      name: "OHE Span 021",
      department: "TRD",
      assetType: "OHE",
      sectionId: bplRkmp.id,
      kmFrom: 5.1,
      kmTo: 5.7,
      condition: "POOR",
      inspectionScore: 42,
      commissionedAt: new Date("2013-03-05T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-08-12T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-06-02T00:00:00.000Z"),
      sourceSystem: "TDMS",
      isActive: true,
    },
    {
      assetId: "TRD_INSULATOR_022",
      name: "Section Insulator 022",
      department: "TRD",
      assetType: "SECTION_INSULATOR",
      sectionId: bplRkmp.id,
      kmFrom: 6.5,
      kmTo: 6.5,
      condition: "CRITICAL",
      inspectionScore: 28,
      commissionedAt: new Date("2011-11-20T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-08-15T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-04-10T00:00:00.000Z"),
      sourceSystem: "TDMS",
      isActive: true,
    },
    {
      assetId: "ENG_BRIDGE_003",
      name: "Vidisha Route Bridge 003",
      department: "ENGINEERING",
      assetType: "BRIDGE",
      sectionId: bplVid.id,
      kmFrom: 12,
      kmTo: 13,
      condition: "FAIR",
      inspectionScore: 69,
      commissionedAt: new Date("2008-02-18T00:00:00.000Z"),
      lastInspectionAt: new Date("2026-07-28T00:00:00.000Z"),
      lastMaintenanceAt: new Date("2026-03-14T00:00:00.000Z"),
      sourceSystem: "MANUAL",
      isActive: true,
    },
    {
      assetId: "TRD_OHE_023",
      name: "Synthetic OHE Demonstrator 023",
      department: "TRD",
      assetType: "OHE",
      sectionId: bplVid.id,
      kmFrom: 20,
      kmTo: 21,
      condition: "GOOD",
      inspectionScore: 95,
      commissionedAt: null,
      lastInspectionAt: new Date("2026-08-18T00:00:00.000Z"),
      lastMaintenanceAt: null,
      sourceSystem: "SYNTHETIC",
      isActive: true,
    },
  ];

  await Promise.all(
    demoAssets.map(({ assetId, ...asset }) =>
      prisma.asset.upsert({
        where: { assetId },
        update: asset,
        create: { assetId, ...asset },
      }),
    ),
  );

  const demoTrainMovements = [
    {
      movementId: "SEED_MOV_PASS_10001_001",
      trainId: "PASS_10001",
      trainClass: "Passenger",
      priorityCategory: "NORMAL",
      sectionId: bplRkmp.id,
      direction: "UP",
      entryTime: new Date("2026-09-02T00:30:00+05:30"),
      exitTime: new Date("2026-09-02T00:50:00+05:30"),
      delayMinutes: 0,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_EXP_12002_001",
      trainId: "EXP_12002",
      trainClass: "Express",
      priorityCategory: "HIGH",
      sectionId: bplRkmp.id,
      direction: "DN",
      entryTime: new Date("2026-09-02T01:30:00+05:30"),
      exitTime: new Date("2026-09-02T01:50:00+05:30"),
      delayMinutes: 5,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_PASS_10003_001",
      trainId: "PASS_10003",
      trainClass: "Passenger",
      priorityCategory: "NORMAL",
      sectionId: bplRkmp.id,
      direction: "UP",
      entryTime: new Date("2026-09-02T04:30:00+05:30"),
      exitTime: new Date("2026-09-02T04:55:00+05:30"),
      delayMinutes: 0,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_MAIL_13004_001",
      trainId: "MAIL_13004",
      trainClass: "Mail",
      priorityCategory: "HIGH",
      sectionId: bplRkmp.id,
      direction: "DN",
      entryTime: new Date("2026-09-02T23:50:00+05:30"),
      exitTime: new Date("2026-09-03T00:25:00+05:30"),
      delayMinutes: 10,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_PASS_10005_001",
      trainId: "PASS_10005",
      trainClass: "Passenger",
      priorityCategory: null,
      sectionId: bplRkmp.id,
      direction: "UP",
      entryTime: new Date("2026-09-04T09:00:00+05:30"),
      exitTime: new Date("2026-09-04T09:30:00+05:30"),
      delayMinutes: 0,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_EXP_22001_001",
      trainId: "EXP_22001",
      trainClass: "Express",
      priorityCategory: "HIGH",
      sectionId: bplVid.id,
      direction: "UP",
      entryTime: new Date("2026-09-01T06:00:00+05:30"),
      exitTime: new Date("2026-09-01T06:45:00+05:30"),
      delayMinutes: 0,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_PASS_20002_001",
      trainId: "PASS_20002",
      trainClass: "Passenger",
      priorityCategory: "NORMAL",
      sectionId: bplVid.id,
      direction: "DN",
      entryTime: new Date("2026-09-03T11:10:00+05:30"),
      exitTime: new Date("2026-09-03T12:00:00+05:30"),
      delayMinutes: 12,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_EXP_22003_001",
      trainId: "EXP_22003",
      trainClass: "Express",
      priorityCategory: "HIGH",
      sectionId: bplVid.id,
      direction: "UP",
      entryTime: new Date("2026-09-05T15:00:00+05:30"),
      exitTime: new Date("2026-09-05T15:42:00+05:30"),
      delayMinutes: 3,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_PASS_20004_001",
      trainId: "PASS_20004",
      trainClass: "Passenger",
      priorityCategory: null,
      sectionId: bplVid.id,
      direction: "DN",
      entryTime: new Date("2026-09-06T18:20:00+05:30"),
      exitTime: new Date("2026-09-06T19:05:00+05:30"),
      delayMinutes: 0,
      source: "SYNTHETIC",
    },
    {
      movementId: "SEED_MOV_MAIL_23005_001",
      trainId: "MAIL_23005",
      trainClass: "Mail",
      priorityCategory: "NORMAL",
      sectionId: bplVid.id,
      direction: "UP",
      entryTime: new Date("2026-09-07T21:00:00+05:30"),
      exitTime: new Date("2026-09-07T21:50:00+05:30"),
      delayMinutes: 8,
      source: "SYNTHETIC",
    },
  ];

  const demoFreightForecasts = [
    {
      forecastId: "SEED_FF_FRT_30001_001",
      trainId: "FRT_30001",
      sectionId: bplRkmp.id,
      direction: "DN",
      entryTime: new Date("2026-09-02T02:20:00+05:30"),
      exitTime: new Date("2026-09-02T03:00:00+05:30"),
      confidence: 0.88,
      delayMinutes: 15,
      forecastGeneratedAt: new Date("2026-09-01T20:00:00+05:30"),
      source: "SYNTHETIC",
    },
    {
      forecastId: "SEED_FF_FRT_30002_001",
      trainId: "FRT_30002",
      sectionId: bplRkmp.id,
      direction: "UP",
      entryTime: new Date("2026-09-02T05:10:00+05:30"),
      exitTime: new Date("2026-09-02T05:55:00+05:30"),
      confidence: 0.76,
      delayMinutes: 20,
      forecastGeneratedAt: new Date("2026-09-01T21:00:00+05:30"),
      source: "SYNTHETIC",
    },
    {
      forecastId: "SEED_FF_FRT_30003_001",
      trainId: "FRT_30003",
      sectionId: bplRkmp.id,
      direction: "DN",
      entryTime: new Date("2026-09-03T23:40:00+05:30"),
      exitTime: new Date("2026-09-04T00:35:00+05:30"),
      confidence: null,
      delayMinutes: 0,
      forecastGeneratedAt: new Date("2026-09-03T16:00:00+05:30"),
      source: "SYNTHETIC",
    },
    {
      forecastId: "SEED_FF_FRT_40001_001",
      trainId: "FRT_40001",
      sectionId: bplVid.id,
      direction: "UP",
      entryTime: new Date("2026-09-01T08:10:00+05:30"),
      exitTime: new Date("2026-09-01T09:25:00+05:30"),
      confidence: 0.91,
      delayMinutes: 5,
      forecastGeneratedAt: new Date("2026-09-01T00:30:00+05:30"),
      source: "SYNTHETIC",
    },
    {
      forecastId: "SEED_FF_FRT_40002_001",
      trainId: "FRT_40002",
      sectionId: bplVid.id,
      direction: "DN",
      entryTime: new Date("2026-09-05T13:00:00+05:30"),
      exitTime: new Date("2026-09-05T14:10:00+05:30"),
      confidence: 0.67,
      delayMinutes: 30,
      forecastGeneratedAt: new Date("2026-09-04T19:00:00+05:30"),
      source: "SYNTHETIC",
    },
    {
      forecastId: "SEED_FF_FRT_40003_001",
      trainId: "FRT_40003",
      sectionId: bplVid.id,
      direction: "UP",
      entryTime: new Date("2026-09-07T02:00:00+05:30"),
      exitTime: new Date("2026-09-07T03:05:00+05:30"),
      confidence: 0.8,
      delayMinutes: 10,
      forecastGeneratedAt: new Date("2026-09-06T18:00:00+05:30"),
      source: "SYNTHETIC",
    },
  ];

  await Promise.all(
    demoTrainMovements.map(({ movementId, ...movement }) =>
      prisma.trainMovement.upsert({
        where: { movementId },
        update: movement,
        create: { movementId, ...movement },
      }),
    ),
  );

  await Promise.all(
    demoFreightForecasts.map(({ forecastId, ...forecast }) =>
      prisma.freightForecast.upsert({
        where: { forecastId },
        update: forecast,
        create: { forecastId, ...forecast },
      }),
    ),
  );

  const demoResources = [
    {
      resourceId: "ENG_CREW_01",
      name: "Bhopal Engineering Crew 01",
      resourceType: "MAINTENANCE_CREW",
      department: "ENGINEERING",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      skills: ["TRACK_INSPECTION", "TRACK_MAINTENANCE"],
      capacity: 10,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "ENG_CREW_02",
      name: "Vidisha Engineering Crew 02",
      resourceType: "MAINTENANCE_CREW",
      department: "ENGINEERING",
      baseStationId: vid.id,
      currentStationId: vid.id,
      skills: ["TRACK_INSPECTION", "BRIDGE_MAINTENANCE"],
      capacity: 8,
      status: "IN_USE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "TM_01",
      name: "Bhopal Tamping Machine 01",
      resourceType: "TAMPING_MACHINE",
      department: "ENGINEERING",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      skills: ["TRACK_TAMPING"],
      capacity: 1,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "BCM_01",
      name: "Bhopal Ballast Cleaning Machine 01",
      resourceType: "BCM",
      department: "ENGINEERING",
      baseStationId: bpl.id,
      currentStationId: bpl.id,
      skills: ["BALLAST_CLEANING"],
      capacity: 1,
      status: "UNDER_MAINTENANCE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "ST_CREW_01",
      name: "Bhopal Signal Crew 01",
      resourceType: "MAINTENANCE_CREW",
      department: "ST",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      skills: ["SIGNAL_MAINTENANCE", "POINT_MACHINE_MAINTENANCE"],
      capacity: 6,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "ST_CREW_02",
      name: "Vidisha Telecom Crew 02",
      resourceType: "MAINTENANCE_CREW",
      department: "ST",
      baseStationId: vid.id,
      currentStationId: vid.id,
      skills: ["TELECOM_MAINTENANCE", "SIGNAL_MAINTENANCE"],
      capacity: 5,
      status: "IN_USE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "TRD_CREW_01",
      name: "Bhopal TRD Crew 01",
      resourceType: "MAINTENANCE_CREW",
      department: "TRD",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      skills: ["OHE_MAINTENANCE", "POWER_BLOCK_SUPPORT"],
      capacity: 8,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "TRD_CREW_02",
      name: "Vidisha TRD Crew 02",
      resourceType: "MAINTENANCE_CREW",
      department: "TRD",
      baseStationId: vid.id,
      currentStationId: vid.id,
      skills: ["OHE_MAINTENANCE", "INSULATOR_REPLACEMENT"],
      capacity: 6,
      status: "IN_USE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "TW_01",
      name: "Bhopal Tower Wagon 01",
      resourceType: "TOWER_WAGON",
      department: "TRD",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      skills: ["OHE_MAINTENANCE"],
      capacity: 1,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "TW_02",
      name: "Vidisha Tower Wagon 02",
      resourceType: "TOWER_WAGON",
      department: "TRD",
      baseStationId: vid.id,
      currentStationId: bpl.id,
      skills: ["OHE_MAINTENANCE", "CATENARY_INSPECTION"],
      capacity: 1,
      status: "OUT_OF_SERVICE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "SHARED_CREW_01",
      name: "Bhopal Shared Emergency Crew",
      resourceType: "MAINTENANCE_CREW",
      department: null,
      baseStationId: bpl.id,
      currentStationId: bpl.id,
      skills: ["EMERGENCY_RESPONSE"],
      capacity: 4,
      status: "AVAILABLE",
      isActive: true,
      source: "SYNTHETIC",
    },
    {
      resourceId: "ENG_CREW_INACTIVE",
      name: "Retired Engineering Crew",
      resourceType: "MAINTENANCE_CREW",
      department: "ENGINEERING",
      baseStationId: bpl.id,
      currentStationId: null,
      skills: ["TRACK_MAINTENANCE"],
      capacity: 5,
      status: "OUT_OF_SERVICE",
      isActive: false,
      source: "SYNTHETIC",
    },
  ];

  const seededResources = await Promise.all(
    demoResources.map(({ resourceId, ...resource }) =>
      prisma.resource.upsert({
        where: { resourceId },
        update: resource,
        create: { resourceId, ...resource },
      }),
    ),
  );
  const resourceByBusinessId = new Map(
    seededResources.map((resource) => [resource.resourceId, resource]),
  );

  const demoAvailability = [
    ["ENG_CREW_01", "2026-09-01T22:00:00+05:30", "2026-09-02T04:00:00+05:30"],
    ["ENG_CREW_01", "2026-09-04T00:00:00+05:30", "2026-09-04T06:00:00+05:30"],
    ["ENG_CREW_02", "2026-09-03T01:00:00+05:30", "2026-09-03T05:00:00+05:30"],
    ["TM_01", "2026-09-02T00:00:00+05:30", "2026-09-02T03:00:00+05:30"],
    ["TM_01", "2026-09-02T20:00:00+05:30", "2026-09-02T23:00:00+05:30"],
    ["BCM_01", "2026-09-05T00:30:00+05:30", "2026-09-05T05:30:00+05:30"],
    ["ST_CREW_01", "2026-09-01T23:00:00+05:30", "2026-09-02T04:00:00+05:30"],
    ["ST_CREW_01", "2026-09-06T01:00:00+05:30", "2026-09-06T05:00:00+05:30"],
    ["ST_CREW_02", "2026-09-03T21:00:00+05:30", "2026-09-04T02:00:00+05:30"],
    ["TRD_CREW_01", "2026-09-02T00:00:00+05:30", "2026-09-02T06:00:00+05:30"],
    ["TRD_CREW_01", "2026-09-05T01:00:00+05:30", "2026-09-05T05:00:00+05:30"],
    ["TRD_CREW_02", "2026-09-04T23:00:00+05:30", "2026-09-05T04:00:00+05:30"],
    ["TW_01", "2026-09-02T00:30:00+05:30", "2026-09-02T04:30:00+05:30"],
    ["TW_01", "2026-09-03T01:00:00+05:30", "2026-09-03T05:00:00+05:30"],
    ["TW_02", "2026-09-06T00:00:00+05:30", "2026-09-06T03:30:00+05:30"],
    ["SHARED_CREW_01", "2026-09-02T02:00:00+05:30", "2026-09-02T08:00:00+05:30"],
    ["SHARED_CREW_01", "2026-09-07T00:00:00+05:30", "2026-09-07T06:00:00+05:30"],
  ].map(([resourceId, availableFrom, availableTo]) => ({
    resourceId,
    availableFrom: new Date(availableFrom),
    availableTo: new Date(availableTo),
    note: "Synthetic planning availability",
  }));

  await Promise.all(
    demoAvailability.map(async ({ resourceId, ...availability }) => {
      const resource = resourceByBusinessId.get(resourceId);
      const existing = await prisma.resourceAvailability.findFirst({
        where: {
          resourceId: resource.id,
          availableFrom: availability.availableFrom,
          availableTo: availability.availableTo,
        },
      });

      return existing
        ? prisma.resourceAvailability.update({
            where: { id: existing.id },
            data: { note: availability.note },
          })
        : prisma.resourceAvailability.create({
            data: { resourceId: resource.id, ...availability },
          });
    }),
  );

  console.log(
    "Demo users, railway master data, Assets, Stage 7 traffic, and Stage 8 resources seeded successfully",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
