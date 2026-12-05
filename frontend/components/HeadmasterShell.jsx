
"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import { useRouter } from "next/navigation";
import axios from "axios";

import { getCached } from "@/services/api";

import useAuthGuard from "@/hooks/useAuthGuard";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";

const HeadmasterContext = createContext(null);

export const useHeadmaster = () => {
  const context = useContext(HeadmasterContext);

  if (!context) {
    throw new Error(
      "useHeadmaster must be used inside HeadmasterShell"
    );
  }

  return context;
};

// ========================================
// API ERROR LOGGING
// ========================================

function logApiError(label, error) {
  if (axios.isCancel(error)) return;

  console.error(`[${label}] ERROR:`, {
    message: error?.message,
    code: error?.code,
    url: error?.config?.url,
    status: error?.response?.status,
    response: error?.response?.data,
  });
}

// ========================================
// HEADMASTER SHELL
// ========================================

export default function HeadmasterShell({ children }) {
  const isAuthenticated = useAuthGuard();

  const router = useRouter();

  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [headmaster, setHeadmaster] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const [dashboardSummary, setDashboardSummary] = useState({});
  const [performanceData, setPerformanceData] = useState([]);
  const [pieData, setPieData] = useState([]);
  const [dashboardOptions, setDashboardOptions] = useState({
    classes: [],
    sections: [],
    subjects: [],
    assessment_types: [],
  });
  const [dashboardError, setDashboardError] = useState("");

  const [dashboardLoading, setDashboardLoading] = useState(true);

  // ========================================
  // LOAD DASHBOARD DATA
  // ========================================

  useEffect(() => {
    if (!isAuthenticated) return;

    let active = true;

    const loadDashboard = async () => {
      try {
        const res = await getCached("/dashboard/");

        if (!active) return;

        const data = res.data || {};

        setDashboardSummary(data.summary || {});
        setPerformanceData(data.performance || []);
        setPieData(data.pass_fail || []);
        setDashboardOptions(
          data.options || {
            classes: [],
            sections: [],
            subjects: [],
            assessment_types: [],
          }
        );
        setHeadmaster(data.headmaster || null);
        setUnreadCount(data.unread_count || 0);
        setDashboardError("");
      } catch (error) {
        if (!active) return;

        logApiError("Dashboard API", error);
        setDashboardError(
          error.response?.data?.detail ||
            error.message ||
            "Unable to load dashboard data."
        );
      } finally {
        if (active) {
          setDashboardLoading(false);
        }
      }
    };

    loadDashboard();

    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  // ========================================
  // CONTEXT
  // ========================================

  const contextValue = {
    dashboardSummary,
    performanceData,
    pieData,
    dashboardOptions,
    dashboardError,
    dashboardLoading,
    headmaster,
    unreadCount,
    setUnreadCount,
  };

  // ========================================
  // RENDER
  // ========================================

  if (!isAuthenticated) {
    return null;
  }
  return (
    <HeadmasterContext.Provider value={contextValue}>
      <div className="layout">

        <Sidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
        />

        <div className="main-content">

          <Topbar
            headmaster={headmaster}
            notificationCount={unreadCount}
            onOpenNotifications={() =>
              router.push("/notifications")
            }
            sidebarOpen={sidebarOpen}
            setSidebarOpen={setSidebarOpen}
          />

          {children}

        </div>
      </div>
    </HeadmasterContext.Provider>
  );
}
