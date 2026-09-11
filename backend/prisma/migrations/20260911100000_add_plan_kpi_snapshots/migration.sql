-- CreateTable
CREATE TABLE "PlanKpiSnapshot" (
    "id" SERIAL NOT NULL,
    "planId" INTEGER NOT NULL,
    "calculatorVersion" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "departmentBreakdown" JSONB,
    "sectionBreakdown" JSONB,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanKpiSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanKpiSnapshot_planId_idx" ON "PlanKpiSnapshot"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanKpiSnapshot_planId_calculatorVersion_key" ON "PlanKpiSnapshot"("planId", "calculatorVersion");

-- AddForeignKey
ALTER TABLE "PlanKpiSnapshot" ADD CONSTRAINT "PlanKpiSnapshot_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
