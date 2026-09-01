import {
  checkHealth,
  getModelsStatus,
} from "../services/ai/aiHealthService.js";

export const getAiHealth = async (req, res, next) => {
  try {
    const result = await checkHealth();
    return res.status(200).json({
      success: true,
      message: "AI service is healthy",
      data: {
        backend: "healthy",
        aiService: result.data.status,
        service: result.data.service,
        ...(result.data.modelsLoaded !== undefined && {
          modelsLoaded: result.data.modelsLoaded,
        }),
        requestId: result.requestId,
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAiStatus = async (req, res, next) => {
  try {
    const result = await getModelsStatus();
    return res.status(200).json({
      success: true,
      message: "AI model status fetched successfully",
      data: {
        aiService: "healthy",
        models: result.data.models,
        requestId: result.requestId,
      },
    });
  } catch (error) {
    return next(error);
  }
};
