
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function fix() {
  const result = await prisma.maintenanceTask.updateMany({
    where: { machineRequired: 'Tamping Machine' },
    data: { machineRequired: 'TAMPING_MACHINE' }
  });
  console.log('Fixed tasks:', result.count);
}
fix().finally(() => prisma.());

