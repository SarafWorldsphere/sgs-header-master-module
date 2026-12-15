"use client";

import { Bell, Menu, Shield } from "lucide-react";
import styles from "./Topbar.module.css";

export default function Topbar({
  headmaster,
  notificationCount = 0,
  onOpenNotifications,
  sidebarOpen,
  setSidebarOpen,
}) {
  return (
    <header className={styles.topbar}>
      <button
        className={styles.mobileMenu}
        onClick={() => setSidebarOpen((open) => !open)}
        type="button"
        aria-label={sidebarOpen ? "Close menu" : "Open menu"}
        aria-expanded={sidebarOpen}
      >
        <Menu size={21} />
      </button>

      <div className={styles.headerBrand}>
        <div className={styles.headerShield}>
          <Shield size={28} />
        </div>

        <div className={styles.headerText}>
          <span className={styles.headerEyebrow}>HEADMASTER DASHBOARD</span>
          <h1>Welcome, {headmaster?.name || headmaster?.full_name || "Headmaster"}!</h1>
          
          <p>School-wide performance, teacher metrics, and MIS insights — powered by SWAIS AI.</p>
        </div>
      </div>

      <div className={styles.actions}>
        <button
          className={styles.notifications}
          type="button"
          onClick={onOpenNotifications}
          aria-label={
            notificationCount > 0
              ? `Notifications, ${notificationCount} unread`
              : "Notifications"
          }
        >
          <Bell size={21} />
          {notificationCount > 0 && (
            <span className={styles.badge}>
              {notificationCount > 99 ? "99+" : notificationCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}

