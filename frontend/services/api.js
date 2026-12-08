
import axios from "axios";

export const API_BASE_URL = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api-proxy`;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const getSchoolDetails = async () => {
  const response = await api.get("/school");
  return response.data;
};

export default api;
