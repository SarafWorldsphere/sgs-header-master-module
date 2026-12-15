import { useMemo, useState } from "react";
import styles from "./NotificationsSection.module.css";

export default function NotificationsSection({
  notifications = [],
  loaded = false,
}) {
  const [searchTerm, setSearchTerm] = useState("");

  const filteredNotifications = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    if (!query) return notifications;

    return notifications.filter((item) => {
      const searchableValues = [
        item.notice_title,
        item.notice_text,
        item.notice_date,
        item.target_display,
        item.applicable_class,
      ];

      return searchableValues.some((value) =>
        String(value ?? "").toLowerCase().includes(query)
      );
    });
  }, [notifications, searchTerm]);

  return (
    <section
      className={`page-card ${styles.notificationsPage}`}
      aria-labelledby="notifications-title"
    >
      <h2 id="notifications-title">Notifications</h2>

      <div className={styles.searchToolbar}>
        <label htmlFor="notification-search" className={styles.searchLabel}>
          Search notifications
        </label>
        <input
          id="notification-search"
          type="search"
          className={styles.searchInput}
          placeholder="Search by title, notice, date or type..."
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          aria-label="Search notifications by title, notice, date or type"
        />
      </div>

      {!loaded ? (
        <p className={styles.status} role="status">
          Loading notifications...
        </p>
      ) : filteredNotifications.length === 0 ? (
        <p className={styles.status} role="status">
          {notifications.length === 0
            ? "No notifications found"
            : "No matching notifications found"}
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
                  <th scope="col">Notice - Details</th>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                </tr>
              </thead>
              <tbody>
                {filteredNotifications.map((item) => (
                  <tr key={item.notice_id}>
                    <td className={styles.titleCell}>
                      {item.notice_title || "?"}
                    </td>
                    <td className={styles.noticeCell}>
                      {item.notice_text || "?"}
                    </td>
                    <td className={styles.dateCell}>
                      {item.notice_date || "?"}
                    </td>
                    <td className={styles.classCell}>
                      {item.target_display || item.applicable_class || "?"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.mobileList}>
            {filteredNotifications.map((item) => (
              <article className={styles.mobileCard} key={item.notice_id}>
                <h3 className={styles.mobileTitle}>
                  {item.notice_title || "?"}
                </h3>
                <dl className={styles.mobileDetails}>
                  <div className={styles.detailRow}>
                    <dt>Notice - Details</dt>
                    <dd className={styles.noticeCell}>
                      {item.notice_text || "?"}
                    </dd>
                  </div>
                  <div className={styles.detailRow}>
                    <dt>Date</dt>
                    <dd className={styles.dateCell}>
                      {item.notice_date || "?"}
                    </dd>
                  </div>
                  <div className={styles.detailRow}>
                    <dt>Type</dt>
                    <dd className={styles.classCell}>
                      {item.target_display || item.applicable_class || "?"}
                    </dd>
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
