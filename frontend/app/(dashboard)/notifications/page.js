"use client";

import NotificationsSection from "@/components/NotificationsSection";
import { useDashboard } from "@/components/DashboardContext";

export default function NotificationsPage() {
  const { notifications, loaded, searchItems } = useDashboard();
  return (
    <NotificationsSection
      notifications={searchItems(notifications, [
        "notice_title",
        "notice_text",
        "notice_date",
      ])}
      loaded={loaded.notifications}
    />
  );
}
