import { useMemo, useState } from "react";
import styles from "./NotificationsSection.module.css";

export default function NotificationsSection({
  notifications = [],
  loaded = false,
  error = "",
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleNotifications = useMemo(() => {
    if (!normalizedSearch) return notifications;

    return notifications.filter((item) =>
      String(item.notice_title || "").toLowerCase().includes(normalizedSearch)
    );
  }, [notifications, normalizedSearch]);

  const hasNotifications = notifications.length > 0;
  const hasSearchMatches = visibleNotifications.length > 0;

  return (
    <section
      className={`page-card ${styles.notificationsPage}`}
      aria-labelledby="notifications-title"
    >
      <h2 id="notifications-title">Notifications</h2>

      <div className={styles.searchToolbar}>
        <label className={styles.searchLabel} htmlFor="notification-search">
          Search notifications
        </label>
        <input
          id="notification-search"
          className={styles.searchInput}
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search by title"
          aria-label="Search notifications by title"
          disabled={!loaded || Boolean(error)}
        />
      </div>

      {!loaded ? (
        <p className={styles.status} role="status">
          Loading notifications...
        </p>
      ) : error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : !hasNotifications ? (
        <p className={styles.status} role="status">
          No notifications found.
        </p>
      ) : !hasSearchMatches ? (
        <p className={styles.status} role="status">
          No notifications match “{searchQuery.trim()}”.
        </p>
      ) : (
        <>
          <div className={styles.tableViewport}>
            <table className={styles.table}>
              <colgroup>
                <col className={styles.titleColumn} />
                <col className={styles.noticeColumn} />
                <col className={styles.dateColumn} />
                <col className={styles.classColumn} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Title</th>
                  <th scope="col">Notice</th>
                  <th scope="col">Date</th>
                  <th scope="col">Class</th>
                </tr>
              </thead>
              <tbody>
                {visibleNotifications.map((item) => (
                  <tr key={item.notice_id}>
                    <td>{item.notice_title || "—"}</td>
                    <td>{item.notice_text || "—"}</td>
                    <td>{item.notice_date || "—"}</td>
                    <td>{item.applicable_class || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.mobileList}>
            {visibleNotifications.map((item) => (
              <article className={styles.mobileCard} key={item.notice_id}>
                <h3 className={styles.mobileTitle}>
                  {item.notice_title || "—"}
                </h3>
                <dl className={styles.mobileDetails}>
                  <div className={styles.detailRow}>
                    <dt>Notice</dt>
                    <dd>{item.notice_text || "—"}</dd>
                  </div>
                  <div className={styles.detailRow}>
                    <dt>Date</dt>
                    <dd>{item.notice_date || "—"}</dd>
                  </div>
                  <div className={styles.detailRow}>
                    <dt>Class</dt>
                    <dd>{item.applicable_class || "—"}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
