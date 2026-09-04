-- CreateEnum
CREATE TYPE "BlockAnalysisStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateTable
CREATE TABLE "CandidateBlockAnalysis" (
    "id" SERIAL NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "corridorCandidateWindowId" INTEGER NOT NULL,
    "resourceMatchAnalysisId" INTEGER,
    "taskIdsSnapshot" JSONB NOT NULL,
    "requestedDurationMin" INTEGER NOT NULL,
    "candidateStart" TIMESTAMP(3) NOT NULL,
    "candidateEnd" TIMESTAMP(3) NOT NULL,
    "status" "BlockAnalysisStatus" NOT NULL,
    "predictedDurationMin" INTEGER,
    "durationDeltaMin" INTEGER,
    "durationFitsWindow" BOOLEAN,
    "fitShortfallMin" INTEGER,
    "durationModelVersion" TEXT,
    "durationDrivers" JSONB,
    "overrunProbability" DOUBLE PRECISION,
    "overrunRiskClass" TEXT,
    "overrunModelVersion" TEXT,
    "overrunReasons" JSONB,
    "inputSnapshot" JSONB,
    "durationErrorCode" TEXT,
    "durationErrorMessage" TEXT,
    "overrunErrorCode" TEXT,
    "overrunErrorMessage" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateBlockAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CandidateBlockAnalysis_sectionId_candidateStart_candidateEn_idx" ON "CandidateBlockAnalysis"("sectionId", "candidateStart", "candidateEnd");

-- CreateIndex
CREATE INDEX "CandidateBlockAnalysis_corridorCandidateWindowId_idx" ON "CandidateBlockAnalysis"("corridorCandidateWindowId");

-- CreateIndex
CREATE INDEX "CandidateBlockAnalysis_resourceMatchAnalysisId_idx" ON "CandidateBlockAnalysis"("resourceMatchAnalysisId");

-- AddForeignKey
ALTER TABLE "CandidateBlockAnalysis" ADD CONSTRAINT "CandidateBlockAnalysis_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateBlockAnalysis" ADD CONSTRAINT "CandidateBlockAnalysis_corridorCandidateWindowId_fkey" FOREIGN KEY ("corridorCandidateWindowId") REFERENCES "CorridorCandidateWindow"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateBlockAnalysis" ADD CONSTRAINT "CandidateBlockAnalysis_resourceMatchAnalysisId_fkey" FOREIGN KEY ("resourceMatchAnalysisId") REFERENCES "ResourceMatchAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;
