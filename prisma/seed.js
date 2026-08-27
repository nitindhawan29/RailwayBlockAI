import prisma from "../src/config/prisma.js";

async function main() {
  console.log("Seeding Stage 2 Railway Data...");

  const bpl = await prisma.station.upsert({
    where: { code: "BPL" },
    update: {},
    create: { code: "BPL", name: "Bhopal Junction", division: "Bhopal", zone: "WCR", latitude: 23.2599, longitude: 77.4126 }
  });

  const rkmp = await prisma.station.upsert({
    where: { code: "RKMP" },
    update: {},
    create: { code: "RKMP", name: "Rani Kamalapati", division: "Bhopal", zone: "WCR", latitude: 23.2064, longitude: 77.4339 }
  });

  const shrn = await prisma.station.upsert({
    where: { code: "SHRN" },
    update: {},
    create: { code: "SHRN", name: "Sant Hirdaram Nagar", division: "Bhopal", zone: "WCR", latitude: 23.2722, longitude: 77.3456 }
  });

  const et = await prisma.station.upsert({
    where: { code: "ET" },
    update: {},
    create: { code: "ET", name: "Itarsi Junction", division: "Bhopal", zone: "WCR", latitude: 22.6139, longitude: 77.7606 }
  });

  await prisma.section.upsert({
    where: { code: "SEC_BPL_RKMP_UP" },
    update: {},
    create: { code: "SEC_BPL_RKMP_UP", fromStationId: bpl.id, toStationId: rkmp.id, line: "UP", trackCount: 2, electrified: true, lengthKm: 6.5, division: "Bhopal" }
  });

  await prisma.section.upsert({
    where: { code: "SEC_BPL_SHRN_UP" },
    update: {},
    create: { code: "SEC_BPL_SHRN_UP", fromStationId: bpl.id, toStationId: shrn.id, line: "UP", trackCount: 2, electrified: true, lengthKm: 10.2, division: "Bhopal" }
  });

  await prisma.section.upsert({
    where: { code: "SEC_RKMP_ET_UP" },
    update: {},
    create: { code: "SEC_RKMP_ET_UP", fromStationId: rkmp.id, toStationId: et.id, line: "UP", trackCount: 2, electrified: true, lengthKm: 85.0, division: "Bhopal" }
  });

  console.log("Seeding completed successfully!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });