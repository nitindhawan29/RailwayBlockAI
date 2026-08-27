import prisma from "../config/prisma.js";

// POST /api/v1/stations
export const createStation = async (req, res, next) => {
  try {
    const { code, name, division, zone, latitude, longitude } = req.body;
    if (!code || !name || !division || !zone) {
      return res.status(400).json({ success: false, message: "code, name, division, and zone are required fields" });
    }
    const normalizedCode = code.trim().toUpperCase();
    const existing = await prisma.station.findUnique({ where: { code: normalizedCode } });
    if (existing) {
      return res.status(409).json({ success: false, message: `Station code ${normalizedCode} already exists` });
    }
    const station = await prisma.station.create({
      data: {
        code: normalizedCode,
        name: name.trim(),
        division: division.trim(),
        zone: zone.trim(),
        latitude: latitude ? parseFloat(latitude) : null,
        longitude: longitude ? parseFloat(longitude) : null
      }
    });
    res.status(201).json({ success: true, message: "Station created successfully", data: station });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/stations
export const getAllStations = async (req, res, next) => {
  try {
    const { division, zone } = req.query;
    const filter = {};
    if (division) filter.division = { equals: division, mode: "insensitive" };
    if (zone) filter.zone = { equals: zone, mode: "insensitive" };
    const stations = await prisma.station.findMany({ where: filter, orderBy: { code: "asc" } });
    res.json({ success: true, data: stations });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/stations/:id
export const getStationById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, message: "Invalid station ID" });
    const station = await prisma.station.findUnique({ where: { id } });
    if (!station) return res.status(404).json({ success: false, message: "Station not found" });
    res.json({ success: true, data: station });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/stations/:id
export const updateStation = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, message: "Invalid station ID" });
    const existing = await prisma.station.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: "Station not found" });

    const { name, division, zone, latitude, longitude } = req.body;
    const updated = await prisma.station.update({
      where: { id },
      data: {
        ...(name && { name: name.trim() }),
        ...(division && { division: division.trim() }),
        ...(zone && { zone: zone.trim() }),
        ...(latitude !== undefined && { latitude: parseFloat(latitude) }),
        ...(longitude !== undefined && { longitude: parseFloat(longitude) })
      }
    });
    res.json({ success: true, message: "Station updated successfully", data: updated });
  } catch (error) {
    next(error);
  }
};