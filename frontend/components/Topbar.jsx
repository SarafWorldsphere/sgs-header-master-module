"use client";

import { Bell, Bot, Menu } from "lucide-react";
import styles from "./Topbar.module.css";

export default function Topbar({
  headmaster,
  notificationCount = 0,
  onOpenAI,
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

      <div className={styles.profile}>
        <div className={styles.profileContent}>
          <h1>Welcome Headmaster</h1>
        </div>
      </div>

      <div className={styles.actions}>
        <button
          className={styles.aiButton}
          onClick={onOpenAI}
          type="button"
          aria-label="Open AI Tools"
        >
          <Bot size={18} />
          <span>AI Tools</span>
        </button>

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
          <Bell size={18} />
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
