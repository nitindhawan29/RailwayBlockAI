
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function clear() {
  await prisma.resourceAssignment.deleteMany({});
  await prisma.plannedBlock.deleteMany({});
  await prisma.planningRun.deleteMany({});
  await prisma.maintenanceTask.deleteMany({});
  console.log('Database tasks and plans cleared.');
}
clear().then(() => prisma.\()).catch(console.error);

