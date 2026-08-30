import prisma from "../src/config/prisma.js";

async function main() {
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

  await prisma.section.upsert({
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

  await prisma.section.upsert({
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

  console.log("Seed completed successfully");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });