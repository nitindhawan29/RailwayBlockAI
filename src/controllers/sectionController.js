import prisma from "../config/prisma.js";

const ALLOWED_LINES = ["UP", "DOWN", "SINGLE", "BOTH"];

// POST /api/v1/sections
export const createSection = async (req, res, next) => {
  try {
    const { code, fromStationId, toStationId, line, trackCount, electrified, lengthKm, division } = req.body;
    if (!code || !fromStationId || !toStationId || !line || !trackCount || !lengthKm || !division) {
      return res.status(400).json({ success: false, message: "Missing required section fields" });
    }
    const parsedFromId = parseInt(fromStationId, 10);
    const parsedToId = parseInt(toStationId, 10);
    if (parsedFromId === parsedToId) {
      return res.status(400).json({ success: false, message: "fromStationId and toStationId cannot be the same" });
    }
    const upperLine = line.toUpperCase();
    if (!ALLOWED_LINES.includes(upperLine)) {
      return res.status(400).json({ success: false, message: `line must be one of: ${ALLOWED_LINES.join(", ")}` });
    }
    if (trackCount <= 0 || lengthKm <= 0) {
      return res.status(400).json({ success: false, message: "trackCount and lengthKm must be greater than zero" });
    }

    const [fromStation, toStation] = await Promise.all([
      prisma.station.findUnique({ where: { id: parsedFromId } }),
      prisma.station.findUnique({ where: { id: parsedToId } })
    ]);
    if (!fromStation || !toStation) {
      return res.status(404).json({ success: false, message: "One or both specified stations do not exist" });
    }

    const normalizedCode = code.trim().toUpperCase();
    const existing = await prisma.section.findUnique({ where: { code: normalizedCode } });
    if (existing) {
      return res.status(409).json({ success: false, message: `Section code ${normalizedCode} already exists` });
    }

    const section = await prisma.section.create({
      data: {
        code: normalizedCode,
        fromStationId: parsedFromId,
        toStationId: parsedToId,
        line: upperLine,
        trackCount: parseInt(trackCount, 10),
        electrified: Boolean(electrified),
        lengthKm: parseFloat(lengthKm),
        division: division.trim()
      },
      include: {
        fromStation: { select: { id: true, code: true, name: true } },
        toStation: { select: { id: true, code: true, name: true } }
      }
    });
    res.status(201).json({ success: true, message: "Section created successfully", data: section });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/sections
export const getAllSections = async (req, res, next) => {
  try {
    const { division, electrified, fromStationId } = req.query;
    const filter = {};
    if (division) filter.division = { equals: division, mode: "insensitive" };
    if (electrified !== undefined) filter.electrified = electrified === "true";
    if (fromStationId) filter.fromStationId = parseInt(fromStationId, 10);

    const sections = await prisma.section.findMany({
      where: filter,
      include: {
        fromStation: { select: { id: true, code: true, name: true } },
        toStation: { select: { id: true, code: true, name: true } }
      },
      orderBy: { code: "asc" }
    });
    res.json({ success: true, data: sections });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/sections/:id
export const getSectionById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, message: "Invalid section ID" });
    const section = await prisma.section.findUnique({
      where: { id },
      include: {
        fromStation: { select: { id: true, code: true, name: true } },
        toStation: { select: { id: true, code: true, name: true } }
      }
    });
    if (!section) return res.status(404).json({ success: false, message: "Section not found" });
    res.json({ success: true, data: section });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/sections/:id
export const updateSection = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, message: "Invalid section ID" });
    const existing = await prisma.section.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: "Section not found" });

    const { line, trackCount, electrified, lengthKm, division } = req.body;
    const updated = await prisma.section.update({
      where: { id },
      data: {
        ...(line && { line: line.toUpperCase() }),
        ...(trackCount && { trackCount: parseInt(trackCount, 10) }),
        ...(electrified !== undefined && { electrified: Boolean(electrified) }),
        ...(lengthKm && { lengthKm: parseFloat(lengthKm) }),
        ...(division && { division: division.trim() })
      },
      include: {
        fromStation: { select: { id: true, code: true, name: true } },
        toStation: { select: { id: true, code: true, name: true } }
      }
    });
    res.json({ success: true, message: "Section updated successfully", data: updated });
  } catch (error) {
    next(error);
  }
};