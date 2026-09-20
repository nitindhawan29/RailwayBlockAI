import prisma from './src/config/prisma.js';

async function main() {
  await prisma.plannedBlockTask.deleteMany({});
  await prisma.plannedResourceAssignment.deleteMany({});
  await prisma.plannedBlock.deleteMany({});
  await prisma.planningRun.deleteMany({});
  
  const result = await prisma.maintenanceTask.deleteMany({});
  console.log(`Successfully deleted ${result.count} maintenance tasks and all related planning runs/blocks.`);
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
