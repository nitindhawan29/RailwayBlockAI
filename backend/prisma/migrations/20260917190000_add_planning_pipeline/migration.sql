-- CreateEnum
CREATE TYPE "PlanningRunStatus" AS ENUM ('RUNNING', 'SUCCESS', 'NO_FEASIBLE_SOLUTION', 'FAILED');

-- CreateEnum
CREATE TYPE "PlanningResourceRole" AS ENUM ('CREW', 'MACHINE', 'TOWER_WAGON');

-- CreateTable
CREATE TABLE "PlanningRun" (
    "id" SERIAL NOT NULL,
    "requestId" UUID NOT NULL,
    "planId" UUID,
    "status" "PlanningRunStatus" NOT NULL DEFAULT 'RUNNING',
    "planningStart" TIMESTAMP(3) NOT NULL,
    "planningEnd" TIMESTAMP(3) NOT NULL,
    "division" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "requestedByUserId" INTEGER NOT NULL,
    "generatedAt" TIMESTAMP(3),
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "requestSnapshot" JSONB NOT NULL,
    "responseSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlanningRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlannedBlock" (
    "id" SERIAL NOT NULL,
    "blockId" UUID NOT NULL,
    "planningRunId" INTEGER NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "trafficBlockRequired" BOOLEAN NOT NULL,
    "disconnectionRequired" BOOLEAN NOT NULL,
    "powerBlockRequired" BOOLEAN NOT NULL,
    "affectedTraffic" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlannedBlock_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlannedBlockTask" (
    "plannedBlockId" INTEGER NOT NULL,
    "maintenanceTaskId" INTEGER NOT NULL,
    CONSTRAINT "PlannedBlockTask_pkey" PRIMARY KEY ("plannedBlockId", "maintenanceTaskId")
);

CREATE TABLE "PlannedResourceAssignment" (
    "id" SERIAL NOT NULL,
    "plannedBlockId" INTEGER NOT NULL,
    "resourceId" INTEGER NOT NULL,
    "role" "PlanningResourceRole" NOT NULL,
    "units" INTEGER NOT NULL,
    CONSTRAINT "PlannedResourceAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlanningUnscheduledTask" (
    "id" SERIAL NOT NULL,
    "planningRunId" INTEGER NOT NULL,
    "maintenanceTaskId" INTEGER NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    CONSTRAINT "PlanningUnscheduledTask_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlanningRun_requestId_key" ON "PlanningRun"("requestId");
CREATE UNIQUE INDEX "PlanningRun_planId_key" ON "PlanningRun"("planId");
CREATE INDEX "PlanningRun_status_createdAt_idx" ON "PlanningRun"("status", "createdAt");
CREATE INDEX "PlanningRun_division_zone_createdAt_idx" ON "PlanningRun"("division", "zone", "createdAt");
CREATE INDEX "PlanningRun_requestedByUserId_createdAt_idx" ON "PlanningRun"("requestedByUserId", "createdAt");
CREATE UNIQUE INDEX "PlannedBlock_blockId_key" ON "PlannedBlock"("blockId");
CREATE INDEX "PlannedBlock_planningRunId_idx" ON "PlannedBlock"("planningRunId");
CREATE INDEX "PlannedBlock_sectionId_startTime_endTime_idx" ON "PlannedBlock"("sectionId", "startTime", "endTime");
CREATE INDEX "PlannedBlockTask_maintenanceTaskId_idx" ON "PlannedBlockTask"("maintenanceTaskId");
CREATE UNIQUE INDEX "PlannedResourceAssignment_plannedBlockId_resourceId_role_key" ON "PlannedResourceAssignment"("plannedBlockId", "resourceId", "role");
CREATE INDEX "PlannedResourceAssignment_resourceId_idx" ON "PlannedResourceAssignment"("resourceId");
CREATE UNIQUE INDEX "PlanningUnscheduledTask_planningRunId_maintenanceTaskId_key" ON "PlanningUnscheduledTask"("planningRunId", "maintenanceTaskId");
CREATE INDEX "PlanningUnscheduledTask_maintenanceTaskId_idx" ON "PlanningUnscheduledTask"("maintenanceTaskId");

ALTER TABLE "PlanningRun" ADD CONSTRAINT "PlanningRun_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlannedBlock" ADD CONSTRAINT "PlannedBlock_planningRunId_fkey" FOREIGN KEY ("planningRunId") REFERENCES "PlanningRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlannedBlock" ADD CONSTRAINT "PlannedBlock_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlannedBlockTask" ADD CONSTRAINT "PlannedBlockTask_plannedBlockId_fkey" FOREIGN KEY ("plannedBlockId") REFERENCES "PlannedBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlannedBlockTask" ADD CONSTRAINT "PlannedBlockTask_maintenanceTaskId_fkey" FOREIGN KEY ("maintenanceTaskId") REFERENCES "MaintenanceTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlannedResourceAssignment" ADD CONSTRAINT "PlannedResourceAssignment_plannedBlockId_fkey" FOREIGN KEY ("plannedBlockId") REFERENCES "PlannedBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlannedResourceAssignment" ADD CONSTRAINT "PlannedResourceAssignment_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlanningUnscheduledTask" ADD CONSTRAINT "PlanningUnscheduledTask_planningRunId_fkey" FOREIGN KEY ("planningRunId") REFERENCES "PlanningRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlanningUnscheduledTask" ADD CONSTRAINT "PlanningUnscheduledTask_maintenanceTaskId_fkey" FOREIGN KEY ("maintenanceTaskId") REFERENCES "MaintenanceTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
