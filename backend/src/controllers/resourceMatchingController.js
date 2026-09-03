import {
  generateResourceMatchAnalysis,
  getStoredResourceMatchAnalysis,
  toResourceMatchAnalysisResponse,
} from "../services/resources/resourceMatchingAnalysisService.js";
import {
  parseResourceMatchAnalysisId,
  parseResourceMatchingBody,
} from "../utils/resourceMatchingValidation.js";

export const createResourceMatchAnalysis = async (req, res, next) => {
  try {
    const input = parseResourceMatchingBody(req.body);
    const analysis = await generateResourceMatchAnalysis(req.user, input);
    return res.status(201).json({
      success: true,
      message: "Resource matching analysis completed successfully",
      data: toResourceMatchAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};

export const getResourceMatchAnalysis = async (req, res, next) => {
  try {
    const analysisId = parseResourceMatchAnalysisId(req.params.id);
    const analysis = await getStoredResourceMatchAnalysis(req.user, analysisId);
    return res.status(200).json({
      success: true,
      message: "Resource matching analysis fetched successfully",
      data: toResourceMatchAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};
