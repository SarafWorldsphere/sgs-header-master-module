"use client";

/**
 * Subject-Wise and Chapter-Wise Completion, as of a date.
 *
 * The Syllabus Coverage screen answers "which teacher is behind". This one
 * answers "where has this class actually reached" — every subject rolled up,
 * every chapter underneath it, on a date the headmaster chooses.
 *
 * Two different measures sit side by side on purpose and they are not the
 * same thing:
 *
 *   Chapters   how many of the planned chapters are finished, counted from
 *              the periods logged against them in Daily Marking.
 *   Sub-topics how much of the lesson plan's own bullet list was ticked.
 *
 * A chapter can read 100% on the first and 60% on the second. That gap is the
 * point of the report, so it is shown rather than averaged away.
 */

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { DailyLogModal } from "../../../components/DailyLog";
import api from "@/services/api";
import styles from "./page.module.css";

const todayISO = () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  // Not toISOString(): that is UTC, and in India it is still yesterday
  // until 05:30 IST.
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** Matches the planner's own bands, so the two screens never disagree. */
function statusClass(status) {
  if (status === "on_track") return styles.onTrack;
  if (status === "behind") return styles.behind;
  return styles.critical;
}

function Bar({ percent, tone }) {
  const width = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    <div className={styles.progressTrack}>
      <div className={`${styles.progressFill} ${tone || ""}`} style={{ width: `${width}%` }} />
    </div>
  );
}

/** "—" rather than 0% where there is nothing to measure. */
function pct(value) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

