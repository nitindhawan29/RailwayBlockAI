-- CreateEnum
CREATE TYPE "DefectSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "MaintenanceStatus" AS ENUM ('PENDING', 'VALIDATED', 'PLANNED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MaintenanceSource" AS ENUM ('USER_REQUEST', 'TMS', 'SMMS', 'TDMS', 'SYNTHETIC');

-- CreateTable
CREATE TABLE "MaintenanceTask" (
    "id" SERIAL NOT NULL,
    "taskId" TEXT NOT NULL,
    "assetId" INTEGER NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "department" "Department" NOT NULL,
    "workType" TEXT NOT NULL,
    "defectSeverity" "DefectSeverity" NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "earliestStart" TIMESTAMP(3) NOT NULL,
    "latestFinish" TIMESTAMP(3) NOT NULL,
    "requestedDurationMin" INTEGER NOT NULL,
    "requestedCrewSize" INTEGER,
    "trafficBlockRequired" BOOLEAN NOT NULL DEFAULT false,
    "machineRequired" TEXT,
    "disconnectionRequired" BOOLEAN NOT NULL DEFAULT false,
    "powerBlockRequired" BOOLEAN NOT NULL DEFAULT false,
    "towerWagonRequired" BOOLEAN NOT NULL DEFAULT false,
    "remarks" TEXT,
    "status" "MaintenanceStatus" NOT NULL DEFAULT 'PENDING',
    "sourceSystem" "MaintenanceSource" NOT NULL DEFAULT 'USER_REQUEST',
    "requestedByUserId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceTask_taskId_key" ON "MaintenanceTask"("taskId");

-- AddForeignKey
ALTER TABLE "MaintenanceTask" ADD CONSTRAINT "MaintenanceTask_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceTask" ADD CONSTRAINT "MaintenanceTask_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceTask" ADD CONSTRAINT "MaintenanceTask_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
