import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import {
  canAccessSection,
  getAccessScope,
} from "../../utils/accessScope.js";
import createHttpError from "../../utils/httpError.js";
import { getOverdueState } from "../../utils/maintenanceWorkflow.js";

const escapeLike = (value) => value.replace(/[\\%_]/g, "\\$&");

const assertFilterScope = async (user, filters) => {
  const scope = getAccessScope(user);
  if (
    scope.department &&
    filters.department &&
    filters.department !== scope.department
  ) {
    throw createHttpError(403, "Department is outside your access scope");
  }

  if (filters.sectionId !== undefined) {
    const section = await prisma.section.findUnique({
      where: { id: filters.sectionId },
      include: { fromStation: true, toStation: true },
    });
    if (section && !canAccessSection(user, section)) {
      throw createHttpError(403, "Section is outside your access scope");
    }
  }

  return scope;
};

const buildBoardSql = (scope, filters, now) => {
  const taskConditions = [
    Prisma.sql`t."status" = 'VALIDATED'::"MaintenanceStatus"`,
  ];
  const predictionConditions = [Prisma.sql`TRUE`];

  if (!scope.unrestricted) {
    taskConditions.push(Prisma.sql`fs."division" = ${scope.division}`);
    taskConditions.push(Prisma.sql`ts."division" = ${scope.division}`);
  }
  if (scope.department) {
    taskConditions.push(
      Prisma.sql`t."department" = ${scope.department}::"Department"`,
    );
  }
  if (filters.department) {
    taskConditions.push(
      Prisma.sql`t."department" = ${filters.department}::"Department"`,
    );
  }
  if (filters.defectSeverity) {
    taskConditions.push(
      Prisma.sql`t."defectSeverity" = ${filters.defectSeverity}::"DefectSeverity"`,
    );
  }
  if (filters.sectionId !== undefined) {
    taskConditions.push(Prisma.sql`t."sectionId" = ${filters.sectionId}`);
  }
  if (filters.workType) {
    taskConditions.push(
      Prisma.sql`t."workType" ILIKE ${`%${escapeLike(filters.workType)}%`} ESCAPE '\\'`,
    );
  }
  if (filters.search) {
    const search = `%${escapeLike(filters.search)}%`;
    taskConditions.push(Prisma.sql`(
      t."taskId" ILIKE ${search} ESCAPE '\\'
      OR t."workType" ILIKE ${search} ESCAPE '\\'
      OR a."assetId" ILIKE ${search} ESCAPE '\\'
      OR COALESCE(a."name", '') ILIKE ${search} ESCAPE '\\'
      OR s."name" ILIKE ${search} ESCAPE '\\'
    )`);
  }
  if (filters.overdue === true) {
    taskConditions.push(Prisma.sql`t."dueDate" < ${now}`);
  } else if (filters.overdue === false) {
    taskConditions.push(Prisma.sql`t."dueDate" >= ${now}`);
  }
  if (filters.priorityClass) {
    predictionConditions.push(
      Prisma.sql`"priorityClass" = ${filters.priorityClass}`,
    );
  }
  if (filters.riskClass) {
    predictionConditions.push(
      Prisma.sql`"failureRiskClass" = ${filters.riskClass}`,
    );
  }

  const cte = Prisma.sql`
    WITH "boardRows" AS (
      SELECT
        t."id",
        t."taskId",
        t."department"::text AS "department",
        t."workType",
        t."defectSeverity"::text AS "defectSeverity",
        t."dueDate",
        a."assetId" AS "publicAssetId",
        a."name" AS "assetName",
        s."id" AS "sectionId",
        s."externalId" AS "sectionExternalId",
        s."name" AS "sectionName",
        s."distanceKm",
        fs."id" AS "fromStationId",
        fs."code" AS "fromStationCode",
        fs."name" AS "fromStationName",
        ts."id" AS "toStationId",
        ts."code" AS "toStationCode",
        ts."name" AS "toStationName",
        p."id" AS "predictionId",
        p."status"::text AS "predictionStatus",
        p."failureProbability30d",
        p."failureRiskClass",
        p."failureModelVersion",
        p."priorityScore",
        p."priorityClass",
        p."priorityModelVersion",
        p."generatedAt"
      FROM "MaintenanceTask" t
      INNER JOIN "Asset" a ON a."id" = t."assetId"
      INNER JOIN "Section" s ON s."id" = t."sectionId"
      INNER JOIN "Station" fs ON fs."id" = s."fromStationId"
      INNER JOIN "Station" ts ON ts."id" = s."toStationId"
      LEFT JOIN LATERAL (
        SELECT prediction.*
        FROM "MaintenancePrediction" prediction
        WHERE prediction."maintenanceTaskId" = t."id"
          AND prediction."status" IN (
            'SUCCEEDED'::"PredictionStatus",
            'PARTIAL'::"PredictionStatus"
          )
        ORDER BY prediction."generatedAt" DESC, prediction."id" DESC
        LIMIT 1
      ) p ON TRUE
      WHERE ${Prisma.join(taskConditions, " AND ")}
    )
  `;

  return {
    cte,
    predictionWhere: Prisma.join(predictionConditions, " AND "),
  };
};

const toBoardItem = (row, now) => ({
  id: row.id,
  taskId: row.taskId,
  assetId: row.publicAssetId,
  assetName: row.assetName,
  section: {
    id: row.sectionId,
    externalId: row.sectionExternalId,
    name: row.sectionName,
    distanceKm: row.distanceKm,
    fromStation: {
      id: row.fromStationId,
      code: row.fromStationCode,
      name: row.fromStationName,
    },
    toStation: {
      id: row.toStationId,
      code: row.toStationCode,
      name: row.toStationName,
    },
  },
  department: row.department,
  workType: row.workType,
  defectSeverity: row.defectSeverity,
  dueDate: row.dueDate,
  ...getOverdueState({ status: "VALIDATED", dueDate: row.dueDate }, now),
  ai: row.predictionId
    ? {
        status: row.predictionStatus,
        failureProbability30d: row.failureProbability30d,
        failureRiskClass: row.failureRiskClass,
        priorityScore: row.priorityScore,
        priorityClass: row.priorityClass,
        failureModelVersion: row.failureModelVersion,
        priorityModelVersion: row.priorityModelVersion,
        generatedAt: row.generatedAt,
      }
    : null,
});

export const getPriorityBoard = async (user, filters) => {
  const scope = await assertFilterScope(user, filters);
  const now = new Date();
  const { cte, predictionWhere } = buildBoardSql(scope, filters, now);
  const offset = (filters.page - 1) * filters.limit;

  const [countRows, rows] = await prisma.$transaction([
    prisma.$queryRaw(
      Prisma.sql`${cte}
        SELECT COUNT(*)::bigint AS "total"
        FROM "boardRows"
        WHERE ${predictionWhere}`,
    ),
    prisma.$queryRaw(
      Prisma.sql`${cte}
        SELECT *
        FROM "boardRows"
        WHERE ${predictionWhere}
        ORDER BY
          "priorityScore" DESC NULLS LAST,
          "failureProbability30d" DESC NULLS LAST,
          "dueDate" ASC,
          "taskId" ASC
        LIMIT ${filters.limit}
        OFFSET ${offset}`,
    ),
  ]);
  const total = Number(countRows[0]?.total || 0);

  return {
    items: rows.map((row) => toBoardItem(row, now)),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};
