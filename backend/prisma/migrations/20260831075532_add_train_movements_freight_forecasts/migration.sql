-- CreateEnum
CREATE TYPE "TrainDirection" AS ENUM ('UP', 'DN');

-- CreateEnum
CREATE TYPE "TrafficSource" AS ENUM ('TIMETABLE', 'COA', 'GOODS_FORECAST', 'MANUAL', 'SYNTHETIC');

-- CreateTable
CREATE TABLE "TrainMovement" (
    "id" SERIAL NOT NULL,
    "movementId" TEXT NOT NULL,
    "trainId" TEXT NOT NULL,
    "trainClass" TEXT NOT NULL,
    "priorityCategory" TEXT,
    "sectionId" INTEGER NOT NULL,
    "direction" "TrainDirection",
    "entryTime" TIMESTAMP(3) NOT NULL,
    "exitTime" TIMESTAMP(3) NOT NULL,
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "source" "TrafficSource" NOT NULL DEFAULT 'TIMETABLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FreightForecast" (
    "id" SERIAL NOT NULL,
    "forecastId" TEXT NOT NULL,
    "trainId" TEXT NOT NULL,
    "sectionId" INTEGER NOT NULL,
    "direction" "TrainDirection",
    "entryTime" TIMESTAMP(3) NOT NULL,
    "exitTime" TIMESTAMP(3) NOT NULL,
    "confidence" DOUBLE PRECISION,
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "forecastGeneratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "TrafficSource" NOT NULL DEFAULT 'GOODS_FORECAST',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FreightForecast_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TrainMovement_movementId_key" ON "TrainMovement"("movementId");

-- CreateIndex
CREATE INDEX "TrainMovement_sectionId_entryTime_exitTime_idx" ON "TrainMovement"("sectionId", "entryTime", "exitTime");

-- CreateIndex
CREATE INDEX "TrainMovement_trainId_idx" ON "TrainMovement"("trainId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainMovement_trainId_sectionId_entryTime_key" ON "TrainMovement"("trainId", "sectionId", "entryTime");

-- CreateIndex
CREATE UNIQUE INDEX "FreightForecast_forecastId_key" ON "FreightForecast"("forecastId");

-- CreateIndex
CREATE INDEX "FreightForecast_sectionId_entryTime_exitTime_idx" ON "FreightForecast"("sectionId", "entryTime", "exitTime");

-- CreateIndex
CREATE INDEX "FreightForecast_trainId_idx" ON "FreightForecast"("trainId");

-- AddForeignKey
ALTER TABLE "TrainMovement" ADD CONSTRAINT "TrainMovement_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreightForecast" ADD CONSTRAINT "FreightForecast_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
