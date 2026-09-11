import prisma from "../config/prisma.js";
import {
  canAccessAsset,
  canAccessMaintenanceTask,
  canAccessSection,
  getAccessScope,
  getMaintenanceTaskAccessWhere,
} from "../utils/accessScope.js";
import { normalizeAssetId, parsePositiveInteger } from "../utils/assetValidation.js";
import createHttpError from "../utils/httpError.js";
import {
  getMaintenanceOrderBy,
  parseMaintenanceInboxQuery,
} from "../utils/maintenanceInboxValidation.js";
import {
  parseMaintenanceBusinessFields,
  validateDepartmentRequirements,
  validateMaintenanceBodyFields,
  validateMaintenanceDates,
} from "../utils/maintenanceValidation.js";
import {
  CANCELLABLE_STATUSES,
  getAllowedActions,
  getOverdueState,
  getOverdueWhere,
  parseCancellationReason,
} from "../utils/maintenanceWorkflow.js";
import { safeUserSelect } from "../utils/safeUser.js";
import {
  latestPredictionQuery,
  predictMaintenanceTask,
  toLatestPredictionResponse,
} from "../services/ai/maintenancePredictionService.js";

const stationInclude = {
  fromStation: true,
  toStation: true,
};

const taskInclude = {
  asset: {
    select: {
      id: true,
      assetId: true,
      name: true,
      department: true,
      assetType: true,
      isActive: true,
      sectionId: true,
      section: {
        include: stationInclude,
      },
    },
  },
  section: {
    include: stationInclude,
  },
  requestedBy: {
    select: safeUserSelect,
  },
  validatedBy: {
    select: safeUserSelect,
  },
  cancelledBy: {
    select: safeUserSelect,
  },
  predictions: latestPredictionQuery,
};

const taskDetailInclude = {
  ...taskInclude,
  predictions: latestPredictionQuery,
};

const assetInclude = {
  section: {
    include: stationInclude,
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

const toMaintenanceTaskResponse = (task, user, now = new Date()) => {
  const { asset, predictions, ...taskData } = task;
  const { section: _assetSection, ...publicAsset } = asset;

  return {
    ...taskData,
    asset: publicAsset,
    ...getOverdueState(task, now),
    allowedActions: getAllowedActions(user, task, { authorized: true }),
    ...(Array.isArray(predictions) && {
      latestPrediction: toLatestPredictionResponse(predictions[0], {
        details: false,
      }),
    }),
  };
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

const findTask = (id) =>
  prisma.maintenanceTask.findUnique({
    where: { id },
    include: taskDetailInclude,
  });

const assertTaskAccess = (user, task) => {
  if (!canAccessMaintenanceTask(user, task)) {
    throw createHttpError(403, "Maintenance request is outside your access scope");
  }
};

const assertRequestedFilterScope = async (user, filters) => {
  const scope = getAccessScope(user);

  if (
    scope.department &&
    filters.department &&
    filters.department !== scope.department
  ) {
    throw createHttpError(403, "Department is outside your access scope");
  }

  if (filters.assetId) {
    const requestedAsset = await prisma.asset.findUnique({
      where: { assetId: filters.assetId },
      include: assetInclude,
    });

    if (requestedAsset && !canAccessAsset(user, requestedAsset)) {
      throw createHttpError(403, "Asset is outside your access scope");
    }
  }

  if (filters.sectionId !== undefined) {
    const requestedSection = await prisma.section.findUnique({
      where: { id: filters.sectionId },
      include: stationInclude,
    });

    if (requestedSection && !canAccessSection(user, requestedSection)) {
      throw createHttpError(403, "Section is outside your access scope");
    }
  }
};

const buildInboxWhere = (user, filters, now) => {
  const directFilters = {
    ...(filters.status && { status: filters.status }),
    ...(filters.department && { department: filters.department }),
    ...(filters.defectSeverity && {
      defectSeverity: filters.defectSeverity,
    }),
    ...(filters.sectionId !== undefined && { sectionId: filters.sectionId }),
    ...(filters.assetId && {
      asset: { is: { assetId: filters.assetId } },
    }),
    ...(filters.workType && {
      workType: { contains: filters.workType, mode: "insensitive" },
    }),
    ...(filters.sourceSystem && { sourceSystem: filters.sourceSystem }),
    ...(filters.mine === true && { requestedByUserId: user.id }),
    ...((filters.dueFrom || filters.dueTo) && {
      dueDate: {
        ...(filters.dueFrom && { gte: filters.dueFrom }),
        ...(filters.dueTo && { lte: filters.dueTo }),
      },
    }),
  };

  const searchWhere = filters.search
    ? {
        OR: [
          { taskId: { contains: filters.search, mode: "insensitive" } },
          { workType: { contains: filters.search, mode: "insensitive" } },
          {
            asset: {
              is: {
                assetId: { contains: filters.search, mode: "insensitive" },
              },
            },
          },
          {
            asset: {
              is: {
                name: { contains: filters.search, mode: "insensitive" },
              },
            },
          },
          {
            section: {
              is: {
                name: { contains: filters.search, mode: "insensitive" },
              },
            },
          },
        ],
      }
    : {};

  return {
    AND: [
      getMaintenanceTaskAccessWhere(user),
      directFilters,
      searchWhere,
      getOverdueWhere(filters.overdue, now),
    ],
  };
};

const assertValidationIntegrity = (user, task) => {
  if (!task.asset.isActive) {
    throw createHttpError(409, "Inactive Asset cannot be validated");
  }

  if (task.asset.department !== task.department) {
    throw createHttpError(409, "Asset department no longer matches the request");
  }

  if (task.asset.sectionId !== task.sectionId) {
    throw createHttpError(409, "Asset location no longer matches the request");
  }

  if (user.role !== "ADMIN" && !canAccessAsset(user, task.asset)) {
    throw createHttpError(403, "Asset is outside your access scope");
  }

  validateFinalState(task.department, task);

  if (!task.workType.trim() || task.requestedDurationMin <= 0) {
    throw createHttpError(409, "Maintenance request is not valid for workflow");
  }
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
      data: toMaintenanceTaskResponse(task, req.user),
    });
  } catch (error) {
    next(error);
  }
};

