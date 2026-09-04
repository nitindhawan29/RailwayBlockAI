-- CreateEnum
CREATE TYPE "PlanningType" AS ENUM ('WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "PlanningStrategy" AS ENUM ('BALANCED', 'MAX_TRAIN_AVAILABILITY', 'MAX_MAINTENANCE_CLEARANCE', 'CRITICAL_FIRST');

-- CreateEnum
CREATE TYPE "PlanningRunStatus" AS ENUM ('CREATED', 'RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "PlanKind" AS ENUM ('BASELINE', 'OPTIMIZED', 'REPLAN');

-- CreateEnum
CREATE TYPE "PlannerEngine" AS ENUM ('BASELINE_HEURISTIC', 'CP_SAT');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "PlanningRun" (
    "id" SERIAL NOT NULL,
    "runId" TEXT NOT NULL,
    "planningType" "PlanningType" NOT NULL,
    "strategy" "PlanningStrategy" NOT NULL,
    "horizonStart" TIMESTAMP(3) NOT NULL,
    "horizonEnd" TIMESTAMP(3) NOT NULL,
    "maxSolverTimeSeconds" INTEGER,
    "status" "PlanningRunStatus" NOT NULL DEFAULT 'CREATED',
    "createdByUserId" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "warnings" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanningRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" SERIAL NOT NULL,
    "planId" TEXT NOT NULL,
    "planningRunId" INTEGER NOT NULL,
    "kind" "PlanKind" NOT NULL,
    "plannerEngine" "PlannerEngine" NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
    "plannerVersion" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceBlock" (
    "id" SERIAL NOT NULL,
    "blockId" TEXT NOT NULL,
    "planId" INTEGER NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "blockTypes" JSONB NOT NULL,
    "requestedDurationMin" INTEGER NOT NULL,
    "predictedDurationMin" INTEGER,
    "reservedDurationMin" INTEGER NOT NULL,
    "overrunProbability" DOUBLE PRECISION,
    "overrunRiskClass" TEXT,
    "corridorAvailabilityScore" DOUBLE PRECISION,
    "passengerTrainsAffected" INTEGER,
    "freightTrainsAffected" INTEGER,
    "affectedTrainMinutes" DOUBLE PRECISION,
    "corridorAnalysisId" INTEGER,
    "resourceMatchAnalysisId" INTEGER,
    "blockAnalysisId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaintenanceBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlockTask" (
    "id" SERIAL NOT NULL,
    "blockId" INTEGER NOT NULL,
    "maintenanceTaskId" INTEGER NOT NULL,

    CONSTRAINT "BlockTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlockResource" (
    "id" SERIAL NOT NULL,
    "blockId" INTEGER NOT NULL,
    "resourceId" INTEGER NOT NULL,
    "availabilityProbability" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlockResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanUnscheduledTask" (
    "id" SERIAL NOT NULL,
    "planId" INTEGER NOT NULL,
    "maintenanceTaskId" INTEGER NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "reasonMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanUnscheduledTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlanningRun_runId_key" ON "PlanningRun"("runId");

-- CreateIndex
CREATE INDEX "PlanningRun_createdByUserId_createdAt_idx" ON "PlanningRun"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "PlanningRun_status_idx" ON "PlanningRun"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_planId_key" ON "Plan"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_planningRunId_kind_key" ON "Plan"("planningRunId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceBlock_blockId_key" ON "MaintenanceBlock"("blockId");

-- CreateIndex
CREATE INDEX "MaintenanceBlock_planId_startTime_endTime_idx" ON "MaintenanceBlock"("planId", "startTime", "endTime");

-- CreateIndex
CREATE INDEX "MaintenanceBlock_sectionId_startTime_endTime_idx" ON "MaintenanceBlock"("sectionId", "startTime", "endTime");

-- CreateIndex
CREATE INDEX "MaintenanceBlock_corridorAnalysisId_idx" ON "MaintenanceBlock"("corridorAnalysisId");

-- CreateIndex
CREATE INDEX "MaintenanceBlock_resourceMatchAnalysisId_idx" ON "MaintenanceBlock"("resourceMatchAnalysisId");

-- CreateIndex
CREATE INDEX "MaintenanceBlock_blockAnalysisId_idx" ON "MaintenanceBlock"("blockAnalysisId");

-- CreateIndex
CREATE INDEX "BlockTask_maintenanceTaskId_idx" ON "BlockTask"("maintenanceTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "BlockTask_blockId_maintenanceTaskId_key" ON "BlockTask"("blockId", "maintenanceTaskId");

-- CreateIndex
CREATE INDEX "BlockResource_resourceId_idx" ON "BlockResource"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "BlockResource_blockId_resourceId_key" ON "BlockResource"("blockId", "resourceId");

-- CreateIndex
CREATE INDEX "PlanUnscheduledTask_maintenanceTaskId_idx" ON "PlanUnscheduledTask"("maintenanceTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanUnscheduledTask_planId_maintenanceTaskId_key" ON "PlanUnscheduledTask"("planId", "maintenanceTaskId");

-- AddForeignKey
ALTER TABLE "PlanningRun" ADD CONSTRAINT "PlanningRun_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_planningRunId_fkey" FOREIGN KEY ("planningRunId") REFERENCES "PlanningRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceBlock" ADD CONSTRAINT "MaintenanceBlock_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceBlock" ADD CONSTRAINT "MaintenanceBlock_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceBlock" ADD CONSTRAINT "MaintenanceBlock_corridorAnalysisId_fkey" FOREIGN KEY ("corridorAnalysisId") REFERENCES "CorridorAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceBlock" ADD CONSTRAINT "MaintenanceBlock_resourceMatchAnalysisId_fkey" FOREIGN KEY ("resourceMatchAnalysisId") REFERENCES "ResourceMatchAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceBlock" ADD CONSTRAINT "MaintenanceBlock_blockAnalysisId_fkey" FOREIGN KEY ("blockAnalysisId") REFERENCES "CandidateBlockAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockTask" ADD CONSTRAINT "BlockTask_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "MaintenanceBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockTask" ADD CONSTRAINT "BlockTask_maintenanceTaskId_fkey" FOREIGN KEY ("maintenanceTaskId") REFERENCES "MaintenanceTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockResource" ADD CONSTRAINT "BlockResource_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "MaintenanceBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockResource" ADD CONSTRAINT "BlockResource_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanUnscheduledTask" ADD CONSTRAINT "PlanUnscheduledTask_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanUnscheduledTask" ADD CONSTRAINT "PlanUnscheduledTask_maintenanceTaskId_fkey" FOREIGN KEY ("maintenanceTaskId") REFERENCES "MaintenanceTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
