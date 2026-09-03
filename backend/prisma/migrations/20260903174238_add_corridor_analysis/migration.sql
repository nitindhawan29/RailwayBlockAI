-- CreateEnum
CREATE TYPE "CorridorAnalysisStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "CorridorAnalysis" (
    "id" SERIAL NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "blockDurationMin" INTEGER NOT NULL,
    "planningStart" TIMESTAMP(3) NOT NULL,
    "planningEnd" TIMESTAMP(3) NOT NULL,
    "status" "CorridorAnalysisStatus" NOT NULL,
    "corridorAvailabilityScore" DOUBLE PRECISION,
    "passengerTrainCount" INTEGER,
    "freightTrainCount" INTEGER,
    "totalTrainCount" INTEGER,
    "modelVersion" TEXT,
    "inputSnapshot" JSONB,
    "warnings" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CorridorAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorridorCandidateWindow" (
    "id" SERIAL NOT NULL,
    "corridorAnalysisId" INTEGER NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "availabilityScore" DOUBLE PRECISION,
    "trafficLoadScore" DOUBLE PRECISION,
    "passengerTrainsAffected" INTEGER NOT NULL,
    "freightTrainsAffected" INTEGER NOT NULL,
    "totalTrainsAffected" INTEGER NOT NULL,
    "affectedTrainMinutes" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CorridorCandidateWindow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CorridorAnalysis_sectionId_planningStart_planningEnd_idx" ON "CorridorAnalysis"("sectionId", "planningStart", "planningEnd");

-- CreateIndex
CREATE INDEX "CorridorCandidateWindow_corridorAnalysisId_startTime_endTim_idx" ON "CorridorCandidateWindow"("corridorAnalysisId", "startTime", "endTime");

-- AddForeignKey
ALTER TABLE "CorridorAnalysis" ADD CONSTRAINT "CorridorAnalysis_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorridorCandidateWindow" ADD CONSTRAINT "CorridorCandidateWindow_corridorAnalysisId_fkey" FOREIGN KEY ("corridorAnalysisId") REFERENCES "CorridorAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