export default function CompletionPage() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [asOf, setAsOf] = useState(todayISO());

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState({});
  // The chapter whose Daily Marking log popup is open.
  const [logFor, setLogFor] = useState(null);

  // Classes come from the headmaster API, the same list the other screens use.
  useEffect(() => {
    let cancelled = false;
    api.get("/students/classes")
      .then((response) => {
        if (cancelled) return;
        // /students/classes returns the array directly — same as Performance.
        const list = Array.isArray(response?.data) ? response.data : [];
        setClasses(list);
        if (list.length && !classId) setClassId(String(list[0].class_id));
      })
      .catch(() => { if (!cancelled) setClasses([]); });
    return () => { cancelled = true; };
    // Run once: picking a class must not refetch the class list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async (signal) => {
    if (!classId) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ class_id: String(classId) });
      if (asOf) params.append("as_of_date", asOf);

      const response = await fetch(
        `/headmaster/api-proxy/planner/coverage/completion?${params.toString()}`,
        { headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store", signal },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Unable to load the completion report.");
      }
      setReport(await response.json());
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message || "Unable to load the completion report.");
        setReport(null);
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [classId, asOf]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const subjects = report?.subjects || [];

  const totals = useMemo(() => {
    const sum = (key) => subjects.reduce((a, s) => a + (s[key] || 0), 0);
    const chapters = sum("planned_chapters");
    const done = sum("completed_chapters");
    return {
      chapters,
      done,
      percent: chapters ? Math.round((done / chapters) * 100) : 0,
      audits: subjects.reduce(
        (a, s) => a + (s.chapters || []).filter((c) => c.audit_flag).length, 0),
      overdue: subjects.reduce(
        (a, s) => a + (s.chapters || []).filter((c) => c.is_overdue).length, 0),
    };
  }, [subjects]);

  /**
   * CSV, built here rather than on the server: the report is already in the
   * browser, and a second endpoint would be a second place for the numbers to
   * be computed. One chapter per row, with its subject repeated, so the file
   * opens as a flat table in Excel without any unmerging.
   */
  const exportCsv = () => {
    if (!report) return;
    const header = [
      "Subject", "Chapter", "Planned periods", "Taught", "Partly", "Not taken",
      "Target end", "Complete", "Overdue", "Sub-topics done", "Sub-topics total",
      "Sub-topic %", "Audit flag",
    ];
    // Quote everything and double any inner quote: topic names carry commas,
    // and several are Telugu or Urdu, so the file is written with a UTF-8 BOM
    // or Excel renders them as mojibake.
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [header.map(cell).join(",")];

    subjects.forEach((s) => {
      (s.chapters || []).forEach((c) => {
        lines.push([
          s.subject_name, c.topic_name, c.planned_periods, c.taught_periods,
          c.partly_periods, c.not_taken_periods, c.target_end_date,
          c.is_complete ? "Yes" : "No", c.is_overdue ? "Yes" : "No",
          c.subtopics_done, c.subtopics_total,
          c.subtopic_percent === null || c.subtopic_percent === undefined ? "" : c.subtopic_percent,
          c.audit_flag ? "Yes" : "No",
        ].map(cell).join(","));
      });
    });

    const blob = new Blob(["﻿" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      `completion-${(report.class_name || "class").replace(/\s+/g, "-")}-${report.as_of_date}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h2>Subject &amp; Chapter Completion</h2>
          <p className={styles.subtitle}>
            Where the class has reached, as of the date chosen.
          </p>
        </div>

        <div className={styles.controls}>
          <label className={styles.control}>
            <span>Class</span>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => (
                <option key={c.class_id} value={c.class_id}>
                  {c.class_name}{c.section_name ? ` – ${c.section_name}` : ""}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.control}>
            <span>As of</span>
            <input type="date" value={asOf} max={todayISO()}
                   onChange={(e) => setAsOf(e.target.value)} />
          </label>

          <button type="button" className={styles.exportButton}
                  onClick={exportCsv} disabled={!report || !subjects.length}>
            Export CSV
          </button>
        </div>
      </div>

      {error && <div className={styles.errorMessage}>{error}</div>}
      {loading && <div className={styles.message}>Loading the report…</div>}

      {!loading && !error && report && !subjects.length && (
        <div className={styles.message}>
          No syllabus plan for this class, so there is nothing to report against.
        </div>
      )}

      {!loading && !error && subjects.length > 0 && (
        <>
          <div className={styles.summaryGrid}>
            <div className={styles.summaryCard}>
              <span className={styles.cardLabel}>Chapters completed</span>
              <strong>{totals.done} <small>of {totals.chapters}</small></strong>
              <Bar percent={totals.percent} />
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.cardLabel}>Subjects</span>
              <strong>{subjects.length}</strong>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.cardLabel}>Past target date</span>
              <strong className={totals.overdue ? styles.redText : ""}>{totals.overdue}</strong>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.cardLabel}>Needs a look</span>
              <strong className={totals.audits ? styles.amberText : ""}>{totals.audits}</strong>
              <span className={styles.cardHint}>marked taught, sub-topics unfinished</span>
            </div>
          </div>

          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th />
                  <th>Subject</th>
                  <th>Chapters</th>
                  <th>Progress</th>
                  <th>Periods taught</th>
                  <th>Sub-topics</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {subjects.map((s) => {
                  const isOpen = Boolean(open[s.subject_id]);
                  return (
                    // The key belongs on the Fragment: it is what the map
                    // returns, and React cannot match rows on a child's key.
                    <Fragment key={s.subject_id}>
                      <tr className={styles.subjectRow}
                          onClick={() => setOpen((o) => ({ ...o, [s.subject_id]: !o[s.subject_id] }))}>
                        <td className={styles.chevronCell}>{isOpen ? "▾" : "▸"}</td>
                        <td className={styles.subjectName}>{s.subject_name || `Subject ${s.subject_id}`}</td>
                        <td>{s.completed_chapters} / {s.planned_chapters}</td>
                        <td className={styles.progressCell}>
                          <Bar percent={s.percent} tone={statusClass(s.status)} />
                          <span>{s.percent}%</span>
                        </td>
                        <td>
                          {s.taught_periods} / {s.planned_periods}
                          {s.partly_periods > 0 && (
                            <span className={styles.amberText}> · {s.partly_periods} partly</span>
                          )}
                        </td>
                        <td>
                          {pct(s.subtopic_percent)}
                          {s.subtopics_total > 0 && (
                            <small> ({s.subtopics_done}/{s.subtopics_total})</small>
                          )}
                        </td>
                        <td>
                          <span className={`${styles.status} ${statusClass(s.status)}`}>
                            {s.status === "on_track" ? "On track"
                              : s.status === "behind" ? "Behind" : "Critical"}
                          </span>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr>
                          <td colSpan={7} className={styles.detailCell}>
                            {s.subtopics_unlinked > 0 && (
                              <p className={styles.note}>
                                {s.subtopics_unlinked} sub-topic
                                {s.subtopics_unlinked === 1 ? " is" : "s are"} counted
                                in this subject but not against any chapter — those
                                lesson plans were saved before plans recorded which
                                chapter they belong to.
                              </p>
                            )}

                            <table className={styles.innerTable}>
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>Chapter</th>
                                  <th>Periods</th>
                                  <th>Target</th>
                                  <th>Sub-topics</th>
                                  <th>State</th>
                                  <th>Daily log</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(s.chapters || []).map((c) => (
                                  <tr key={c.plan_id}>
                                    <td>{c.plan_seq}</td>
                                    <td className={styles.topicCell}>{c.topic_name}</td>
                                    <td>
                                      {c.taught_periods} / {c.planned_periods ?? "—"}
                                      {c.partly_periods > 0 && (
                                        <span className={styles.amberText}> · {c.partly_periods} partly</span>
                                      )}
                                    </td>
                                    <td className={c.is_overdue ? styles.redText : ""}>
                                      {c.target_end_date || "—"}
                                    </td>
                                    <td>
                                      {pct(c.subtopic_percent)}
                                      {c.subtopics_total > 0 && (
                                        <small> ({c.subtopics_done}/{c.subtopics_total})</small>
                                      )}
                                    </td>
                                    <td>
                                      {c.audit_flag && (
                                        <span className={`${styles.status} ${styles.behind}`}
                                              title="Marked taught, but the sub-topic list is not finished">
                                          Needs a look
                                        </span>
                                      )}
                                      {!c.audit_flag && c.is_complete && (
                                        <span className={`${styles.status} ${styles.onTrack}`}>Complete</span>
                                      )}
                                      {!c.audit_flag && !c.is_complete && c.is_overdue && (
                                        <span className={`${styles.status} ${styles.critical}`}>Overdue</span>
                                      )}
                                      {!c.audit_flag && !c.is_complete && !c.is_overdue && (
                                        <span className={styles.muted}>In progress</span>
                                      )}
                                    </td>
                                    <td>
                                      <button type="button"
                                        onClick={() => setLogFor({
                                          subjectId: s.subject_id,
                                          planId: c.plan_id,
                                          title: c.topic_name,
                                          subtitle: `${s.subject_name || `Subject ${s.subject_id}`} · ${
                                            classes.find((k) => String(k.class_id) === String(classId))?.class_name || ""}${
                                            (() => { const k = classes.find((x) => String(x.class_id) === String(classId)); return k?.section_name ? ` – ${k.section_name}` : ""; })()}`,
                                        })}
                                        style={{ color: "#818CF8", fontWeight: 600, background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                                        View
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {logFor && (
        <DailyLogModal
          title={logFor.title}
          subtitle={logFor.subtitle}
          onClose={() => setLogFor(null)}
          classId={classId}
          subjectId={logFor.subjectId}
          planId={logFor.planId}
          showTopic={false}
          showTeacher
        />
      )}
    </div>
  );
}
