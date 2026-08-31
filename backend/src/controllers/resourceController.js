import prisma from "../config/prisma.js";
import {
  canAccessResource,
  canAccessResourceBaseStation,
  getAccessScope,
  getResourceAccessWhere,
} from "../utils/accessScope.js";
import createHttpError from "../utils/httpError.js";
import {
  getNextAvailableAt,
  getResourceOrderBy,
  parseResourceBody,
  parseResourceListQuery,
  validateResourceBodyFields,
  validateResourceTypeDepartment,
} from "../utils/resourceValidation.js";
import { parsePositiveInteger } from "../utils/assetValidation.js";

const hasOwn = (object, field) => Object.hasOwn(object, field);

const resourceInclude = (referenceTime = new Date()) => ({
  baseStation: true,
  currentStation: true,
  availability: {
    where: { availableFrom: { gte: referenceTime } },
    orderBy: { availableFrom: "asc" },
    take: 1,
  },
});

const toResourceResponse = (resource, referenceTime = new Date()) => {
  const { availability, ...response } = resource;
  return {
    ...response,
    nextAvailableAt: getNextAvailableAt(availability || [], referenceTime),
  };
};

const findStation = (id) => prisma.station.findUnique({ where: { id } });

const assertStationExists = async (id, label) => {
  const station = await findStation(id);
  if (!station) throw createHttpError(404, `${label} station not found`);
  return station;
};

const throwDuplicateResourceId = async (resourceId, excludedId) => {
  const duplicate = await prisma.resource.findFirst({
    where: {
      resourceId,
      ...(excludedId && { NOT: { id: excludedId } }),
    },
  });
  if (duplicate) throw createHttpError(409, "Resource ID already exists");
};

const handleResourceError = (error, next) => {
  if (error?.code === "P2002") {
    return next(createHttpError(409, "Resource ID already exists"));
  }
  return next(error);
};

export const createResource = async (req, res, next) => {
  try {
    const body = req.body || {};
    validateResourceBodyFields(body);
    const data = parseResourceBody(body, { create: true });
    validateResourceTypeDepartment(data.resourceType, data.department ?? null);
    await throwDuplicateResourceId(data.resourceId);
    await assertStationExists(data.baseStationId, "Base");
    if (data.currentStationId !== undefined && data.currentStationId !== null) {
      await assertStationExists(data.currentStationId, "Current");
    }

    const referenceTime = new Date();
    const resource = await prisma.resource.create({
      data,
      include: resourceInclude(referenceTime),
    });

    return res.status(201).json({
      success: true,
      message: "Resource created successfully",
      data: toResourceResponse(resource, referenceTime),
    });
  } catch (error) {
    return handleResourceError(error, next);
  }
};

export const getResources = async (req, res, next) => {
  try {
    const filters = parseResourceListQuery(req.query);
    const scope = getAccessScope(req.user);

    if (
      scope.department &&
      filters.department &&
      filters.department !== scope.department
    ) {
      throw createHttpError(403, "Department is outside your access scope");
    }
    if (!scope.unrestricted && filters.isActive === false) {
      throw createHttpError(403, "Inactive resources are outside your list scope");
    }
    if (filters.baseStationId !== undefined) {
      const station = await findStation(filters.baseStationId);
      if (station && !canAccessResourceBaseStation(req.user, station)) {
        throw createHttpError(403, "Base station is outside your access scope");
      }
    }

    const filterWhere = {
      ...(filters.resourceType && { resourceType: filters.resourceType }),
      ...(filters.department && { department: filters.department }),
      ...(filters.baseStationId !== undefined && {
        baseStationId: filters.baseStationId,
      }),
      ...(filters.currentStationId !== undefined && {
        currentStationId: filters.currentStationId,
      }),
      ...(filters.status && { status: filters.status }),
      ...(!scope.unrestricted
        ? { isActive: true }
        : filters.isActive !== undefined
          ? { isActive: filters.isActive }
          : {}),
      ...(filters.search && {
        OR: [
          {
            resourceId: {
              contains: filters.search,
              mode: "insensitive",
            },
          },
          {
            name: {
              contains: filters.search,
              mode: "insensitive",
            },
          },
        ],
      }),
    };
    const where = {
      AND: [getResourceAccessWhere(req.user), filterWhere],
    };
    const referenceTime = new Date();
    const [total, resources] = await prisma.$transaction([
      prisma.resource.count({ where }),
      prisma.resource.findMany({
        where,
        include: resourceInclude(referenceTime),
        orderBy: getResourceOrderBy(filters),
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Resources fetched successfully",
      data: {
        items: resources.map((resource) =>
          toResourceResponse(resource, referenceTime),
        ),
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

export const getResourceById = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "resource ID");
    const referenceTime = new Date();
    const resource = await prisma.resource.findUnique({
      where: { id },
      include: resourceInclude(referenceTime),
    });

    if (!resource) throw createHttpError(404, "Resource not found");
    if (!canAccessResource(req.user, resource)) {
      throw createHttpError(403, "Resource is outside your access scope");
    }

    return res.status(200).json({
      success: true,
      message: "Resource fetched successfully",
      data: toResourceResponse(resource, referenceTime),
    });
  } catch (error) {
    next(error);
  }
};

export const updateResource = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "resource ID");
    const existing = await prisma.resource.findUnique({ where: { id } });
    if (!existing) throw createHttpError(404, "Resource not found");

    const body = req.body || {};
    validateResourceBodyFields(body, { patch: true });
    const data = parseResourceBody(body);
    const finalState = { ...existing, ...data };
    validateResourceTypeDepartment(
      finalState.resourceType,
      finalState.department,
    );

    if (hasOwn(data, "resourceId")) {
      await throwDuplicateResourceId(data.resourceId, id);
    }
    await assertStationExists(finalState.baseStationId, "Base");
    if (finalState.currentStationId !== null) {
      await assertStationExists(finalState.currentStationId, "Current");
    }

    const referenceTime = new Date();
    const resource = await prisma.resource.update({
      where: { id },
      data,
      include: resourceInclude(referenceTime),
    });

    return res.status(200).json({
      success: true,
      message: "Resource updated successfully",
      data: toResourceResponse(resource, referenceTime),
    });
  } catch (error) {
    return handleResourceError(error, next);
  }
};
