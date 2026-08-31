import prisma from "../config/prisma.js";
import {
  canAccessAsset,
  canAccessMaintenanceTask,
  canAccessSection,
  getMaintenanceTaskAccessWhere,
} from "../utils/accessScope.js";
import { normalizeAssetId, parsePositiveInteger } from "../utils/assetValidation.js";
import createHttpError from "../utils/httpError.js";
import {
  DEFECT_SEVERITIES,
  MAINTENANCE_STATUSES,
  parseMaintenanceBusinessFields,
  parseMaintenanceEnum,
  validateDepartmentRequirements,
  validateMaintenanceBodyFields,
  validateMaintenanceDates,
} from "../utils/maintenanceValidation.js";
import { safeUserSelect } from "../utils/safeUser.js";

const taskInclude = {
  asset: {
    select: {
      id: true,
      assetId: true,
      name: true,
      department: true,
      assetType: true,
      isActive: true,
    },
  },
  section: {
    include: {
      fromStation: true,
      toStation: true,
    },
  },
  requestedBy: {
    select: safeUserSelect,
  },
};

const assetInclude = {
  section: {
    include: {
      fromStation: true,
      toStation: true,
    },
  },
};

const createDefaults = {
  requestedCrewSize: null,
  trafficBlockRequired: false,
  machineRequired: null,
  disconnectionRequired: false,
  powerBlockRequired: false,
  towerWagonRequired: false,
  remarks: null,
};

const resolveAsset = async (publicAssetId, user, expectedDepartment) => {
  const assetId = normalizeAssetId(publicAssetId);
  const asset = await prisma.asset.findUnique({
    where: { assetId },
    include: assetInclude,
  });

  if (!asset) {
    throw createHttpError(404, "Asset not found");
  }

  if (!asset.isActive) {
    throw createHttpError(400, "Inactive Asset cannot be used");
  }

  if (asset.department !== expectedDepartment) {
    throw createHttpError(403, "Asset is outside the authorized department");
  }

  if (user.role !== "ADMIN" && !canAccessAsset(user, asset)) {
    throw createHttpError(403, "Asset is outside your access scope");
  }

  return asset;
};

const validateFinalState = (department, state) => {
  validateMaintenanceDates(state);
  validateDepartmentRequirements(department, state);
};

export const createMaintenanceTask = async (req, res, next) => {
  try {
    const body = req.body || {};
    validateMaintenanceBodyFields(body);

    const asset = await resolveAsset(body.assetId, req.user, req.user.department);
    const businessData = parseMaintenanceBusinessFields(body);
    const finalState = { ...createDefaults, ...businessData };

    validateFinalState(req.user.department, finalState);

    const task = await prisma.maintenanceTask.create({
      data: {
        ...businessData,
        assetId: asset.id,
        sectionId: asset.sectionId,
        department: req.user.department,
        requestedByUserId: req.user.id,
        status: "PENDING",
        sourceSystem: "USER_REQUEST",
      },
      include: taskInclude,
    });

    return res.status(201).json({
      success: true,
      message: "Maintenance request created successfully",
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaintenanceTasks = async (req, res, next) => {
  try {
    const allowedFilters = ["assetId", "sectionId", "status"];
    const unsupportedFilter = Object.keys(req.query).find(
      (field) => !allowedFilters.includes(field),
    );

    if (unsupportedFilter) {
      throw createHttpError(400, `${unsupportedFilter} is not a supported filter`);
    }

    const { assetId, sectionId, status } = req.query;
    const publicAssetId =
      assetId !== undefined ? normalizeAssetId(assetId) : undefined;
    const requestedSectionId =
      sectionId !== undefined
        ? parsePositiveInteger(sectionId, "sectionId")
        : undefined;
    const requestedStatus =
      status !== undefined
        ? parseMaintenanceEnum(status, MAINTENANCE_STATUSES, "status")
        : undefined;

    if (publicAssetId) {
      const requestedAsset = await prisma.asset.findUnique({
        where: { assetId: publicAssetId },
        include: assetInclude,
      });

      if (requestedAsset && !canAccessAsset(req.user, requestedAsset)) {
        throw createHttpError(403, "Asset is outside your access scope");
      }
    }

    if (requestedSectionId !== undefined) {
      const requestedSection = await prisma.section.findUnique({
        where: { id: requestedSectionId },
        include: {
          fromStation: true,
          toStation: true,
        },
      });

      if (requestedSection && !canAccessSection(req.user, requestedSection)) {
        throw createHttpError(403, "Section is outside your access scope");
      }
    }

    const tasks = await prisma.maintenanceTask.findMany({
      where: {
        AND: [
          {
            ...(publicAssetId && {
              asset: { is: { assetId: publicAssetId } },
            }),
            ...(requestedSectionId !== undefined && {
              sectionId: requestedSectionId,
            }),
            ...(requestedStatus && { status: requestedStatus }),
          },
          getMaintenanceTaskAccessWhere(req.user),
        ],
      },
      include: taskInclude,
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      message: "Maintenance requests fetched successfully",
      data: tasks,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaintenanceTaskById = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const task = await prisma.maintenanceTask.findUnique({
      where: { id },
      include: taskInclude,
    });

    if (!task) {
      throw createHttpError(404, "Maintenance request not found");
    }

    if (!canAccessMaintenanceTask(req.user, task)) {
      throw createHttpError(403, "Maintenance request is outside your access scope");
    }

    return res.status(200).json({
      success: true,
      message: "Maintenance request fetched successfully",
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMaintenanceTask = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const existingTask = await prisma.maintenanceTask.findUnique({
      where: { id },
      include: taskInclude,
    });

    if (!existingTask) {
      throw createHttpError(404, "Maintenance request not found");
    }

    if (!canAccessMaintenanceTask(req.user, existingTask)) {
      throw createHttpError(403, "Maintenance request is outside your access scope");
    }

    if (req.user.role === "DEPARTMENT_USER") {
      if (existingTask.requestedByUserId !== req.user.id) {
        throw createHttpError(403, "You may edit only your own maintenance request");
      }

      if (existingTask.status !== "PENDING") {
        throw createHttpError(403, "Only PENDING maintenance requests can be edited");
      }
    }

    const body = req.body || {};
    validateMaintenanceBodyFields(body, { patch: true });
    const businessData = parseMaintenanceBusinessFields(body);
    const data = { ...businessData };

    if (Object.hasOwn(body, "assetId")) {
      const asset = await resolveAsset(
        body.assetId,
        req.user,
        existingTask.department,
      );
      data.assetId = asset.id;
      data.sectionId = asset.sectionId;
    }

    const finalState = { ...existingTask, ...businessData };
    validateFinalState(existingTask.department, finalState);

    const task = await prisma.maintenanceTask.update({
      where: { id },
      data,
      include: taskInclude,
    });

    return res.status(200).json({
      success: true,
      message: "Maintenance request updated successfully",
      data: task,
    });
  } catch (error) {
    next(error);
  }
};
