ALTER TYPE "PlanStatus" ADD VALUE 'SUPERSEDED';

ALTER TYPE "PlanAuditAction" ADD VALUE 'REPLAN_CREATED';
ALTER TYPE "PlanAuditAction" ADD VALUE 'SUPERSEDED';

CREATE TYPE "ReplanTriggerType" AS ENUM (
  'TRAIN_DELAY',
  'RESOURCE_UNAVAILABLE',
  'EMERGENCY_MAINTENANCE',
  'BLOCK_DISRUPTION',
  'MANUAL'
);

CREATE TYPE "ReplanMode" AS ENUM (
  'IMPACTED_ONLY',
  'FULL_REMAINING_HORIZON'
);

CREATE TYPE "ReplanningStatus" AS ENUM (
  'CREATED',
  'RUNNING',
  'SUCCEEDED',
  'PARTIAL',
  'FAILED'
);

ALTER TABLE "Plan"
  ADD COLUMN "sourcePlanId" INTEGER,
  ADD COLUMN "supersededAt" TIMESTAMP(3);

CREATE TABLE "ReplanningRun" (
  "id" SERIAL NOT NULL,
  "replanId" TEXT NOT NULL,
  "sourcePlanId" INTEGER NOT NULL,
  "activeSourcePlanId" INTEGER,
  "planningRunId" INTEGER NOT NULL,
  "resultPlanId" INTEGER,
  "triggerType" "ReplanTriggerType" NOT NULL,
  "mode" "ReplanMode" NOT NULL DEFAULT 'IMPACTED_ONLY',
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT,
  "triggerSnapshot" JSONB NOT NULL,
  "impactSnapshot" JSONB,
  "status" "ReplanningStatus" NOT NULL DEFAULT 'CREATED',
  "createdByUserId" INTEGER NOT NULL,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ReplanningRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReplanningRun_replanId_key" ON "ReplanningRun"("replanId");
CREATE UNIQUE INDEX "ReplanningRun_activeSourcePlanId_key" ON "ReplanningRun"("activeSourcePlanId");
CREATE UNIQUE INDEX "ReplanningRun_planningRunId_key" ON "ReplanningRun"("planningRunId");
CREATE UNIQUE INDEX "ReplanningRun_resultPlanId_key" ON "ReplanningRun"("resultPlanId");
CREATE INDEX "ReplanningRun_sourcePlanId_createdAt_idx" ON "ReplanningRun"("sourcePlanId", "createdAt");
CREATE INDEX "ReplanningRun_status_createdAt_idx" ON "ReplanningRun"("status", "createdAt");
CREATE INDEX "ReplanningRun_createdByUserId_createdAt_idx" ON "ReplanningRun"("createdByUserId", "createdAt");
CREATE INDEX "Plan_sourcePlanId_idx" ON "Plan"("sourcePlanId");
CREATE INDEX "Plan_status_supersededAt_idx" ON "Plan"("status", "supersededAt");

ALTER TABLE "Plan"
  ADD CONSTRAINT "Plan_sourcePlanId_fkey"
  FOREIGN KEY ("sourcePlanId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReplanningRun"
  ADD CONSTRAINT "ReplanningRun_sourcePlanId_fkey"
  FOREIGN KEY ("sourcePlanId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReplanningRun"
  ADD CONSTRAINT "ReplanningRun_planningRunId_fkey"
  FOREIGN KEY ("planningRunId") REFERENCES "PlanningRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReplanningRun"
  ADD CONSTRAINT "ReplanningRun_resultPlanId_fkey"
  FOREIGN KEY ("resultPlanId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReplanningRun"
  ADD CONSTRAINT "ReplanningRun_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
