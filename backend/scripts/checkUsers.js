import prisma from "../src/config/prisma.js";

async function main() {
  const users = await prisma.user.findMany();
  console.log("USERS IN DB:", JSON.stringify(users, null, 2));
}

main().catch(console.error).finally(() => prisma.$disconnect());
