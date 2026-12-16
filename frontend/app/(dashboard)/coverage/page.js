"use client";

import { useCallback, useEffect, useState } from "react";
import { DailyLog } from "../../../components/DailyLog";
import { useDashboard } from "@/components/DashboardContext";
import styles from "./page.module.css";

export default function CoveragePage() {
  const { searchText } = useDashboard();

  const [coverage, setCoverage] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  // The row the popup is about, and which topic's daily log is open (null = all topics).
  const [detailItem, setDetailItem] = useState(null);
  const [logPlanId, setLogPlanId] = useState(null);

  const fetchCoverage = useCallback(async (signal) => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/headmaster/api-proxy/planner/coverage", {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Unable to load coverage data.");
      }

      const result = await response.json();
      setCoverage(Array.isArray(result.items) ? result.items : Array.isArray(result) ? result : []);
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message || "Unable to load coverage data.");
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const fetchCoverageDetail = async (item) => {
    setSelectedDetail(null);
    setDetailError("");
    setDetailLoading(true);
    setDetailItem(item);
    setLogPlanId(null);

    try {
      const params = new URLSearchParams({
        class_id: String(item.class_id),
        subject_id: String(item.subject_id),
        teacher_id: String(item.teacher_id),
      });

      if (item.block_id !== null && item.block_id !== undefined) {
        params.append("block_id", String(item.block_id));
      }

      const response = await fetch(
        `/headmaster/api-proxy/planner/coverage/detail?${params.toString()}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          credentials: "same-origin",
          cache: "no-store",
        }
      );

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Unable to load topic details.");
      }

      const result = await response.json();
      setSelectedDetail(result);
    } catch (err) {
      setDetailError(err.message || "Unable to load topic details.");
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      fetchCoverage(controller.signal);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [fetchCoverage]);

  // Close popup using Escape key
  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setSelectedDetail(null);
        setDetailError("");
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const totalTeachers = new Set(
    coverage.map(
      (item) =>
        `${item.class_id}-${item.subject_id}-${item.teacher_id}`
    )
  ).size;

  const onTrack = coverage.filter(
    (item) => item.status === "on_track"
  ).length;

  const behind = coverage.filter(
    (item) => item.status === "behind"
  ).length;

  const critical = coverage.filter(
    (item) => item.status === "critical"
  ).length;

  // Global dashboard search
  const normalizedSearch = (searchText || "").trim().toLowerCase();

  const filteredCoverage = coverage.filter((item) => {
    if (!normalizedSearch) return true;

    const values = [
      item.class_name,
      item.class_id,
      item.subject_name,
      item.subject_id,
      item.teacher_name,
      item.teacher_id,
      item.status,
    ];

    return values.some((value) =>
      String(value ?? "").toLowerCase().includes(normalizedSearch)
    );
  });

  const closePopup = () => {
    setSelectedDetail(null);
    setDetailError("");
    setDetailLoading(false);
  };

  const getStatusClass = (status) => {
    if (status === "on_track") return styles.onTrack;
    if (status === "behind") return styles.behind;
    return styles.critical;
  };

  const getStatusLabel = (status) => {
    if (!status) return "Not available";
    return status.replaceAll("_", " ");
  };

  return (
    <>
      <main className={styles.container}>
        <div className={styles.header}>
          <div>
            <h1>Syllabus Coverage</h1>
            <p>View syllabus progress for each assigned teacher.</p>
          </div>

          <button
            className={styles.refreshButton}
            onClick={() => {
              closePopup();
              fetchCoverage();
            }}
            disabled={loading}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>

        {/* SUMMARY */}
        <div className={styles.summaryGrid}>
          <div className={styles.summaryCard}>
            <span>Total Teachers</span>
            <strong>{loading ? "--" : totalTeachers}</strong>
          </div>

          <div className={styles.summaryCard}>
            <span>On Track</span>
            <strong className={styles.greenText}>
              {loading ? "--" : onTrack}
            </strong>
          </div>

          <div className={styles.summaryCard}>
            <span>Behind</span>
            <strong className={styles.amberText}>
              {loading ? "--" : behind}
            </strong>
          </div>

          <div className={styles.summaryCard}>
            <span>Critical</span>
            <strong className={styles.redText}>
              {loading ? "--" : critical}
            </strong>
          </div>
        </div>

        {/* TEACHER TABLE */}
        <section className={styles.coverageSection}>
          <div className={styles.sectionHeader}>
            <div>
              <h2>Teacher-wise Coverage</h2>
              <p>Click a teacher row to view topic details.</p>
            </div>

            <span className={styles.recordCount}>
              {filteredCoverage.length} Teachers
            </span>
          </div>

          {loading ? (
            <div className={styles.message}>
              Loading coverage data...
            </div>
          ) : error ? (
            <div className={styles.errorMessage}>
              <p>{error}</p>
              <button onClick={() => fetchCoverage()}>
                Try Again
              </button>
            </div>
          ) : coverage.length === 0 ? (
            <div className={styles.message}>
              No syllabus coverage records found.
            </div>
          ) : filteredCoverage.length === 0 ? (
            <div className={styles.message}>
              No matching teachers found.
            </div>
          ) : (
            <div className={styles.tableWrapper}>
              <table className={styles.coverageTable}>
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Subject</th>
                    <th>Teacher</th>
                    <th>Planned</th>
                    <th>Covered</th>
                    <th>Progress</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredCoverage.map((item) => {
                    const percent = Math.min(
                      100,
                      Math.max(0, Number(item.percent) || 0)
                    );

                    return (
                      <tr
                        key={`${item.class_id}-${item.subject_id}-${item.teacher_id}-${item.block_id ?? "all"}`}
                      >
                        <td>
                          {item.class_name || item.class_id}
                        </td>

                        <td>
                          {item.subject_name || item.subject_id}
                        </td>

                        <td>
                          <div className={styles.teacherInfo}>
                            <strong>
                              {item.teacher_name || "N/A"}
                            </strong>
                            <small>ID: {item.teacher_id}</small>
                          </div>
                        </td>

                        <td>{item.planned_topics ?? 0}</td>
                        <td>{item.covered_topics ?? 0}</td>

                        <td>
                          <div className={styles.progressCell}>
                            <div className={styles.progressTrack}>
                              <div
                                className={styles.progressFill}
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                            <span>{percent}%</span>
                          </div>
                        </td>

                        <td>
                          <span
                            className={`${styles.status} ${getStatusClass(item.status)}`}
                          >
                            {getStatusLabel(item.status)}
                          </span>
                        </td>

                        <td>
                          <button
                            className={styles.viewButton}
                            onClick={() => fetchCoverageDetail(item)}
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className={styles.legend}>
          <span>
            <i className={styles.greenDot} /> On Track
          </span>
          <span>
            <i className={styles.amberDot} /> Behind
          </span>
          <span>
            <i className={styles.redDot} /> Critical
          </span>
        </div>
      </main>

      {/* TEACHER DETAILS POPUP */}
      {(detailLoading || detailError || selectedDetail) && (
        <div
          className={styles.modalOverlay}
          onClick={closePopup}
        >
          <section
            className={styles.modal}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <h2>Teacher Coverage Details</h2>
                <p>Individual syllabus progress</p>
              </div>

              <button
                className={styles.closeButton}
                onClick={closePopup}
                aria-label="Close popup"
              >
                &times;
              </button>
            </div>

            {detailLoading && (
              <div className={styles.message}>
                Loading teacher details...
              </div>
            )}

            {detailError && (
              <div className={styles.errorMessage}>
                {detailError}
              </div>
            )}

            {selectedDetail && (
              <>
                <div className={styles.teacherDetails}>
                  <div>
                    <span>Teacher</span>
                    <strong>
                      {selectedDetail.teacher_name || "N/A"}
                    </strong>
                  </div>

                  <div>
                    <span>Class</span>
                    <strong>
                      {selectedDetail.class_name ||
                        selectedDetail.class_id}
                    </strong>
                  </div>

                  <div>
                    <span>Subject</span>
                    <strong>
                      {selectedDetail.subject_name ||
                        selectedDetail.subject_id}
                    </strong>
                  </div>

                  <div>
                    <span>Teacher ID</span>
                    <strong>
                      {selectedDetail.teacher_id || "N/A"}
                    </strong>
                  </div>
                </div>

                <div className={styles.detailSummary}>
                  <div>
                    <span>Planned Topics</span>
                    <strong>
                      {selectedDetail.planned_topics ?? 0}
                    </strong>
                  </div>

                  <div>
                    <span>Covered Topics</span>
                    <strong>
                      {selectedDetail.covered_topics ?? 0}
                    </strong>
                  </div>

                  <div>
                    <span>Coverage</span>
                    <strong>
                      {selectedDetail.percent ?? 0}%
                    </strong>
                  </div>
                </div>

                <h3 className={styles.topicHeading}>
                  Topic Details
                </h3>

                {selectedDetail.topics?.length > 0 ? (
                  <div className={styles.tableWrapper}>
                    <table className={styles.coverageTable}>
                      <thead>
                        <tr>
                          <th>Topic</th>
                          <th>Planned Periods</th>
                          <th>Periods Used</th>
                          <th>Status</th>
                          <th>Last Taught</th>
                          <th>Daily log</th>
                        </tr>
                      </thead>

                      <tbody>
                        {selectedDetail.topics.map((topic) => (
                          <tr key={topic.plan_id}>
                            <td>{topic.topic_name}</td>
                            <td>{topic.planned_periods}</td>
                            <td>{topic.periods_used}</td>
                            <td>{topic.status}</td>
                            <td>
                              {topic.last_taught_on ||
                                "Not yet taught"}
                            </td>
                            <td>
                              <button type="button"
                                onClick={() => setLogPlanId(logPlanId === topic.plan_id ? null : topic.plan_id)}
                                style={{ color: "#818CF8", fontWeight: 600, background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                                {logPlanId === topic.plan_id ? "Show all" : "View"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className={styles.message}>
                    No topic details found.
                  </div>
                )}

                {detailItem && (
                  <>
                    <h3 className={styles.topicHeading}>
                      Daily Marking log
                      {logPlanId != null && (
                        <span style={{ fontWeight: 400, fontSize: 13, color: "#64748B" }}>
                          {" "}— {selectedDetail.topics?.find((t) => t.plan_id === logPlanId)?.topic_name}
                          {" "}<button type="button" onClick={() => setLogPlanId(null)}
                            style={{ color: "#818CF8", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                            (show all topics)
                          </button>
                        </span>
                      )}
                    </h3>
                    <DailyLog
                      classId={detailItem.class_id}
                      subjectId={detailItem.subject_id}
                      teacherId={detailItem.teacher_id}
                      planId={logPlanId}
                      showTopic={logPlanId == null}
                    />
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}