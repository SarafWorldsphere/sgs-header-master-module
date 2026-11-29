"use client";

import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import AIToolsModal from "@/components/AIToolsModal";
import { DashboardProvider, useDashboard } from "@/components/DashboardContext";

function DashboardShell({ children }) {
  const router = useRouter();
  const {
    headmaster,
    unreadCount,
    openAI,
    setOpenAI,
    sidebarOpen,
    setSidebarOpen,
    loading,
    students,
  } = useDashboard();

  return (
    <div className="layout">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="main-content">
        <Topbar
          headmaster={headmaster}
          notificationCount={unreadCount}
          onOpenAI={() => setOpenAI(true)}
          onOpenNotifications={() => router.push("/notifications")}
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
        />
        <AIToolsModal
          open={openAI}
          onClose={() => setOpenAI(false)}
          students={students}
        />
        {loading && <div style={{ padding: "10px" }}>Loading...</div>}
        {children}
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }) {
  return (
    <DashboardProvider>
      <DashboardShell>{children}</DashboardShell>
    </DashboardProvider>
  );
}
