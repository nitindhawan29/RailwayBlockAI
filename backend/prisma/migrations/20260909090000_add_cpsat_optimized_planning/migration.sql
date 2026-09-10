-- CreateEnum
CREATE TYPE "OptimizationAttemptStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "Plan"
ADD COLUMN "solverStatus" TEXT,
ADD COLUMN "solverVersion" TEXT,
ADD COLUMN "objectiveValue" DOUBLE PRECISION,
ADD COLUMN "bestBound" DOUBLE PRECISION,
ADD COLUMN "relativeGap" DOUBLE PRECISION,
ADD COLUMN "solverWallTimeMs" INTEGER;

-- CreateTable
CREATE TABLE "OptimizationAttempt" (
    "id" SERIAL NOT NULL,
    "planningRunId" INTEGER NOT NULL,
    "optimizedPlanId" INTEGER,
    "status" "OptimizationAttemptStatus" NOT NULL DEFAULT 'RUNNING',
    "solverStatus" TEXT,
    "solverVersion" TEXT,
    "objectiveValue" DOUBLE PRECISION,
    "bestBound" DOUBLE PRECISION,
    "relativeGap" DOUBLE PRECISION,
    "wallTimeMs" INTEGER,
    "inputSnapshot" JSONB,
    "outputSummary" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OptimizationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OptimizationAttempt_optimizedPlanId_key"
ON "OptimizationAttempt"("optimizedPlanId");

-- CreateIndex
CREATE INDEX "OptimizationAttempt_planningRunId_createdAt_idx"
ON "OptimizationAttempt"("planningRunId", "createdAt");

-- CreateIndex
CREATE INDEX "OptimizationAttempt_planningRunId_status_idx"
ON "OptimizationAttempt"("planningRunId", "status");

-- Race-safe guard: only one RUNNING attempt may exist for a PlanningRun.
CREATE UNIQUE INDEX "OptimizationAttempt_one_running_per_run"
ON "OptimizationAttempt"("planningRunId")
WHERE "status" = 'RUNNING';

-- AddForeignKey
ALTER TABLE "OptimizationAttempt"
ADD CONSTRAINT "OptimizationAttempt_planningRunId_fkey"
FOREIGN KEY ("planningRunId") REFERENCES "PlanningRun"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OptimizationAttempt"
ADD CONSTRAINT "OptimizationAttempt_optimizedPlanId_fkey"
FOREIGN KEY ("optimizedPlanId") REFERENCES "Plan"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
