import api from "./api";

export const maintenanceService = {
  createTask: async (payload) => {
    const res = await api.post("/maintenance/tasks", payload);
    return res.data;
  },
  getTasks: async (params) => {
    const res = await api.get("/maintenance/tasks", { params });
    return res.data;
  },
  validateTask: async (id, payload) => {
    // wait, what is the validate endpoint?
    const res = await api.post(`/maintenance/tasks/${id}/validate`, payload);
    return res.data;
  }
};