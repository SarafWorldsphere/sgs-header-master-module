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
        className={styles.menuButton}
        onClick={() => setSidebarOpen?.(!sidebarOpen)}
        type="button"
        aria-label="Open menu"
      >
        <Menu size={22} />
      </button>

      <div className={styles.profile}>
        <div className={styles.profileIcon}>
          <Shield size={23} />
        </div>

        <div className={styles.profileContent}>
          <h3>
            Welcome, {headmaster?.name || headmaster?.full_name || "Headmaster"}
          </h3>
          <p>
            {headmaster?.role ||
              headmaster?.role_name ||
              "Headmaster Access"}
          </p>
        </div>
      </div>

      <div className={styles.actions}>
        <button
          className={styles.notificationButton}
          onClick={onOpenNotifications}
          type="button"
          aria-label="Notifications"
        >
          <Bell size={20} />

          {notificationCount > 0 && (
            <span className={styles.notificationBadge}>
              {notificationCount > 99 ? "99+" : notificationCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}