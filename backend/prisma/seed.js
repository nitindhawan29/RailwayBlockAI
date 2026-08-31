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

  console.log("Demo users and railway master data seeded successfully");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
