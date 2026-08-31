import prisma from "../config/prisma.js";
import {
  getRequestedSectionDivisionWhere,
  getSectionDivisionWhere,
} from "../utils/accessScope.js";

export const createSection = async (req, res, next) => {
  try {
    let { name, fromStationId, toStationId, distanceKm } = req.body;

    name = name?.trim();

    if (!name || fromStationId === undefined || toStationId === undefined || distanceKm === undefined) {
      return res.status(400).json({
        success: false,
        message: "Name, fromStationId, toStationId and distanceKm are required",
      });
    }

    fromStationId = Number(fromStationId);
    toStationId = Number(toStationId);
    distanceKm = Number(distanceKm);

    if (
      !Number.isInteger(fromStationId) ||
      !Number.isInteger(toStationId) ||
      fromStationId <= 0 ||
      toStationId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Station IDs must be positive integers",
      });
    }

    if (fromStationId === toStationId) {
      return res.status(400).json({
        success: false,
        message: "From station and to station cannot be same",
      });
    }

    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      return res.status(400).json({
        success: false,
        message: "Distance must be greater than 0",
      });
    }

    const stations = await prisma.station.findMany({
      where: {
        id: {
          in: [fromStationId, toStationId],
        },
      },
    });

    if (stations.length !== 2) {
      return res.status(404).json({
        success: false,
        message: "One or both stations not found",
      });
    }

    const existingSection = await prisma.section.findUnique({
      where: {
        fromStationId_toStationId: {
          fromStationId,
          toStationId,
        },
      },
    });

    if (existingSection) {
      return res.status(409).json({
        success: false,
        message: "Section already exists",
      });
    }

    const section = await prisma.section.create({
      data: {
        name,
        fromStationId,
        toStationId,
        distanceKm,
      },
      include: {
        fromStation: true,
        toStation: true,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Section created successfully",
      data: section,
    });
  } catch (error) {
    next(error);
  }
};

export const getSections = async (req, res, next) => {
  try {
    const { fromStationId, toStationId, stationId, division } = req.query;

    const fromId = fromStationId ? Number(fromStationId) : undefined;
    const toId = toStationId ? Number(toStationId) : undefined;
    const anyStationId = stationId ? Number(stationId) : undefined;

    if (
      (fromId !== undefined && (!Number.isInteger(fromId) || fromId <= 0)) ||
      (toId !== undefined && (!Number.isInteger(toId) || toId <= 0)) ||
      (anyStationId !== undefined &&
        (!Number.isInteger(anyStationId) || anyStationId <= 0))
    ) {
      return res.status(400).json({
        success: false,
        message: "Station filter IDs must be positive integers",
      });
    }

    const sections = await prisma.section.findMany({
      where: {
        AND: [
          {
            ...(fromId !== undefined && { fromStationId: fromId }),
            ...(toId !== undefined && { toStationId: toId }),
            ...(anyStationId !== undefined && {
              OR: [
                { fromStationId: anyStationId },
                { toStationId: anyStationId },
              ],
            }),
          },
          ...(division
            ? [getRequestedSectionDivisionWhere(division)]
            : []),
          getSectionDivisionWhere(req.user),
        ],
      },
      include: {
        fromStation: true,
        toStation: true,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Sections fetched successfully",
      data: sections,
    });
  } catch (error) {
    next(error);
  }
};

export const getSectionById = async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid section ID",
      });
    }

    const section = await prisma.section.findFirst({
      where: {
        AND: [{ id }, getSectionDivisionWhere(req.user)],
      },
      include: {
        fromStation: true,
        toStation: true,
      },
    });

    if (!section) {
      return res.status(404).json({
        success: false,
        message: "Section not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Section fetched successfully",
      data: section,
    });
  } catch (error) {
    next(error);
  }
};

export const updateSection = async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid section ID",
      });
    }

    const existingSection = await prisma.section.findUnique({
      where: { id },
    });

    if (!existingSection) {
      return res.status(404).json({
        success: false,
        message: "Section not found",
      });
    }

    let { name, fromStationId, toStationId, distanceKm } = req.body;

    if (
      name === undefined &&
      fromStationId === undefined &&
      toStationId === undefined &&
      distanceKm === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "At least one valid field is required",
      });
    }

    if (name !== undefined) {
      name = name?.trim();

      if (!name) {
        return res.status(400).json({
          success: false,
          message: "Name cannot be empty",
        });
      }
    }

    const finalFromStationId =
      fromStationId !== undefined
        ? Number(fromStationId)
        : existingSection.fromStationId;

    const finalToStationId =
      toStationId !== undefined
        ? Number(toStationId)
        : existingSection.toStationId;

    if (
      !Number.isInteger(finalFromStationId) ||
      !Number.isInteger(finalToStationId) ||
      finalFromStationId <= 0 ||
      finalToStationId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Station IDs must be positive integers",
      });
    }

    if (finalFromStationId === finalToStationId) {
      return res.status(400).json({
        success: false,
        message: "From station and to station cannot be same",
      });
    }

    if (distanceKm !== undefined) {
      distanceKm = Number(distanceKm);

      if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
        return res.status(400).json({
          success: false,
          message: "Distance must be greater than 0",
        });
      }
    }

    const stations = await prisma.station.findMany({
      where: {
        id: {
          in: [finalFromStationId, finalToStationId],
        },
      },
    });

    if (stations.length !== 2) {
      return res.status(404).json({
        success: false,
        message: "One or both stations not found",
      });
    }

    const duplicateSection = await prisma.section.findFirst({
      where: {
        fromStationId: finalFromStationId,
        toStationId: finalToStationId,
        NOT: { id },
      },
    });

    if (duplicateSection) {
      return res.status(409).json({
        success: false,
        message: "Section already exists",
      });
    }

    const updatedSection = await prisma.section.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(fromStationId !== undefined && {
          fromStationId: finalFromStationId,
        }),
        ...(toStationId !== undefined && {
          toStationId: finalToStationId,
        }),
        ...(distanceKm !== undefined && { distanceKm }),
      },
      include: {
        fromStation: true,
        toStation: true,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Section updated successfully",
      data: updatedSection,
    });
  } catch (error) {
    next(error);
  }
};
