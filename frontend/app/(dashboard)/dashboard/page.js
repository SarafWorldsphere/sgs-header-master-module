"use client";

import DashboardSection from "@/components/DashboardSection";
import { useDashboard } from "@/components/DashboardContext";

export default function DashboardPage() {
  const {
    dashboardSummary,
    performanceData,
    pieData,
    dashboardLoading,
    dashboardError,
    unreadCount,
    dashboardOptions,
  } = useDashboard();

  return (
    <DashboardSection
      dashboardSummary={dashboardSummary}
      performanceData={performanceData}
      pieData={pieData}
      loading={dashboardLoading}
      error={
        (typeof dashboardError?.response?.data?.detail === "string" &&
          dashboardError.response.data.detail) ||
        dashboardError?.message ||
        ""
      }
      unreadCount={unreadCount}
      dashboardOptions={dashboardOptions}
    />
  );
}
