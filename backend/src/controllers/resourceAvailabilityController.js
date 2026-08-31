import prisma from "../config/prisma.js";
import { canAccessResource } from "../utils/accessScope.js";
import { parsePositiveInteger } from "../utils/assetValidation.js";
import createHttpError from "../utils/httpError.js";
import {
  getAvailabilityDurationMin,
  getAvailabilityWindowWhere,
  parseAvailabilityBody,
  parseAvailabilityQuery,
  validateAvailabilityBodyFields,
  validateAvailabilityInterval,
} from "../utils/resourceValidation.js";

const resourceInclude = {
  baseStation: true,
  currentStation: true,
};

const toAvailabilityResponse = (availability) => ({
  ...availability,
  durationMin: getAvailabilityDurationMin(
    availability.availableFrom,
    availability.availableTo,
  ),
});

const findResource = (id) =>
  prisma.resource.findUnique({
    where: { id },
    include: resourceInclude,
  });

const getAuthorizedResource = async (user, id) => {
  const resource = await findResource(id);
  if (!resource) throw createHttpError(404, "Resource not found");
  if (!canAccessResource(user, resource)) {
    throw createHttpError(403, "Resource is outside your access scope");
  }
  return resource;
};

const findOverlap = (resourceId, availableFrom, availableTo, excludedId) =>
  prisma.resourceAvailability.findFirst({
    where: {
      resourceId,
      availableFrom: { lt: availableTo },
      availableTo: { gt: availableFrom },
      ...(excludedId && { NOT: { id: excludedId } }),
    },
  });

export const createResourceAvailability = async (req, res, next) => {
  try {
    const resourceId = parsePositiveInteger(req.params.id, "resource ID");
    await getAuthorizedResource(req.user, resourceId);

    const body = req.body || {};
    validateAvailabilityBodyFields(body);
    const data = parseAvailabilityBody(body);
    validateAvailabilityInterval(data.availableFrom, data.availableTo);

    const overlap = await findOverlap(
      resourceId,
      data.availableFrom,
      data.availableTo,
    );
    if (overlap) {
      throw createHttpError(409, "Resource availability overlaps an existing interval");
    }

    const availability = await prisma.resourceAvailability.create({
      data: { resourceId, ...data },
    });

    return res.status(201).json({
      success: true,
      message: "Resource availability created successfully",
      data: toAvailabilityResponse(availability),
    });
  } catch (error) {
    next(error);
  }
};

export const getResourceAvailability = async (req, res, next) => {
  try {
    const resourceId = parsePositiveInteger(req.params.id, "resource ID");
    const resource = await getAuthorizedResource(req.user, resourceId);
    const filters = parseAvailabilityQuery(req.query);
    const availability = await prisma.resourceAvailability.findMany({
      where: {
        resourceId,
        ...getAvailabilityWindowWhere(filters),
      },
      orderBy: [{ availableFrom: "asc" }, { id: "asc" }],
    });

    return res.status(200).json({
      success: true,
      message: "Resource availability fetched successfully",
      data: {
        resourceId: resource.resourceId,
        availability: availability.map(toAvailabilityResponse),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateResourceAvailability = async (req, res, next) => {
  try {
    const resourceId = parsePositiveInteger(req.params.id, "resource ID");
    const availabilityId = parsePositiveInteger(
      req.params.availabilityId,
      "availability ID",
    );
    await getAuthorizedResource(req.user, resourceId);

    const existing = await prisma.resourceAvailability.findUnique({
      where: { id: availabilityId },
    });
    if (!existing || existing.resourceId !== resourceId) {
      throw createHttpError(404, "Resource availability not found");
    }

    const body = req.body || {};
    validateAvailabilityBodyFields(body, { patch: true });
    const data = parseAvailabilityBody(body);
    const finalState = { ...existing, ...data };
    validateAvailabilityInterval(
      finalState.availableFrom,
      finalState.availableTo,
    );

    const overlap = await findOverlap(
      resourceId,
      finalState.availableFrom,
      finalState.availableTo,
      availabilityId,
    );
    if (overlap) {
      throw createHttpError(409, "Resource availability overlaps an existing interval");
    }

    const availability = await prisma.resourceAvailability.update({
      where: { id: availabilityId },
      data,
    });

    return res.status(200).json({
      success: true,
      message: "Resource availability updated successfully",
      data: toAvailabilityResponse(availability),
    });
  } catch (error) {
    next(error);
  }
};
