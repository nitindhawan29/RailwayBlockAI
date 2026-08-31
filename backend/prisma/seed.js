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

  console.log("Demo users, railway master data, and Assets seeded successfully");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
