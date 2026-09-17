import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api/v1",
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

export const submitMaintenanceTask = async (taskPayload) => {
  try {
    const response = await api.post("/maintenance/tasks", taskPayload);
    return response.data;
  } catch (error) {
    console.error("API Error submitting task:", error);
    throw error;
  }
};

export default api;
