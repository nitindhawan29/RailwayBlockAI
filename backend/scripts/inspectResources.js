import prisma from "../src/config/prisma.js";

async function main() {
  try {
    const resources = await prisma.resource.findMany({
      include: { baseStation: true, currentStation: true },
    });
    console.log(`Total resources in DB: ${resources.length}`);
    for (const r of resources) {
      console.log(`Resource: ${r.resourceId} | Name: ${r.name} | Dept: ${r.department} | Type: ${r.resourceType} | Status: ${r.status} | BaseStation: ${r.baseStation?.code}`);
    }
  } catch (err) {
    console.error("Resource check error:", err);
  } finally {
    await prisma.$disconnect();
  }
}

main();
