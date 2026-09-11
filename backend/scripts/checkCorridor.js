import prisma from "../src/config/prisma.js";

async function main() {
  const analyses = await prisma.corridorAnalysis.findMany();
  const windows = await prisma.corridorCandidateWindow.findMany();
  console.log("CORRIDOR ANALYSES:", JSON.stringify(analyses, null, 2));
  console.log("CORRIDOR CANDIDATE WINDOWS:", JSON.stringify(windows, null, 2));
}

main().catch(console.error).finally(() => prisma.$disconnect());
