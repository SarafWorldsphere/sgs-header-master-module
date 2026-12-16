"use client";

/**
 * Marking Corrections — teachers asking to change a Daily Marking period
 * they saved on an earlier day.
 *
 * Daily Marking is editable on the day. After that a saved period is
 * locked; the teacher raises a request with a reason and it lands here.
 * Approving opens that one period for 24 hours. Every decision is kept
 * with who made it and when.
 */

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, CheckCircle, XCircle, AlertCircle, Inbox } from "lucide-react";

import { useDashboard } from "@/components/DashboardContext";
import styles from "../teacher-alerts/page.module.css";

const TABS = [
  { key: "pending", label: "Waiting" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
];

const STATUS_LABEL = { taught: "Taught", partly: "Partly", not_taken: "Not taken" };

const formatDate = (value) => {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

export default function MarkingCorrectionsPage() {
  const { searchText } = useDashboard();

  const [tab, setTab] = useState("pending");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  // The request being rejected; a rejection asks for a short note.
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState("");

  const fetchRows = useCallback(async (status) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/headmaster/api-proxy/planner/marking-corrections?status=${status}`,
        { method: "GET", headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store" }
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Unable to load correction requests.");
      }
      const result = await response.json();
      setRows(Array.isArray(result.items) ? result.items : []);
    } catch (err) {
      setError(err.message || "Unable to load correction requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => fetchRows(tab), 0);
    return () => window.clearTimeout(timeoutId);
  }, [fetchRows, tab]);

  const decide = async (id, status, decisionNote = "") => {
    setUpdatingId(id);
    setError("");
    try {
      const body = { status };
      if (decisionNote.trim()) body.note = decisionNote.trim().slice(0, 300);
      const response = await fetch(`/headmaster/api-proxy/planner/marking-corrections/${id}`, {
        method: "PATCH",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Unable to update the request.");
      }
      setRejecting(null);
      setNote("");
      await fetchRows(tab);
    } catch (err) {
      setError(err.message || "Unable to update the request.");
    } finally {
      setUpdatingId(null);
    }
  };

  const q = (searchText || "").trim().toLowerCase();
  const visible = rows.filter((r) =>
    !q || [r.teacher_name, r.teacher_id, r.class_name, r.subject_name, r.reason]
      .some((v) => String(v || "").toLowerCase().includes(q))
  );

  return (
    <main className={styles.container}>
      <div className={styles.header}>
        <div>
          <h1>Marking Corrections</h1>
          <p>Teachers asking to change a Daily Marking period saved on an earlier day.</p>
        </div>
        <button className={styles.refreshButton} onClick={() => fetchRows(tab)} disabled={loading}>
          <RefreshCw size={16} className={loading ? styles.spinning : ""} />
          Refresh
        </button>
      </div>

      <div className={styles.infoBox}>
        <AlertCircle size={18} />
        <p>
          Daily Marking can be changed freely on the same day. After that it is locked.
          Approving a request opens that one period for the teacher for 24 hours.
        </p>
      </div>

      <div style={{ display: "flex", gap: 8, margin: "16px 0" }}>
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            style={{
              padding: "8px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
              border: `1px solid ${tab === t.key ? "#6366F1" : "#E2E8F0"}`,
              background: tab === t.key ? "#EEF2FF" : "white",
              color: tab === t.key ? "#4338CA" : "#475569",
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className={styles.errorMessage}>
          <AlertCircle size={18} />
          <span>{error}</span>
          <button onClick={() => fetchRows(tab)}>Retry</button>
        </div>
      )}

      <section className={styles.alertSection}>
        <div className={styles.tableWrapper}>
          <table className={styles.alertTable}>
            <thead>
              <tr>
                <th>Teacher</th>
                <th>Class / Subject</th>
                <th>Day &amp; Period</th>
                <th>Marked as</th>
                <th>Reason</th>
                <th>Requested</th>
                <th>{tab === "pending" ? "Action" : "Decision"}</th>
              </tr>
            </thead>
            <tbody>
              {!loading && visible.length === 0 && (
                <tr>
                  <td colSpan={7} className={styles.emptyRow}>
                    <div className={styles.emptyContent}>
                      <Inbox size={28} />
                      <strong>No {TABS.find((t) => t.key === tab)?.label.toLowerCase()} requests</strong>
                      <span>Requests from teachers appear here.</span>
                    </div>
                  </td>
                </tr>
              )}
              {visible.map((r) => (
                <tr key={r.correction_id}>
                  <td>
                    <strong>{r.teacher_name || `Teacher ${r.teacher_id}`}</strong>
                  </td>
                  <td>
                    {r.class_name || `Class ${r.class_id}`}
                    {r.subject_name ? ` · ${r.subject_name}` : ""}
                  </td>
                  <td>{formatDate(r.log_date)} · P{r.period_no}</td>
                  <td>{STATUS_LABEL[r.current_status] || r.current_status || "—"}</td>
                  <td style={{ maxWidth: 280, whiteSpace: "normal" }}>{r.reason}</td>
                  <td>{formatDateTime(r.requested_at)}</td>
                  <td>
                    {tab === "pending" ? (
                      <div className={styles.actions}>
                        <button className={styles.acknowledgeButton}
                          disabled={updatingId === r.correction_id}
                          onClick={() => decide(r.correction_id, "approved")}>
                          <CheckCircle size={14} /> Approve
                        </button>
                        <button className={styles.closeButton}
                          disabled={updatingId === r.correction_id}
                          onClick={() => { setRejecting(r); setNote(""); }}>
                          <XCircle size={14} /> Reject
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: 12, lineHeight: 1.5 }}>
                        <div>{formatDateTime(r.decided_at)}</div>
                        {r.status === "approved" && (
                          <div style={{ color: r.used_at ? "#047857" : r.is_open ? "#B45309" : "#64748B" }}>
                            {r.used_at
                              ? `Corrected ${formatDateTime(r.used_at)}`
                              : r.is_open
                                ? `Open until ${formatDateTime(r.unlocked_until)}`
                                : "Window closed, not used"}
                          </div>
                        )}
                        {r.decision_note && <div style={{ color: "#64748B" }}>“{r.decision_note}”</div>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {rejecting && (
        <div className={styles.modalOverlay} onClick={() => updatingId === null && setRejecting(null)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <h2>Reject correction request</h2>
            <p>
              {rejecting.teacher_name || `Teacher ${rejecting.teacher_id}`} ·{" "}
              {rejecting.class_name || `Class ${rejecting.class_id}`} · {formatDate(rejecting.log_date)} · P{rejecting.period_no}
            </p>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3}
              placeholder="Optional note for the teacher" />
            <div className={styles.modalActions}>
              <button className={styles.cancelButton} disabled={updatingId !== null}
                onClick={() => setRejecting(null)}>Cancel</button>
              <button className={styles.confirmCloseButton} disabled={updatingId !== null}
                onClick={() => decide(rejecting.correction_id, "rejected", note)}>
                {updatingId === rejecting.correction_id ? "Rejecting…" : "Reject"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
