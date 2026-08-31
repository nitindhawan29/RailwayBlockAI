import prisma from "../config/prisma.js";
import {
  canAccessAsset,
  canAccessSection,
  getAccessScope,
  getAssetAccessWhere,
} from "../utils/accessScope.js";
import {
  ASSET_CONDITIONS,
  ASSET_SOURCES,
  DEPARTMENTS,
  normalizeAssetId,
  normalizeAssetType,
  normalizeOptionalName,
  parseBoolean,
  parseBooleanFilter,
  parseEnum,
  parseNullableEnum,
  parseOptionalDate,
  parseOptionalNumber,
  parsePositiveInteger,
  validateInspectionScore,
  validateKmRange,
  validateSourceDepartment,
} from "../utils/assetValidation.js";
import createHttpError from "../utils/httpError.js";

const assetInclude = {
  section: {
    include: {
      fromStation: true,
      toStation: true,
    },
  },
};

const sectionInclude = {
  fromStation: true,
  toStation: true,
};

const patchableFields = [
  "assetId",
  "name",
  "department",
  "assetType",
  "sectionId",
  "kmFrom",
  "kmTo",
  "condition",
  "inspectionScore",
  "commissionedAt",
  "lastInspectionAt",
  "lastMaintenanceAt",
  "sourceSystem",
  "isActive",
];

const hasOwn = (object, field) => Object.hasOwn(object, field);

const findSection = (id) =>
  prisma.section.findUnique({
    where: { id },
    include: sectionInclude,
  });

const throwDuplicateAssetId = async (assetId, excludedId) => {
  const duplicate = await prisma.asset.findFirst({
    where: {
      assetId,
      ...(excludedId && { NOT: { id: excludedId } }),
    },
  });

  if (duplicate) {
    throw createHttpError(409, "Asset ID already exists");
  }
};

const handleAssetError = (error, next) => {
  if (error?.code === "P2002") {
    return next(createHttpError(409, "Asset ID already exists"));
  }

  return next(error);
};

export const createAsset = async (req, res, next) => {
  try {
    const body = req.body || {};

    for (const field of [
      "assetId",
      "department",
      "assetType",
      "sectionId",
      "sourceSystem",
    ]) {
      if (!hasOwn(body, field)) {
        throw createHttpError(400, `${field} is required`);
      }
    }

    const assetId = normalizeAssetId(body.assetId);
    const department = parseEnum(body.department, DEPARTMENTS, "department");
    const assetType = normalizeAssetType(body.assetType);
    const sectionId = parsePositiveInteger(body.sectionId, "sectionId");
    const sourceSystem = parseEnum(
      body.sourceSystem,
      ASSET_SOURCES,
      "sourceSystem",
    );

    await throwDuplicateAssetId(assetId);

    const section = await findSection(sectionId);

    if (!section) {
      throw createHttpError(404, "Section not found");
    }

    const kmFrom = hasOwn(body, "kmFrom")
      ? parseOptionalNumber(body.kmFrom, "kmFrom")
      : undefined;
    const kmTo = hasOwn(body, "kmTo")
      ? parseOptionalNumber(body.kmTo, "kmTo")
      : undefined;
    const inspectionScore = hasOwn(body, "inspectionScore")
      ? parseOptionalNumber(body.inspectionScore, "inspectionScore")
      : undefined;

    validateKmRange(kmFrom, kmTo, section.distanceKm);
    validateInspectionScore(inspectionScore);
    validateSourceDepartment(department, sourceSystem);

    const data = {
      assetId,
      department,
      assetType,
      sectionId,
      sourceSystem,
      ...(hasOwn(body, "name") && {
        name: normalizeOptionalName(body.name),
      }),
      ...(hasOwn(body, "kmFrom") && { kmFrom }),
      ...(hasOwn(body, "kmTo") && { kmTo }),
      ...(hasOwn(body, "condition") && {
        condition: parseNullableEnum(
          body.condition,
          ASSET_CONDITIONS,
          "condition",
        ),
      }),
      ...(hasOwn(body, "inspectionScore") && { inspectionScore }),
      ...(hasOwn(body, "commissionedAt") && {
        commissionedAt: parseOptionalDate(
          body.commissionedAt,
          "commissionedAt",
        ),
      }),
      ...(hasOwn(body, "lastInspectionAt") && {
        lastInspectionAt: parseOptionalDate(
          body.lastInspectionAt,
          "lastInspectionAt",
        ),
      }),
      ...(hasOwn(body, "lastMaintenanceAt") && {
        lastMaintenanceAt: parseOptionalDate(
          body.lastMaintenanceAt,
          "lastMaintenanceAt",
        ),
      }),
      ...(hasOwn(body, "isActive") && {
        isActive: parseBoolean(body.isActive, "isActive"),
      }),
    };

    const asset = await prisma.asset.create({
      data,
      include: assetInclude,
    });

    return res.status(201).json({
      success: true,
      message: "Asset created successfully",
      data: asset,
    });
  } catch (error) {
    return handleAssetError(error, next);
  }
};

