import prisma from "../src/config/prisma.js";

async function main() {
  const engAssets = await prisma.asset.findMany({
    where: { department: "ENGINEERING", isActive: true },
    include: { section: true },
    take: 5,
  });

  const stAssets = await prisma.asset.findMany({
    where: { department: "ST", isActive: true },
    include: { section: true },
    take: 5,
  });

  const trdAssets = await prisma.asset.findMany({
    where: { department: "TRD", isActive: true },
    include: { section: true },
    take: 5,
  });

  console.log("==================================================");
  console.log("REAL DATASET ENGINEERING ASSETS FOR TESTING:");
  console.log("==================================================");
  engAssets.forEach((a, i) => {
    console.log(`\n[Engineering Asset #${i + 1}]`);
    console.log(`Asset ID: ${a.assetId}`);
    console.log(`Asset Name: ${a.name}`);
    console.log(`Section: ${a.section?.name || 'Bhopal Section'}`);
    console.log(`Condition: ${a.condition} (Inspection Score: ${a.inspectionScore})`);
  });

  console.log("\n==================================================");
  console.log("REAL DATASET S&T ASSETS FOR TESTING:");
  console.log("==================================================");
  stAssets.forEach((a, i) => {
    console.log(`\n[S&T Asset #${i + 1}]`);
    console.log(`Asset ID: ${a.assetId}`);
    console.log(`Asset Name: ${a.name}`);
    console.log(`Section: ${a.section?.name || 'Bhopal Section'}`);
    console.log(`Condition: ${a.condition}`);
  });

  console.log("\n==================================================");
  console.log("REAL DATASET TRD ASSETS FOR TESTING:");
  console.log("==================================================");
  trdAssets.forEach((a, i) => {
    console.log(`\n[TRD Asset #${i + 1}]`);
    console.log(`Asset ID: ${a.assetId}`);
    console.log(`Asset Name: ${a.name}`);
    console.log(`Section: ${a.section?.name || 'Bhopal Section'}`);
    console.log(`Condition: ${a.condition}`);
  });
}

main().catch(console.error).finally(() => prisma.$disconnect());
