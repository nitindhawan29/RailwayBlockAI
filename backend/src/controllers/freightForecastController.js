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
  parseFreightForecastBody,
  parseTrafficListQuery,
  parseTrafficPathOrQueryId,
  validateTrafficBodyFields,
  validateTrafficInterval,
} from "../utils/trafficValidation.js";

const sectionInclude = {
  fromStation: true,
  toStation: true,
};

const forecastInclude = {
  section: {
    include: sectionInclude,
  },
};

const toFreightForecastResponse = (forecast) => ({
  ...forecast,
  occupancyDurationMin: getOccupancyDurationMin(
    forecast.entryTime,
    forecast.exitTime,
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
    return next(createHttpError(409, "Freight forecast already exists"));
  }
  return next(error);
};

export const createFreightForecast = async (req, res, next) => {
  try {
    const body = req.body || {};
    validateTrafficBodyFields(body, { entity: "freight" });
    const data = parseFreightForecastBody(body);
    validateTrafficInterval(data.entryTime, data.exitTime);

    const section = await findSection(data.sectionId);
    if (!section) throw createHttpError(404, "Section not found");
    assertSectionAccess(req.user, section);

    const forecast = await prisma.freightForecast.create({
      data,
      include: forecastInclude,
    });

    return res.status(201).json({
      success: true,
      message: "Freight forecast created successfully",
      data: toFreightForecastResponse(forecast),
    });
  } catch (error) {
    return handleDuplicate(error, next);
  }
};

export const getFreightForecasts = async (req, res, next) => {
  try {
    const filters = parseTrafficListQuery(req.query, { entity: "freight" });
    await assertRequestedSectionScope(req.user, filters.sectionId);

    const directFilters = {
      ...(filters.sectionId !== undefined && { sectionId: filters.sectionId }),
      ...(filters.trainId && {
        trainId: { contains: filters.trainId, mode: "insensitive" },
      }),
      ...(filters.direction && { direction: filters.direction }),
      ...(filters.source && { source: filters.source }),
      ...(filters.minConfidence !== undefined && {
        confidence: { gte: filters.minConfidence },
      }),
    };
    const where = {
      AND: [
        getTrafficAccessWhere(req.user),
        directFilters,
        getTrafficWindowWhere(filters),
      ],
    };
    const [total, forecasts] = await prisma.$transaction([
      prisma.freightForecast.count({ where }),
      prisma.freightForecast.findMany({
        where,
        include: forecastInclude,
        orderBy: getTrafficOrderBy(filters),
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Freight forecasts fetched successfully",
      data: {
        items: forecasts.map(toFreightForecastResponse),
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

export const getFreightForecastById = async (req, res, next) => {
  try {
    const id = parseTrafficPathOrQueryId(req.params.id, "freight forecast ID");
    const forecast = await prisma.freightForecast.findUnique({
      where: { id },
      include: forecastInclude,
    });

    if (!forecast) throw createHttpError(404, "Freight forecast not found");
    if (!canAccessTrafficRecord(req.user, forecast)) {
      throw createHttpError(403, "Freight forecast is outside your access scope");
    }

    return res.status(200).json({
      success: true,
      message: "Freight forecast fetched successfully",
      data: toFreightForecastResponse(forecast),
    });
  } catch (error) {
    next(error);
  }
};

export const updateFreightForecast = async (req, res, next) => {
  try {
    const id = parseTrafficPathOrQueryId(req.params.id, "freight forecast ID");
    const existing = await prisma.freightForecast.findUnique({
      where: { id },
      include: forecastInclude,
    });

    if (!existing) throw createHttpError(404, "Freight forecast not found");
    assertSectionAccess(req.user, existing.section);

    const body = req.body || {};
    validateTrafficBodyFields(body, { entity: "freight", patch: true });
    const data = parseFreightForecastBody(body);
    const finalState = { ...existing, ...data };
    validateTrafficInterval(finalState.entryTime, finalState.exitTime);

    const section = await findSection(finalState.sectionId);
    if (!section) throw createHttpError(404, "Section not found");
    assertSectionAccess(req.user, section);

    const forecast = await prisma.freightForecast.update({
      where: { id },
      data,
      include: forecastInclude,
    });

    return res.status(200).json({
      success: true,
      message: "Freight forecast updated successfully",
      data: toFreightForecastResponse(forecast),
    });
  } catch (error) {
    return handleDuplicate(error, next);
  }
};
