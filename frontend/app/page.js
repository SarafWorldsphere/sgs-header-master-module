"use client";

import DashboardSection from "@/components/DashboardSection";
import { useHeadmaster } from "@/components/HeadmasterShell";

export default function HomePage() {
  const {
    dashboardSummary,
    performanceData,
    pieData,
    dashboardOptions,
    dashboardError,
    dashboardLoading,
    unreadCount,
  } = useHeadmaster();

  return (
    <>
      {dashboardLoading && (
        <div style={{ padding: "10px" }}>
          Loading...
        </div>
      )}

      <DashboardSection
        dashboardSummary={dashboardSummary}
        performanceData={performanceData}
        pieData={pieData}
        dashboardOptions={dashboardOptions}
        loading={dashboardLoading}
        error={dashboardError}
        unreadCount={unreadCount}
      />
    </>
  );
}