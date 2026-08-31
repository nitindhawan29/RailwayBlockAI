-- CreateEnum
CREATE TYPE "AssetCondition" AS ENUM ('GOOD', 'FAIR', 'POOR', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AssetSource" AS ENUM ('TMS', 'SMMS', 'TDMS', 'MANUAL', 'SYNTHETIC');

-- CreateTable
CREATE TABLE "Asset" (
    "id" SERIAL NOT NULL,
    "assetId" TEXT NOT NULL,
    "name" TEXT,
    "department" "Department" NOT NULL,
    "assetType" TEXT NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "kmFrom" DOUBLE PRECISION,
    "kmTo" DOUBLE PRECISION,
    "condition" "AssetCondition",
    "inspectionScore" DOUBLE PRECISION,
    "commissionedAt" TIMESTAMP(3),
    "lastInspectionAt" TIMESTAMP(3),
    "lastMaintenanceAt" TIMESTAMP(3),
    "sourceSystem" "AssetSource" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Asset_assetId_key" ON "Asset"("assetId");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
