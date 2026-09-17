import api from "./api";

export const masterDataService = {
  getAssets: async () => {
    try {
      const response = await api.get("/assets");
      return response.data;
    } catch (error) {
      console.error("Error fetching assets:", error);
      throw error;
    }
  }
};
