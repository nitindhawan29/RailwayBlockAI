
import prisma from './src/config/prisma.js';
async function clear() {
  await prisma.plannedResourceAssignment.deleteMany({});
  await prisma.plannedBlockTask.deleteMany({});
  await prisma.planningUnscheduledTask.deleteMany({});
  await prisma.plannedBlock.deleteMany({});
  await prisma.planningRun.deleteMany({});
  await prisma.maintenanceTask.deleteMany({});
  console.log('Database tasks and plans cleared.');
}
clear().then(() => prisma.$disconnect()).catch(console.error);

