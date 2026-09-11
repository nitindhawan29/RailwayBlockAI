import bcrypt from "bcryptjs";
import prisma from "../src/config/prisma.js";

export async function seedDemoData() {
  console.log("Starting idempotent demo data seeding...");
  const password = "Demo@12345";
  const passwordHash = await bcrypt.hash(password, 12);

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

  for (const u of demoUsers) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        role: u.role,
        department: u.department,
        division: u.division,
        zone: u.zone,
        passwordHash,
        isActive: true,
      },
      create: {
        email: u.email,
        name: u.name,
        role: u.role,
        department: u.department,
        division: u.division,
        zone: u.zone,
        passwordHash,
        isActive: true,
      },
    });
  }

  // Ensure Bhopal - RKMP Demo Stations and Section
  const bpl = await prisma.station.upsert({
    where: { code: "BPL" },
    update: { zone: "WCR", division: "Bhopal" },
    create: {
      code: "BPL",
      name: "Bhopal Junction",
      division: "Bhopal",
      zone: "WCR",
    },
  });

  const rkmp = await prisma.station.upsert({
    where: { code: "RKMP" },
    update: { zone: "WCR", division: "Bhopal" },
    create: {
      code: "RKMP",
      name: "Rani Kamlapati",
      division: "Bhopal",
      zone: "WCR",
    },
  });

  const bplRkmp = await prisma.section.upsert({
    where: {
      fromStationId_toStationId: {
        fromStationId: bpl.id,
        toStationId: rkmp.id,
      },
    },
    update: { externalId: "SEC_BPL_RKMP" },
    create: {
      externalId: "SEC_BPL_RKMP",
      name: "Bhopal - Rani Kamlapati",
      fromStationId: bpl.id,
      toStationId: rkmp.id,
      distanceKm: 7,
    },
  });

  // Ensure Key Demo Assets for Engineering, S&T, TRD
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
      inspectionScore: 85,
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
      sourceSystem: "SMMS",
      isActive: true,
    },
    {
      assetId: "TRD_OHE_021",
      name: "OHE Span 021",
      department: "TRD",
      assetType: "OHE",
      sectionId: bplRkmp.id,
      kmFrom: 5.1,
      kmTo: 5.7,
      condition: "FAIR",
      inspectionScore: 72,
      sourceSystem: "TDMS",
      isActive: true,
    },
  ];

  for (const a of demoAssets) {
    await prisma.asset.upsert({
      where: { assetId: a.assetId },
      update: a,
      create: a,
    });
  }

  // Ensure Resources and Availability
  const demoResources = [
    {
      resourceId: "ENG_CREW_01",
      name: "Bhopal Engineering Crew 01",
      resourceType: "MAINTENANCE_CREW",
      department: "ENGINEERING",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      capacity: 10,
      status: "AVAILABLE",
      isActive: true,
    },
    {
      resourceId: "TM_01",
      name: "Bhopal Tamping Machine 01",
      resourceType: "TAMPING_MACHINE",
      department: "ENGINEERING",
      baseStationId: bpl.id,
      currentStationId: rkmp.id,
      capacity: 1,
      status: "AVAILABLE",
      isActive: true,
    },
  ];

  for (const r of demoResources) {
    const resource = await prisma.resource.upsert({
      where: { resourceId: r.resourceId },
      update: r,
      create: r,
    });

    const availFrom = new Date("2026-09-01T00:00:00.000Z");
    const availTo = new Date("2026-09-10T23:59:00.000Z");

    const existingAvail = await prisma.resourceAvailability.findFirst({
      where: { resourceId: resource.id, availableFrom: availFrom },
    });

    if (!existingAvail) {
      await prisma.resourceAvailability.create({
        data: {
          resourceId: resource.id,
          availableFrom: availFrom,
          availableTo: availTo,
          note: "Demostration Planning Availability Window",
        },
      });
    }
  }

  // Ensure Corridor Analysis & Corridor Candidate Window
  const cAnalysis = await prisma.corridorAnalysis.create({
    data: {
      sectionId: bplRkmp.id,
      blockDurationMin: 120,
      planningStart: new Date("2026-09-01T00:00:00.000Z"),
      planningEnd: new Date("2026-09-10T23:59:00.000Z"),
      status: "SUCCEEDED",
      corridorAvailabilityScore: 85.0,
      passengerTrainCount: 10,
      freightTrainCount: 5,
      totalTrainCount: 15,
      modelVersion: "corridor-v1",
      inputSnapshot: {},
    },
  });

  await prisma.corridorCandidateWindow.create({
    data: {
      corridorAnalysisId: cAnalysis.id,
      startTime: new Date("2026-09-02T01:00:00+05:30"),
      endTime: new Date("2026-09-02T05:00:00+05:30"),
      availabilityScore: 85.0,
      trafficLoadScore: 10.0,
      passengerTrainsAffected: 1,
      freightTrainsAffected: 0,
      totalTrainsAffected: 1,
      affectedTrainMinutes: 15,
    },
  });

  console.log("Demo users, stations, section, key demo assets, resources, and candidate windows seeded/updated successfully!");
}

if (process.argv[1] && process.argv[1].endsWith("seedDemoData.js")) {
  seedDemoData()
    .catch((err) => {
      console.error("Error seeding demo data:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
