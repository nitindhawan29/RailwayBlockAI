import {
  analyzeCandidateBlock,
  getStoredCandidateBlockAnalysis,
  refreshCandidateBlockAnalysis,
  toCandidateBlockAnalysisResponse,
} from "../services/blockAnalysis/blockAnalysisService.js";
import {
  parseBlockAnalysisBody,
  parseBlockAnalysisId,
  parseRefreshBody,
} from "../utils/blockAnalysisValidation.js";

export const createBlockAnalysis = async (req, res, next) => {
  try {
    const input = parseBlockAnalysisBody(req.body);
    const analysis = await analyzeCandidateBlock(req.user, input);
    return res.status(201).json({
      success: true,
      message: "Candidate block analysis completed",
      data: toCandidateBlockAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};

export const getBlockAnalysis = async (req, res, next) => {
  try {
    const analysisId = parseBlockAnalysisId(req.params.id);
    const analysis = await getStoredCandidateBlockAnalysis(
      req.user,
      analysisId,
    );
    return res.status(200).json({
      success: true,
      message: "Candidate block analysis fetched successfully",
      data: toCandidateBlockAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};

export const refreshBlockAnalysis = async (req, res, next) => {
  try {
    parseRefreshBody(req.body);
    const analysisId = parseBlockAnalysisId(req.params.id);
    const analysis = await refreshCandidateBlockAnalysis(req.user, analysisId);
    return res.status(201).json({
      success: true,
      message: "Candidate block analysis refreshed successfully",
      data: toCandidateBlockAnalysisResponse(analysis),
    });
  } catch (error) {
    return next(error);
  }
};
