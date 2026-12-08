import styles from "./NotificationsSection.module.css";

export default function NotificationsSection({
  notifications = [],
  loaded = false,
}) {
  return (
    <section className={`page-card ${styles.notificationsPage}`} aria-labelledby="notifications-title">
      <h2 id="notifications-title">Notifications</h2>

      {!loaded ? (
        <p className={styles.status} role="status">Loading notifications...</p>
      ) : notifications.length === 0 ? (
        <p className={styles.status} role="status">No notifications found</p>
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
                {notifications.map((item) => (
                  <tr key={item.notice_id}>
                    <td className={styles.titleCell}>{item.notice_title || "—"}</td>
                    <td className={styles.noticeCell}>{item.notice_text || "—"}</td>
                    <td className={styles.dateCell}>{item.notice_date || "—"}</td>
                    <td className={styles.classCell}>{item.applicable_class || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.mobileList}>
            {notifications.map((item) => (
              <article className={styles.mobileCard} key={item.notice_id}>
                <h3 className={styles.mobileTitle}>{item.notice_title || "—"}</h3>
                <dl className={styles.mobileDetails}>
                  <div className={styles.detailRow}>
                    <dt>Notice</dt>
                    <dd className={styles.noticeCell}>{item.notice_text || "—"}</dd>
                  </div>
                  <div className={styles.detailRow}>
                    <dt>Date</dt>
                    <dd className={styles.dateCell}>{item.notice_date || "—"}</dd>
                  </div>
                  <div className={styles.detailRow}>
                    <dt>Class</dt>
                    <dd className={styles.classCell}>{item.applicable_class || "—"}</dd>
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