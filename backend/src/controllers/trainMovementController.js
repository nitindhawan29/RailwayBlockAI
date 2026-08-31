import prisma from "../config/prisma.js";
import {
  canAccessSection,
  canAccessTrafficRecord,
  getTrafficAccessWhere,
} from "../utils/accessScope.js";
import createHttpError from "../utils/httpError.js";
import {
  getOccupancyDurationMin,
  getTrafficOrderBy,
  getTrafficWindowWhere,
  parseTrafficListQuery,
  parseTrafficPathOrQueryId,
  parseTrainMovementBody,
  validateTrafficBodyFields,
  validateTrafficInterval,
} from "../utils/trafficValidation.js";

const sectionInclude = {
  fromStation: true,
  toStation: true,
};

const movementInclude = {
  section: {
    include: sectionInclude,
  },
};

const toTrainMovementResponse = (movement) => ({
  ...movement,
  occupancyDurationMin: getOccupancyDurationMin(
    movement.entryTime,
    movement.exitTime,
  ),
});

const findSection = (id) =>
  prisma.section.findUnique({
    where: { id },
    include: sectionInclude,
  });

const assertSectionAccess = (user, section) => {
  if (!canAccessSection(user, section)) {
    throw createHttpError(403, "Section is outside your access scope");
  }
};

const assertRequestedSectionScope = async (user, sectionId) => {
  if (sectionId === undefined) return;
  const section = await findSection(sectionId);

  if (section && !canAccessSection(user, section)) {
    throw createHttpError(403, "Section is outside your access scope");
  }
};

const handleDuplicate = (error, next) => {
  if (error?.code === "P2002") {
    return next(createHttpError(409, "Train movement already exists"));
  }
  return next(error);
};

export const createTrainMovement = async (req, res, next) => {
  try {
    const body = req.body || {};
    validateTrafficBodyFields(body, { entity: "train" });
    const data = parseTrainMovementBody(body);
    validateTrafficInterval(data.entryTime, data.exitTime);

    const section = await findSection(data.sectionId);
    if (!section) throw createHttpError(404, "Section not found");
    assertSectionAccess(req.user, section);

    const movement = await prisma.trainMovement.create({
      data,
      include: movementInclude,
    });

    return res.status(201).json({
      success: true,
      message: "Train movement created successfully",
      data: toTrainMovementResponse(movement),
    });
  } catch (error) {
    return handleDuplicate(error, next);
  }
};

export const getTrainMovements = async (req, res, next) => {
  try {
    const filters = parseTrafficListQuery(req.query, { entity: "train" });
    await assertRequestedSectionScope(req.user, filters.sectionId);

    const directFilters = {
      ...(filters.sectionId !== undefined && { sectionId: filters.sectionId }),
      ...(filters.trainId && {
        trainId: { contains: filters.trainId, mode: "insensitive" },
      }),
      ...(filters.trainClass && {
        trainClass: { contains: filters.trainClass, mode: "insensitive" },
      }),
      ...(filters.priorityCategory && {
        priorityCategory: {
          contains: filters.priorityCategory,
          mode: "insensitive",
        },
      }),
      ...(filters.direction && { direction: filters.direction }),
      ...(filters.source && { source: filters.source }),
    };
    const where = {
      AND: [
        getTrafficAccessWhere(req.user),
        directFilters,
        getTrafficWindowWhere(filters),
      ],
    };
    const [total, movements] = await prisma.$transaction([
      prisma.trainMovement.count({ where }),
      prisma.trainMovement.findMany({
        where,
        include: movementInclude,
        orderBy: getTrafficOrderBy(filters),
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Train movements fetched successfully",
      data: {
        items: movements.map(toTrainMovementResponse),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.ceil(total / filters.limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getTrainMovementById = async (req, res, next) => {
  try {
    const id = parseTrafficPathOrQueryId(req.params.id, "train movement ID");
    const movement = await prisma.trainMovement.findUnique({
      where: { id },
      include: movementInclude,
    });

    if (!movement) throw createHttpError(404, "Train movement not found");
    if (!canAccessTrafficRecord(req.user, movement)) {
      throw createHttpError(403, "Train movement is outside your access scope");
    }

    return res.status(200).json({
      success: true,
      message: "Train movement fetched successfully",
      data: toTrainMovementResponse(movement),
    });
  } catch (error) {
    next(error);
  }
};

export const updateTrainMovement = async (req, res, next) => {
  try {
    const id = parseTrafficPathOrQueryId(req.params.id, "train movement ID");
    const existing = await prisma.trainMovement.findUnique({
      where: { id },
      include: movementInclude,
    });

    if (!existing) throw createHttpError(404, "Train movement not found");
    assertSectionAccess(req.user, existing.section);

    const body = req.body || {};
    validateTrafficBodyFields(body, { entity: "train", patch: true });
    const data = parseTrainMovementBody(body);
    const finalState = { ...existing, ...data };
    validateTrafficInterval(finalState.entryTime, finalState.exitTime);

    const section = await findSection(finalState.sectionId);
    if (!section) throw createHttpError(404, "Section not found");
    assertSectionAccess(req.user, section);

    const duplicate = await prisma.trainMovement.findFirst({
      where: {
        trainId: finalState.trainId,
        sectionId: finalState.sectionId,
        entryTime: finalState.entryTime,
        NOT: { id },
      },
    });

    if (duplicate) {
      throw createHttpError(409, "Train movement already exists");
    }

    const movement = await prisma.trainMovement.update({
      where: { id },
      data,
      include: movementInclude,
    });

    return res.status(200).json({
      success: true,
      message: "Train movement updated successfully",
      data: toTrainMovementResponse(movement),
    });
  } catch (error) {
    return handleDuplicate(error, next);
  }
};
