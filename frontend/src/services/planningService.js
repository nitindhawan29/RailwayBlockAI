import api from "./api";

export const planningService = {
  /**
   * Run CP-SAT planning for a specific date range.
   * @param {string} start - ISO String
   * @param {string} end - ISO String
   */
  runPlanning: async (start, end) => {
    const response = await api.post("/planning/runs", {
      planningWindow: {
        start,
        end,
      },
    });
    return response.data;
  },

  /**
   * Get all past planning runs.
   */
  getPlanningRuns: async (page = 1, limit = 20) => {
    const response = await api.get("/planning/runs", {
      params: { page, limit },
    });
    return response.data;
  },

  /**
   * Get a specific planning run summary.
   * @param {string} id - Planning Run ID
   */
  getPlanningRun: async (id) => {
    const response = await api.get(`/planning/runs/${id}`);
    return response.data;
  },

  /**
   * Get the full result of a specific planning run.
   * @param {string} id - Planning Run ID
   */
  getPlanningResult: async (id) => {
    const response = await api.get(`/planning/runs/${id}/result`);
    return response.data;
  },

  /**
   * Execute the planned blocks.
   * @param {string} id - Planning Run ID
   */
  executeRun: async (id, blockId) => {
    const response = await api.post(`/planning/runs/${id}/execute`, blockId ? { blockId } : {});
    return response.data;
  },
};

