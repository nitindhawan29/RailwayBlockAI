-- CreateEnum
CREATE TYPE "PredictionStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "PredictionTrigger" AS ENUM ('VALIDATION', 'MANUAL_REFRESH', 'BATCH_REFRESH');

-- CreateTable
CREATE TABLE "MaintenancePrediction" (
    "id" SERIAL NOT NULL,
    "maintenanceTaskId" INTEGER NOT NULL,
    "status" "PredictionStatus" NOT NULL,
    "trigger" "PredictionTrigger" NOT NULL,
    "failureProbability30d" DOUBLE PRECISION,
    "failureRiskClass" TEXT,
    "failureModelVersion" TEXT,
    "failureReasons" JSONB,
    "priorityScore" DOUBLE PRECISION,
    "priorityClass" TEXT,
    "priorityModelVersion" TEXT,
    "priorityReasons" JSONB,
    "inputSnapshot" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaintenancePrediction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaintenancePrediction_maintenanceTaskId_generatedAt_idx" ON "MaintenancePrediction"("maintenanceTaskId", "generatedAt");

-- CreateIndex
CREATE INDEX "MaintenancePrediction_priorityScore_idx" ON "MaintenancePrediction"("priorityScore");

-- AddForeignKey
ALTER TABLE "MaintenancePrediction" ADD CONSTRAINT "MaintenancePrediction_maintenanceTaskId_fkey" FOREIGN KEY ("maintenanceTaskId") REFERENCES "MaintenanceTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
