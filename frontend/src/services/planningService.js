import api from "./api";

export const planningService = {
  /**
   * Run CP-SAT planning for a specific date range.
   * @param {string} startDate - ISO String
   * @param {string} endDate - ISO String
   */
  runPlanning: async (startDate, endDate) => {
    const response = await api.post("/api/v1/orchestrate", {
      startDate,
      endDate,
    });
    return response.data;
  },

  /**
   * Get all past planning runs.
   */
  getPlanningRuns: async () => {
    const response = await api.get("/api/v1/orchestrate");
    return response.data;
  },

  /**
   * Get the result of a specific planning run.
   * @param {string} id - Planning Run ID
   */
  getPlanningResult: async (id) => {
    const response = await api.get(`/api/v1/orchestrate/${id}`);
    return response.data;
  },
};