export const getMaintenanceTasks = async (req, res, next) => {
  try {
    const filters = parseMaintenanceInboxQuery(req.query);
    await assertRequestedFilterScope(req.user, filters);

    const now = new Date();
    const where = buildInboxWhere(req.user, filters, now);
    const [total, tasks] = await prisma.$transaction([
      prisma.maintenanceTask.count({ where }),
      prisma.maintenanceTask.findMany({
        where,
        include: taskInclude,
        orderBy: getMaintenanceOrderBy(filters),
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Maintenance requests fetched successfully",
      data: {
        items: tasks.map((task) =>
          toMaintenanceTaskResponse(task, req.user, now),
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

export const getMaintenanceInboxSummary = async (req, res, next) => {
  try {
    if (Object.keys(req.query).length) {
      throw createHttpError(400, "Inbox summary does not support query filters");
    }

    const scopeWhere = getMaintenanceTaskAccessWhere(req.user);
    const now = new Date();
    const [total, pending, validated, overdue, critical] =
      await prisma.$transaction([
        prisma.maintenanceTask.count({ where: scopeWhere }),
        prisma.maintenanceTask.count({
          where: { AND: [scopeWhere, { status: "PENDING" }] },
        }),
        prisma.maintenanceTask.count({
          where: { AND: [scopeWhere, { status: "VALIDATED" }] },
        }),
        prisma.maintenanceTask.count({
          where: { AND: [scopeWhere, getOverdueWhere(true, now)] },
        }),
        prisma.maintenanceTask.count({
          where: { AND: [scopeWhere, { defectSeverity: "CRITICAL" }] },
        }),
      ]);

    return res.status(200).json({
      success: true,
      message: "Maintenance Inbox summary fetched successfully",
      data: { total, pending, validated, overdue, critical },
    });
  } catch (error) {
    next(error);
  }
};

export const getMaintenanceTaskById = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const task = await findTask(id);

    if (!task) {
      throw createHttpError(404, "Maintenance request not found");
    }

    assertTaskAccess(req.user, task);

    return res.status(200).json({
      success: true,
      message: "Maintenance request fetched successfully",
      data: toMaintenanceTaskResponse(task, req.user),
    });
  } catch (error) {
    next(error);
  }
};

export const updateMaintenanceTask = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const existingTask = await findTask(id);

    if (!existingTask) {
      throw createHttpError(404, "Maintenance request not found");
    }

    assertTaskAccess(req.user, existingTask);

    if (
      req.user.role === "DEPARTMENT_USER" &&
      existingTask.requestedByUserId !== req.user.id
    ) {
      throw createHttpError(403, "You may edit only your own maintenance request");
    }

    if (existingTask.status !== "PENDING") {
      throw createHttpError(409, "Only PENDING maintenance requests can be edited");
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

    const result = await prisma.maintenanceTask.updateMany({
      where: { id, status: "PENDING" },
      data,
    });

    if (result.count !== 1) {
      throw createHttpError(409, "Maintenance request workflow state changed");
    }

    const task = await findTask(id);

    return res.status(200).json({
      success: true,
      message: "Maintenance request updated successfully",
      data: toMaintenanceTaskResponse(task, req.user),
    });
  } catch (error) {
    next(error);
  }
};

export const validateMaintenanceTask = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");

    if (
      req.body !== undefined &&
      (!req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length)
    ) {
      throw createHttpError(400, "Validate action does not accept body fields");
    }

    const existingTask = await findTask(id);

    if (!existingTask) {
      throw createHttpError(404, "Maintenance request not found");
    }

    assertTaskAccess(req.user, existingTask);

    if (existingTask.status !== "PENDING") {
      throw createHttpError(409, "Only PENDING maintenance requests can be validated");
    }

    assertValidationIntegrity(req.user, existingTask);

    const validatedAt = new Date();
    const result = await prisma.maintenanceTask.updateMany({
      where: { id, status: "PENDING" },
      data: {
        status: "VALIDATED",
        validatedAt,
        validatedByUserId: req.user.id,
      },
    });

    if (result.count !== 1) {
      throw createHttpError(409, "Maintenance request workflow state changed");
    }

    try {
      await predictMaintenanceTask({
        taskId: id,
        trigger: "VALIDATION",
      });
    } catch (predictionError) {
      console.warn(
        "[maintenance-prediction]",
        JSON.stringify({
          taskId: id,
          trigger: "VALIDATION",
          status: "FAILED",
          code: predictionError?.code || "PREDICTION_FAILED",
          predictionId: predictionError?.predictionId || null,
        }),
      );
    }

    const task = await findTask(id);

    return res.status(200).json({
      success: true,
      message: "Maintenance request validated successfully",
      data: toMaintenanceTaskResponse(task, req.user),
    });
  } catch (error) {
    next(error);
  }
};

export const cancelMaintenanceTask = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, "maintenance task ID");
    const reason = parseCancellationReason(req.body);
    const existingTask = await findTask(id);

    if (!existingTask) {
      throw createHttpError(404, "Maintenance request not found");
    }

    assertTaskAccess(req.user, existingTask);

    if (
      req.user.role === "DEPARTMENT_USER" &&
      existingTask.requestedByUserId !== req.user.id
    ) {
      throw createHttpError(403, "You may cancel only your own maintenance request");
    }

    if (!CANCELLABLE_STATUSES.includes(existingTask.status)) {
      throw createHttpError(
        409,
        "Only PENDING or VALIDATED maintenance requests can be cancelled",
      );
    }

    const cancelledAt = new Date();
    const result = await prisma.maintenanceTask.updateMany({
      where: { id, status: { in: CANCELLABLE_STATUSES } },
      data: {
        status: "CANCELLED",
        cancelledAt,
        cancelledByUserId: req.user.id,
        cancellationReason: reason,
      },
    });

    if (result.count !== 1) {
      throw createHttpError(409, "Maintenance request workflow state changed");
    }

    const task = await findTask(id);

    return res.status(200).json({
      success: true,
      message: "Maintenance request cancelled successfully",
      data: toMaintenanceTaskResponse(task, req.user),
    });
  } catch (error) {
    next(error);
  }
};
