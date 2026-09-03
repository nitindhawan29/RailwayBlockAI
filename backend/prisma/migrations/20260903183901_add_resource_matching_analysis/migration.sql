-- CreateEnum
CREATE TYPE "ResourceMatchStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateTable
CREATE TABLE "ResourceMatchAnalysis" (
    "id" SERIAL NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "corridorCandidateWindowId" INTEGER,
    "requiredStart" TIMESTAMP(3) NOT NULL,
    "requiredEnd" TIMESTAMP(3) NOT NULL,
    "status" "ResourceMatchStatus" NOT NULL,
    "requirements" JSONB NOT NULL,
    "taskIdsSnapshot" JSONB NOT NULL,
    "allRequirementsSatisfied" BOOLEAN NOT NULL,
    "modelVersion" TEXT,
    "inputSnapshot" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceMatchAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceMatchCandidate" (
    "id" SERIAL NOT NULL,
    "resourceMatchAnalysisId" INTEGER NOT NULL,
    "requirementIndex" INTEGER NOT NULL,
    "resourceId" INTEGER NOT NULL,
    "availabilityProbability" DOUBLE PRECISION,
    "predictionClass" TEXT,
    "eligibleByRules" BOOLEAN NOT NULL,
    "reasons" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceMatchCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResourceMatchAnalysis_sectionId_requiredStart_requiredEnd_idx" ON "ResourceMatchAnalysis"("sectionId", "requiredStart", "requiredEnd");

-- CreateIndex
CREATE INDEX "ResourceMatchAnalysis_corridorCandidateWindowId_idx" ON "ResourceMatchAnalysis"("corridorCandidateWindowId");

-- CreateIndex
CREATE INDEX "ResourceMatchCandidate_resourceId_idx" ON "ResourceMatchCandidate"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "ResourceMatchCandidate_resourceMatchAnalysisId_requirementI_key" ON "ResourceMatchCandidate"("resourceMatchAnalysisId", "requirementIndex", "resourceId");

-- AddForeignKey
ALTER TABLE "ResourceMatchAnalysis" ADD CONSTRAINT "ResourceMatchAnalysis_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceMatchAnalysis" ADD CONSTRAINT "ResourceMatchAnalysis_corridorCandidateWindowId_fkey" FOREIGN KEY ("corridorCandidateWindowId") REFERENCES "CorridorCandidateWindow"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceMatchCandidate" ADD CONSTRAINT "ResourceMatchCandidate_resourceMatchAnalysisId_fkey" FOREIGN KEY ("resourceMatchAnalysisId") REFERENCES "ResourceMatchAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceMatchCandidate" ADD CONSTRAINT "ResourceMatchCandidate_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
