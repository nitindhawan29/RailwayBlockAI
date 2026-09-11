import prisma from "../src/config/prisma.js";

async function main() {
  try {
    const plans = await prisma.plan.findMany({
      orderBy: [{ id: "desc" }],
      take: 4,
      include: {
        blocks: {
          include: {
            resources: { include: { resource: true } },
          },
        },
        unscheduled: true,
      },
    });

    console.log("Found plans:", plans.length);
    for (const plan of plans) {
      console.log(`Plan ID: ${plan.planId} (kind: ${plan.kind}, DB id: ${plan.id}), solverStatus: ${plan.solverStatus}, blocks: ${plan.blocks.length}, unscheduled: ${plan.unscheduled.length}`);
      if (plan.unscheduled.length > 0) {
        console.log(`  Unscheduled reasons:`, plan.unscheduled.map(u => `${u.reasonCode}: ${u.reasonMessage}`));
      }
    }
  } catch (err) {
    console.error("Inspect error:", err);
  } finally {
    await prisma.$disconnect();
  }
}

main();
