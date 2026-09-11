import { getPlanComparison } from "../services/kpi/planComparisonService.js";
import { getPlanKpis } from "../services/kpi/planKpiService.js";
import { parsePlanningReadId } from "../utils/planningReadValidation.js";
import { parsePlanningRunId } from "../utils/planningValidation.js";

export const getKpis = async (req, res, next) => {
  try {
    const data = await getPlanKpis(
      req.user,
      parsePlanningReadId(req.params.planId, "planId"),
    );
    return res.status(200).json({
      success: true,
      message: "Plan KPIs fetched successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const getComparison = async (req, res, next) => {
  try {
    const data = await getPlanComparison(
      req.user,
      parsePlanningRunId(req.params.id),
    );
    return res.status(200).json({
      success: true,
      message: "Planning comparison fetched successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
};
