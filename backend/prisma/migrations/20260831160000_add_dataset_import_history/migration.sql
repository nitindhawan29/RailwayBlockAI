-- CreateEnum
CREATE TYPE "ImportType" AS ENUM ('STATIONS', 'SECTIONS', 'TMS', 'SMMS', 'TDMS', 'TRAINS', 'GOODS_FORECAST', 'RESOURCES', 'HISTORICAL_BLOCKS');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- AlterTable
ALTER TABLE "Section" ADD COLUMN "externalId" TEXT;

-- AlterTable
ALTER TABLE "MaintenanceTask" ALTER COLUMN "requestedByUserId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" SERIAL NOT NULL,
    "importType" "ImportType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "datasetCommit" TEXT,
    "status" "ImportStatus" NOT NULL DEFAULT 'PENDING',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "insertedRows" INTEGER NOT NULL DEFAULT 0,
    "updatedRows" INTEGER NOT NULL DEFAULT 0,
    "skippedRows" INTEGER NOT NULL DEFAULT 0,
    "rejectedRows" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportError" (
    "id" SERIAL NOT NULL,
    "importJobId" INTEGER NOT NULL,
    "rowNumber" INTEGER,
    "errorCode" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "rawData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportError_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricalBlock" (
    "id" SERIAL NOT NULL,
    "blockId" TEXT NOT NULL,
    "department" "Department" NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "requestedDurationMin" INTEGER NOT NULL,
    "grantedDurationMin" INTEGER,
    "actualDurationMin" INTEGER NOT NULL,
    "blockOverrun" BOOLEAN NOT NULL,
    "overrunReason" TEXT,
    "previousConditionPoor" BOOLEAN NOT NULL,
    "assetFailedWithin30Days" BOOLEAN NOT NULL,
    "trainsAffected" INTEGER NOT NULL,
    "historicalFeatures" JSONB,
    "blockDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoricalBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Section_externalId_key" ON "Section"("externalId");

-- CreateIndex
CREATE INDEX "ImportJob_importType_createdAt_idx" ON "ImportJob"("importType", "createdAt");

-- CreateIndex
CREATE INDEX "ImportError_importJobId_idx" ON "ImportError"("importJobId");

-- CreateIndex
CREATE UNIQUE INDEX "HistoricalBlock_blockId_key" ON "HistoricalBlock"("blockId");

-- CreateIndex
CREATE INDEX "HistoricalBlock_sectionId_blockDate_idx" ON "HistoricalBlock"("sectionId", "blockDate");

-- CreateIndex
CREATE INDEX "HistoricalBlock_department_idx" ON "HistoricalBlock"("department");

-- AddForeignKey
ALTER TABLE "ImportError" ADD CONSTRAINT "ImportError_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistoricalBlock" ADD CONSTRAINT "HistoricalBlock_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
