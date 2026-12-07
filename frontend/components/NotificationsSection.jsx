
import { useMemo, useState } from "react";
import styles from "./NotificationsSection.module.css";

function getNotificationType(item) {
  const role = String(item.recipient_role || "").toLowerCase();
  const target = String(item.target_type || "").toLowerCase();

  let details = item.target_details || {};

  // Handle JSONB values returned either as an object or JSON string.
  if (typeof details === "string") {
    try {
      details = JSON.parse(details);
    } catch {
      details = {};
    }
  }

  const roleLabel =
    role === "teacher"
      ? "Teachers"
      : role === "student"
        ? "Students"
        : role === "parent"
          ? "Parents"
          : "Recipients";

  const classValue =
    details.class_name ||
    details.class_id ||
    item.applicable_class;

  const classLabel =
    classValue && String(classValue).toLowerCase() !== "all"
      ? `Class ${classValue}`
      : "";

  const section = details.section
    ? ` – Section ${details.section}`
    : "";

  switch (target) {
    case "all":
      return `All ${roleLabel}`;

    case "subject":
      return `Teachers – ${details.subject_name || "Subject"}`;

    case "class_teacher":
      return `${classLabel || "Class"} – Class Teachers`;

    case "class":
      return `${classLabel || "Class"} – ${roleLabel}`;

    case "section":
      return `${classLabel || "Class"}${section} – ${roleLabel}`;

    case "individual":
      if (role === "student") {
        return `Student – ${
          item.target_student_name ||
          details.student_name ||
          details.student_id ||
          "Individual"
        }`;
      }

      if (role === "teacher") {
        return `Teacher – ${
          item.target_teacher_name ||
          details.teacher_name ||
          details.teacher_id ||
          "Individual"
        }`;
      }

      if (role === "parent") {
        return `Parent – ${
          item.target_parent_name ||
          details.parent_name ||
          details.parent_id ||
          "Individual"
        }`;
      }

      return `Individual ${roleLabel}`;

    case "student_parent":
      return `Parents – ${
        item.target_student_name ||
        details.student_name ||
        details.student_id ||
        "Student"
      }`;

    case "selected":
      return `Selected ${roleLabel}`;

    default:
      return item.applicable_class || "-";
  }
}

export default function NotificationsSection({
  notifications = [],
  loaded = false,
  error = "",
}) {
  const [searchQuery, setSearchQuery] = useState("");

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const visibleNotifications = useMemo(() => {
    if (!normalizedSearch) return notifications;

    return notifications.filter((item) => {
      const title = String(item.notice_title || "").toLowerCase();
      const date = String(item.notice_date || "").toLowerCase();
      const type = getNotificationType(item).toLowerCase();

      return (
        title.includes(normalizedSearch) ||
        date.includes(normalizedSearch) ||
        type.includes(normalizedSearch)
      );
    });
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
          placeholder="Search by title, date or type"
          aria-label="Search notifications by title, date or type"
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
          No notifications match "{searchQuery.trim()}".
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
                {visibleNotifications.map((item) => {
                  const notificationType = getNotificationType(item);

                  return (
                    <tr key={item.notice_id}>
                      <td>{item.notice_title || "—"}</td>
                      <td>{item.notice_text || "—"}</td>
                      <td>{item.notice_date || "—"}</td>
                      <td>{notificationType}</td>
                    </tr>
                  );
                })}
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
                    <dt>Type</dt>
                    <dd>{getNotificationType(item)}</dd>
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
