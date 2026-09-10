import { getBlockDetail } from "../services/planning/blockDetailService.js";
import { parsePlanningReadId } from "../utils/planningReadValidation.js";

export const getBlock = async (req, res, next) => {
  try {
    const data = await getBlockDetail(
      req.user,
      parsePlanningReadId(req.params.blockId, "blockId"),
    );
    return res.status(200).json({ success: true, message: "Block fetched successfully", data });
  } catch (error) {
    return next(error);
  }
};
