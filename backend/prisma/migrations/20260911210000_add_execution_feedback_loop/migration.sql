CREATE TYPE "BlockExecutionStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

CREATE TYPE "TaskExecutionStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

CREATE TYPE "ExecutionEventAction" AS ENUM (
  'BLOCK_STARTED',
  'TASK_COMPLETED',
  'BLOCK_COMPLETED',
  'EXECUTION_FEEDBACK_GENERATED'
);

CREATE TABLE "BlockExecution" (
  "id" SERIAL NOT NULL,
  "blockId" INTEGER NOT NULL,
  "status" "BlockExecutionStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "actualStart" TIMESTAMP(3),
  "actualEnd" TIMESTAMP(3),
  "actualDurationMin" INTEGER,
  "startVarianceMin" INTEGER,
  "endVarianceMin" INTEGER,
  "durationVarianceMin" INTEGER,
  "wasOverrun" BOOLEAN,
  "overrunMinutes" INTEGER,
  "startedByUserId" INTEGER,
  "completedByUserId" INTEGER,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BlockExecution_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TaskExecution" (
  "id" SERIAL NOT NULL,
  "blockExecutionId" INTEGER NOT NULL,
  "blockTaskId" INTEGER NOT NULL,
  "status" "TaskExecutionStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "actualStart" TIMESTAMP(3),
  "actualEnd" TIMESTAMP(3),
  "actualDurationMin" INTEGER,
  "outputAchievedPct" DOUBLE PRECISION,
  "issueCode" TEXT,
  "notes" TEXT,
  "updatedByUserId" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TaskExecution_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExecutionFeedback" (
  "id" SERIAL NOT NULL,
  "blockExecutionId" INTEGER NOT NULL,
  "feedbackVersion" TEXT NOT NULL DEFAULT 'execution-feedback-v1',
  "requestedDurationMin" INTEGER NOT NULL,
  "predictedDurationMin" INTEGER,
  "reservedDurationMin" INTEGER NOT NULL,
  "actualDurationMin" INTEGER NOT NULL,
  "durationErrorMin" INTEGER,
  "predictedOverrunProb" DOUBLE PRECISION,
  "actualOverrun" BOOLEAN NOT NULL,
  "actualOverrunMinutes" INTEGER NOT NULL,
  "taskSnapshot" JSONB NOT NULL,
  "resourceSnapshot" JSONB,
  "modelVersions" JSONB,
  "contextSnapshot" JSONB,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExecutionFeedback_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExecutionEvent" (
  "id" SERIAL NOT NULL,
  "blockExecutionId" INTEGER NOT NULL,
  "action" "ExecutionEventAction" NOT NULL,
  "actorUserId" INTEGER NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExecutionEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BlockExecution_blockId_key" ON "BlockExecution"("blockId");
CREATE INDEX "BlockExecution_status_updatedAt_idx" ON "BlockExecution"("status", "updatedAt");
CREATE INDEX "BlockExecution_startedByUserId_idx" ON "BlockExecution"("startedByUserId");
CREATE INDEX "BlockExecution_completedByUserId_idx" ON "BlockExecution"("completedByUserId");
CREATE UNIQUE INDEX "TaskExecution_blockTaskId_key" ON "TaskExecution"("blockTaskId");
CREATE INDEX "TaskExecution_blockExecutionId_status_idx" ON "TaskExecution"("blockExecutionId", "status");
CREATE INDEX "TaskExecution_updatedByUserId_idx" ON "TaskExecution"("updatedByUserId");
CREATE UNIQUE INDEX "ExecutionFeedback_blockExecutionId_key" ON "ExecutionFeedback"("blockExecutionId");
CREATE INDEX "ExecutionFeedback_generatedAt_idx" ON "ExecutionFeedback"("generatedAt");
CREATE INDEX "ExecutionFeedback_actualOverrun_generatedAt_idx" ON "ExecutionFeedback"("actualOverrun", "generatedAt");
CREATE INDEX "ExecutionEvent_blockExecutionId_createdAt_idx" ON "ExecutionEvent"("blockExecutionId", "createdAt");
CREATE INDEX "ExecutionEvent_actorUserId_idx" ON "ExecutionEvent"("actorUserId");

ALTER TABLE "BlockExecution" ADD CONSTRAINT "BlockExecution_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "MaintenanceBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BlockExecution" ADD CONSTRAINT "BlockExecution_startedByUserId_fkey" FOREIGN KEY ("startedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BlockExecution" ADD CONSTRAINT "BlockExecution_completedByUserId_fkey" FOREIGN KEY ("completedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TaskExecution" ADD CONSTRAINT "TaskExecution_blockExecutionId_fkey" FOREIGN KEY ("blockExecutionId") REFERENCES "BlockExecution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskExecution" ADD CONSTRAINT "TaskExecution_blockTaskId_fkey" FOREIGN KEY ("blockTaskId") REFERENCES "BlockTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskExecution" ADD CONSTRAINT "TaskExecution_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExecutionFeedback" ADD CONSTRAINT "ExecutionFeedback_blockExecutionId_fkey" FOREIGN KEY ("blockExecutionId") REFERENCES "BlockExecution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExecutionEvent" ADD CONSTRAINT "ExecutionEvent_blockExecutionId_fkey" FOREIGN KEY ("blockExecutionId") REFERENCES "BlockExecution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExecutionEvent" ADD CONSTRAINT "ExecutionEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
