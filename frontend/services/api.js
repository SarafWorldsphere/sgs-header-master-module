
import axios from "axios";

export const API_BASE_URL = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api-proxy`;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

let isRedirecting = false;

api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Automatically logout when JWT expires
export const handleUnauthorized = (error) => {
  if (
    error.response?.status === 401 &&
    typeof window !== "undefined" &&
    !isRedirecting
  ) {
    isRedirecting = true;

    localStorage.removeItem("token");
    localStorage.removeItem("role");
    sessionStorage.clear();

    document.cookie =
      "sgs_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 UTC";

    window.location.replace(
      process.env.NEXT_PUBLIC_LOGOUT_URL || "/"
    );
  }

  return Promise.reject(error);
};

api.interceptors.response.use(
  (response) => response,
  handleUnauthorized
);

export const getSchoolDetails = async () => {
  const response = await api.get("/school");
  return response.data;
};

export default api;
