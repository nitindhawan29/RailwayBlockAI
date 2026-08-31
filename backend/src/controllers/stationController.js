import prisma from "../config/prisma.js";
import { getStationDivisionWhere } from "../utils/accessScope.js";

export const createStation = async (req, res, next) => {
  try {
    let { code, name, division, zone } = req.body;

    code = code?.trim().toUpperCase();
    name = name?.trim();

    if (!code || !name) {
      return res.status(400).json({
        success: false,
        message: "Code and name are required",
      });
    }

    const existingStation = await prisma.station.findUnique({
      where: { code },
    });

    if (existingStation) {
      return res.status(409).json({
        success: false,
        message: "Station code already exists",
      });
    }

    const station = await prisma.station.create({
      data: {
        code,
        name,
        division: division?.trim() || null,
        zone: zone?.trim() || null,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Station created successfully",
      data: station,
    });
  } catch (error) {
    next(error);
  }
};

export const getStations = async (req, res, next) => {
  try {
    const { code, name, division, zone } = req.query;
    const authorizedDivisionWhere = getStationDivisionWhere(req.user);

    const stations = await prisma.station.findMany({
      where: {
        AND: [
          {
            ...(code && { code: code.trim().toUpperCase() }),
            ...(name && {
              name: {
                contains: name.trim(),
                mode: "insensitive",
              },
            }),
            ...(division && { division: division.trim() }),
            ...(zone && { zone: zone.trim() }),
          },
          authorizedDivisionWhere,
        ],
      },
    });

    return res.status(200).json({
      success: true,
      message: "Stations fetched successfully",
      data: stations,
    });
  } catch (error) {
    next(error);
  }
};

export const getStationById = async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid station ID",
      });
    }

    const station = await prisma.station.findFirst({
      where: {
        AND: [{ id }, getStationDivisionWhere(req.user)],
      },
    });

    if (!station) {
      return res.status(404).json({
        success: false,
        message: "Station not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Station fetched successfully",
      data: station,
    });
  } catch (error) {
    next(error);
  }
};

export const updateStation = async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid station ID",
      });
    }

    const existingStation = await prisma.station.findUnique({
      where: { id },
    });

    if (!existingStation) {
      return res.status(404).json({
        success: false,
        message: "Station not found",
      });
    }

    let { code, name, division, zone } = req.body;

    if (
      code === undefined &&
      name === undefined &&
      division === undefined &&
      zone === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "At least one valid field is required",
      });
    }

    if (code !== undefined) {
      code = code?.trim().toUpperCase();

      if (!code) {
        return res.status(400).json({
          success: false,
          message: "Code cannot be empty",
        });
      }

      const duplicateStation = await prisma.station.findFirst({
        where: {
          code,
          NOT: { id },
        },
      });

      if (duplicateStation) {
        return res.status(409).json({
          success: false,
          message: "Station code already exists",
        });
      }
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

    const updatedStation = await prisma.station.update({
      where: { id },
      data: {
        ...(code !== undefined && { code }),
        ...(name !== undefined && { name }),
        ...(division !== undefined && {
          division: division?.trim() || null,
        }),
        ...(zone !== undefined && {
          zone: zone?.trim() || null,
        }),
      },
    });

    return res.status(200).json({
      success: true,
      message: "Station updated successfully",
      data: updatedStation,
    });
  } catch (error) {
    next(error);
  }
};
