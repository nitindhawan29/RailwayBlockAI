import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api/v1",
  withCredentials: true,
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

// Authentication APIs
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

export const logoutUser = async () => {
  try {
    const response = await api.post("/auth/logout");
    localStorage.removeItem("token");
    return response.data;
  } catch (error) {
    console.error("Logout API Error:", error);
    throw error;
  }
};

export const getCurrentUser = async () => {
  try {
    const response = await api.get("/auth/me");
    return response.data;
  } catch (error) {
    console.error("Fetch Current User Error:", error);
    throw error;
  }
};

// Master Data APIs
export const fetchStations = async () => {
  try {
    const response = await api.get("/stations");
    return response.data;
  } catch (error) {
    console.error("Fetch Stations Error:", error);
    throw error;
  }
};

export const fetchSections = async () => {
  try {
    const response = await api.get("/sections");
    return response.data;
  } catch (error) {
    console.error("Fetch Sections Error:", error);
    throw error;
  }
};

export const fetchAssets = async (params = {}) => {
  try {
    const response = await api.get("/assets", { params });
    return response.data;
  } catch (error) {
    console.error("Fetch Assets Error:", error);
    throw error;
  }
};

export const fetchResources = async (params = {}) => {
  try {
    const response = await api.get("/resources", { params });
    return response.data;
  } catch (error) {
    console.error("Fetch Resources Error:", error);
    throw error;
  }
};

// Maintenance Task APIs
export const submitMaintenanceTask = async (taskPayload) => {
  try {
    const response = await api.post("/maintenance/tasks", taskPayload);
    return response.data;
  } catch (error) {
    console.error("API Error submitting task:", error);
    throw error;
  }
};

export const fetchMaintenanceTasks = async (params = {}) => {
  try {
    const response = await api.get("/maintenance/tasks", { params });
    return response.data;
  } catch (error) {
    console.error("Fetch Maintenance Tasks Error:", error);
    throw error;
  }
};

export const fetchMaintenanceInboxSummary = async () => {
  try {
    const response = await api.get("/maintenance/tasks/inbox/summary");
    return response.data;
  } catch (error) {
    console.error("Fetch Inbox Summary Error:", error);
    throw error;
  }
};

export const validateMaintenanceTask = async (taskId) => {
  try {
    const response = await api.post(`/maintenance/tasks/${taskId}/validate`);
    return response.data;
  } catch (error) {
    console.error("Validate Maintenance Task Error:", error);
    throw error;
  }
};

// Planning & CP-SAT Solver APIs
export const createPlanningRun = async (payload = {}) => {
  try {
    const response = await api.post("/planning/runs", payload);
    return response.data;
  } catch (error) {
    console.error("Create Planning Run Error:", error);
    throw error;
  }
};

export const fetchPlanningRuns = async (params = {}) => {
  try {
    const response = await api.get("/planning/runs", { params });
    return response.data;
  } catch (error) {
    console.error("Fetch Planning Runs Error:", error);
    throw error;
  }
};

export const optimizePlanningRun = async (runId) => {
  try {
    const response = await api.post(`/planning/runs/${runId}/optimize`);
    return response.data;
  } catch (error) {
    console.error("Optimize Planning Run Error:", error);
    throw error;
  }
};

export const fetchPlanTimeline = async (planId) => {
  try {
    const response = await api.get(`/plans/${planId}/timeline`);
    return response.data;
  } catch (error) {
    console.error("Fetch Plan Timeline Error:", error);
    throw error;
  }
};

export const fetchPlanKpis = async (planId) => {
  try {
    const response = await api.get(`/plans/${planId}/kpis`);
    return response.data;
  } catch (error) {
    console.error("Fetch Plan KPIs Error:", error);
    throw error;
  }
};

export const fetchPlanAudit = async (planId) => {
  try {
    const response = await api.get(`/plans/${planId}/audit`);
    return response.data;
  } catch (error) {
    console.error("Fetch Plan Audit Error:", error);
    throw error;
  }
};

// Plan Lifecycle APIs (Submit -> Approve -> Lock)
export const submitPlan = async (planId) => {
  try {
    const response = await api.post(`/plans/${planId}/submit`);
    return response.data;
  } catch (error) {
    console.error("Submit Plan Error:", error);
    throw error;
  }
};

export const approvePlan = async (planId) => {
  try {
    const response = await api.post(`/plans/${planId}/approve`);
    return response.data;
  } catch (error) {
    console.error("Approve Plan Error:", error);
    throw error;
  }
};

export const lockPlan = async (planId) => {
  try {
    const response = await api.post(`/plans/${planId}/lock`);
    return response.data;
  } catch (error) {
    console.error("Lock Plan Error:", error);
    throw error;
  }
};

export const fetchCurrentOperationalPlan = async () => {
  try {
    const response = await api.get("/plans/current-operational");
    return response.data;
  } catch (error) {
    console.error("Fetch Current Operational Plan Error:", error);
    throw error;
  }
};

// Dashboard Telemetry & Operations
export const fetchOperationsDashboard = async () => {
  try {
    const response = await api.get("/dashboard/operations");
    return response.data;
  } catch (error) {
    console.error("Fetch Operations Dashboard Error:", error);
    throw error;
  }
};

export const fetchDepartmentDashboard = async () => {
  try {
    const response = await api.get("/dashboard/department");
    return response.data;
  } catch (error) {
    console.error("Fetch Department Dashboard Error:", error);
    throw error;
  }
};

// Dynamic Replanning APIs
export const createReplanningRun = async (payload) => {
  try {
    const response = await api.post("/replanning/runs", payload);
    return response.data;
  } catch (error) {
    console.error("Create Replanning Run Error:", error);
    throw error;
  }
};

export const fetchReplanImpact = async (replanId) => {
  try {
    const response = await api.get(`/replanning/runs/${replanId}/impact`);
    return response.data;
  } catch (error) {
    console.error("Fetch Replan Impact Error:", error);
    throw error;
  }
};

// Execution & Feedback Loop APIs
export const startBlockExecution = async (blockId) => {
  try {
    const response = await api.post(`/blocks/${blockId}/execution/start`);
    return response.data;
  } catch (error) {
    console.error("Start Block Execution Error:", error);
    throw error;
  }
};

export const completeTaskExecution = async (blockId, taskId) => {
  try {
    const response = await api.patch(`/blocks/${blockId}/execution/tasks/${taskId}`);
    return response.data;
  } catch (error) {
    console.error("Complete Task Execution Error:", error);
    throw error;
  }
};

export const completeBlockExecution = async (blockId) => {
  try {
    const response = await api.post(`/blocks/${blockId}/execution/complete`);
    return response.data;
  } catch (error) {
    console.error("Complete Block Execution Error:", error);
    throw error;
  }
};

export const fetchBlockDetail = async (blockId) => {
  try {
    const response = await api.get(`/blocks/${blockId}`);
    return response.data;
  } catch (error) {
    console.error("Fetch Block Detail Error:", error);
    throw error;
  }
};

export const fetchExecutionFeedback = async () => {
  try {
    const response = await api.get("/execution/feedback");
    return response.data;
  } catch (error) {
    console.error("Fetch Execution Feedback Error:", error);
    throw error;
  }
};

export default api;
