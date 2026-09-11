import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api/v1",
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ADD THIS: The exact Login API call expected by the backend
export const loginUser = async (emailOrId, password) => {
  try {
    const response = await api.post("/auth/login", {
      email: emailOrId,
      password: password,
    });
    return response.data;
  } catch (error) {
    console.error("Login API Error:", error);
    throw error;
  }
};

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
