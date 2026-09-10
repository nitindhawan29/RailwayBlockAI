-- CreateEnum
CREATE TYPE "PlanAuditAction" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'LOCKED', 'ALTERNATIVE_REJECTED');

-- AlterEnum
ALTER TYPE "PlanStatus" ADD VALUE 'LOCKED';

-- AlterTable
ALTER TABLE "PlanningRun" ADD COLUMN "operationalPlanId" INTEGER;

-- CreateTable
CREATE TABLE "PlanAuditEvent" (
    "id" SERIAL NOT NULL,
    "planId" INTEGER NOT NULL,
    "action" "PlanAuditAction" NOT NULL,
    "actorUserId" INTEGER NOT NULL,
    "fromStatus" "PlanStatus",
    "toStatus" "PlanStatus",
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanAuditEvent_planId_createdAt_idx" ON "PlanAuditEvent"("planId", "createdAt");

-- CreateIndex
CREATE INDEX "PlanAuditEvent_actorUserId_idx" ON "PlanAuditEvent"("actorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningRun_operationalPlanId_key" ON "PlanningRun"("operationalPlanId");

-- AddForeignKey
ALTER TABLE "PlanningRun" ADD CONSTRAINT "PlanningRun_operationalPlanId_fkey" FOREIGN KEY ("operationalPlanId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanAuditEvent" ADD CONSTRAINT "PlanAuditEvent_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanAuditEvent" ADD CONSTRAINT "PlanAuditEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
