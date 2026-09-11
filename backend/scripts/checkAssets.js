import prisma from "../src/config/prisma.js";

async function main() {
  const assets = await prisma.asset.findMany({ take: 10 });
  console.log("DB ASSETS:", JSON.stringify(assets, null, 2));
}

main().catch(console.error).finally(() => prisma.$disconnect());