export const getAssets = async (req, res, next) => {
  try {
    const {
      department,
      sectionId,
      assetType,
      condition,
      sourceSystem,
      isActive,
      search,
    } = req.query;
    const scope = getAccessScope(req.user);
    const requestedDepartment =
      department !== undefined
        ? parseEnum(department, DEPARTMENTS, "department")
        : undefined;

    if (
      scope.department &&
      requestedDepartment &&
      requestedDepartment !== scope.department
    ) {
      throw createHttpError(403, "Department is outside your access scope");
    }

    const requestedSectionId =
      sectionId !== undefined
        ? parsePositiveInteger(sectionId, "sectionId")
        : undefined;

    if (requestedSectionId !== undefined) {
      const requestedSection = await findSection(requestedSectionId);

      if (requestedSection && !canAccessSection(req.user, requestedSection)) {
        throw createHttpError(403, "Section is outside your access scope");
      }
    }

    const requestedAssetType =
      assetType !== undefined ? normalizeAssetType(assetType) : undefined;
    const requestedCondition =
      condition !== undefined
        ? parseEnum(condition, ASSET_CONDITIONS, "condition")
        : undefined;
    const requestedSource =
      sourceSystem !== undefined
        ? parseEnum(sourceSystem, ASSET_SOURCES, "sourceSystem")
        : undefined;
    const requestedActive =
      isActive !== undefined
        ? parseBooleanFilter(isActive, "isActive")
        : undefined;

    if (search !== undefined && (typeof search !== "string" || !search.trim())) {
      throw createHttpError(400, "search must be a non-empty string");
    }

    const filterWhere = {
      ...(requestedDepartment && { department: requestedDepartment }),
      ...(requestedSectionId !== undefined && {
        sectionId: requestedSectionId,
      }),
      ...(requestedAssetType && {
        assetType: {
          equals: requestedAssetType,
          mode: "insensitive",
        },
      }),
      ...(requestedCondition && { condition: requestedCondition }),
      ...(requestedSource && { sourceSystem: requestedSource }),
      ...(requestedActive !== undefined && { isActive: requestedActive }),
      ...(search && {
        OR: [
          {
            assetId: {
              contains: search.trim(),
              mode: "insensitive",
            },
          },
          {
            name: {
              contains: search.trim(),
              mode: "insensitive",
            },
          },
          {
            assetType: {
              contains: search.trim(),
              mode: "insensitive",
            },
          },
        ],
      }),
    };

    const assets = await prisma.asset.findMany({
      where: {
        AND: [filterWhere, getAssetAccessWhere(req.user)],
      },
      include: assetInclude,
      orderBy: { assetId: "asc" },
    });

    return res.status(200).json({
      success: true,
      message: "Assets fetched successfully",
      data: assets,
    });
  } catch (error) {
    next(error);
  }
};

export const getAssetById = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "asset ID");
    const asset = await prisma.asset.findUnique({
      where: { id },
      include: assetInclude,
    });

    if (!asset) {
      throw createHttpError(404, "Asset not found");
    }

    if (!canAccessAsset(req.user, asset)) {
      throw createHttpError(403, "Asset is outside your access scope");
    }

    return res.status(200).json({
      success: true,
      message: "Asset fetched successfully",
      data: asset,
    });
  } catch (error) {
    next(error);
  }
};

export const updateAsset = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "asset ID");
    const existingAsset = await prisma.asset.findUnique({ where: { id } });

    if (!existingAsset) {
      throw createHttpError(404, "Asset not found");
    }

    const body = req.body || {};
    const suppliedFields = patchableFields.filter((field) => hasOwn(body, field));

    if (!suppliedFields.length) {
      throw createHttpError(400, "At least one valid field is required");
    }

    const data = {};

    if (hasOwn(body, "assetId")) {
      data.assetId = normalizeAssetId(body.assetId);
      await throwDuplicateAssetId(data.assetId, id);
    }

    if (hasOwn(body, "name")) {
      data.name = normalizeOptionalName(body.name);
    }

    if (hasOwn(body, "department")) {
      data.department = parseEnum(body.department, DEPARTMENTS, "department");
    }

    if (hasOwn(body, "assetType")) {
      data.assetType = normalizeAssetType(body.assetType);
    }

    if (hasOwn(body, "sectionId")) {
      data.sectionId = parsePositiveInteger(body.sectionId, "sectionId");
    }

    for (const field of ["kmFrom", "kmTo", "inspectionScore"]) {
      if (hasOwn(body, field)) {
        data[field] = parseOptionalNumber(body[field], field);
      }
    }

    if (hasOwn(body, "condition")) {
      data.condition = parseNullableEnum(
        body.condition,
        ASSET_CONDITIONS,
        "condition",
      );
    }

    for (const field of [
      "commissionedAt",
      "lastInspectionAt",
      "lastMaintenanceAt",
    ]) {
      if (hasOwn(body, field)) {
        data[field] = parseOptionalDate(body[field], field);
      }
    }

    if (hasOwn(body, "sourceSystem")) {
      data.sourceSystem = parseEnum(
        body.sourceSystem,
        ASSET_SOURCES,
        "sourceSystem",
      );
    }

    if (hasOwn(body, "isActive")) {
      data.isActive = parseBoolean(body.isActive, "isActive");
    }

    const finalState = { ...existingAsset, ...data };
    const finalSection = await findSection(finalState.sectionId);

    if (!finalSection) {
      throw createHttpError(404, "Section not found");
    }

    validateKmRange(finalState.kmFrom, finalState.kmTo, finalSection.distanceKm);
    validateInspectionScore(finalState.inspectionScore);
    validateSourceDepartment(finalState.department, finalState.sourceSystem);

    const asset = await prisma.asset.update({
      where: { id },
      data,
      include: assetInclude,
    });

    return res.status(200).json({
      success: true,
      message: "Asset updated successfully",
      data: asset,
    });
  } catch (error) {
    return handleAssetError(error, next);
  }
};
