import {
  getDepartmentDashboard,
  getOperationsDashboard,
} from "../services/kpi/dashboardService.js";
import { parseOperationsDashboardQuery } from "../utils/kpiValidation.js";

export const getOperations = async (req, res, next) => {
  try {
    const data = await getOperationsDashboard(
      req.user,
      parseOperationsDashboardQuery(req.query),
    );
    return res.status(200).json({
      success: true,
      message: "Operations dashboard fetched successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const getDepartment = async (req, res, next) => {
  try {
    const data = await getDepartmentDashboard(req.user);
    return res.status(200).json({
      success: true,
      message: "Department dashboard fetched successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
};
