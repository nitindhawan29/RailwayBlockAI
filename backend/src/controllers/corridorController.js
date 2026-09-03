import {
  generateCorridorAnalysis,
  getStoredCorridorAnalysis,
  toCorridorAnalysisResponse,
} from "../services/corridor/corridorAnalysisService.js";
import {
  parseCorridorAnalysisId,
  parseCorridorWindowBody,
} from "../utils/corridorValidation.js";

export const createCorridorWindows = async (req, res, next) => {
  try {
    const input = parseCorridorWindowBody(req.body);
    const analysis = await generateCorridorAnalysis(req.user, input);
    return res.status(201).json({
      success: true,
      message: "Corridor candidate windows generated successfully",
      data: toCorridorAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};

export const getCorridorAnalysis = async (req, res, next) => {
  try {
    const analysisId = parseCorridorAnalysisId(req.params.id);
    const analysis = await getStoredCorridorAnalysis(req.user, analysisId);
    return res.status(200).json({
      success: true,
      message: "Corridor analysis fetched successfully",
      data: toCorridorAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};
