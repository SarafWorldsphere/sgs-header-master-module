"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Lightbulb,
  LoaderCircle,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "@/services/api";
import styles from "./StudentProfileDrawer.module.css";
import {
  getAssessmentPercentage,
  getAssessmentResultStatus,
  getAssessmentTypeLabel,
  getFormalAssessmentStatusLabel,
  getValidAttempts,
  isFormalAssessment,
  summarizeFormalAssessments,
} from "./studentProfileAssessmentUtils.mjs";

const SGS_DEFAULT_PASS_PERCENTAGE = 35;

function getErrorMessage(error) {
  return (
    error?.response?.data?.detail ||
    error?.message ||
    "This information could not be loaded."
  );
}

function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatPercentage(value) {
  const number = toNumber(value);
  return number === null ? "—" : `${number.toFixed(1)}%`;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getInitials(name) {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function getComparableSummary(rows, studentId, section) {
  const scores = rows
    .filter(
      (row) =>
        toNumber(row.percentage) !== null &&
        (!section ||
          String(row.section || "").trim().toLowerCase() ===
            String(section).trim().toLowerCase()),
    )
    .map((row) => ({
      studentId: String(row.student_id),
      percentage: Number(row.percentage),
      rank: toNumber(row.rank),
    }));
  const target = scores.find((score) => score.studentId === String(studentId));

  if (!target) return { average: null, rank: null, count: scores.length };

  return {
    average:
      scores.reduce((total, score) => total + score.percentage, 0) /
      scores.length,
    rank:
      target.rank ??
      scores.filter((score) => score.percentage > target.percentage).length + 1,
    count: scores.length,
  };
}

function getSubjectComparableSummary(rows, studentId, subject, section) {
  const key = subject.toLowerCase();
  const scores = rows
    .filter(
      (row) =>
        !section ||
        String(row.section || "").trim().toLowerCase() ===
          String(section).trim().toLowerCase(),
    )
    .map((row) => {
      const value = Object.entries(row.subjects || {}).find(
        ([name]) => name.trim().toLowerCase() === key,
      )?.[1];
      const obtained = toNumber(value?.obtained);
      const maximum = toNumber(value?.max_marks);
      return {
        studentId: String(row.student_id),
        percentage:
          obtained !== null && maximum !== null && maximum > 0
            ? (obtained / maximum) * 100
            : null,
      };
    })
    .filter((score) => score.percentage !== null);
  const target = scores.find((score) => score.studentId === String(studentId));

  if (!target) return { average: null, rank: null, count: scores.length };

  return {
    average:
      scores.reduce((total, score) => total + score.percentage, 0) /
      scores.length,
    rank:
      scores.filter((score) => score.percentage > target.percentage).length + 1,
    count: scores.length,
  };
}

function LoadingState({ label }) {
  return (
    <div className={styles.state} role="status">
      <LoaderCircle className={styles.loadingIcon} size={19} />
      <span>{label}</span>
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div className={styles.errorState} role="alert">
      <AlertCircle size={19} />
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

function EmptyState({ children }) {
  return <div className={styles.emptyState}>{children}</div>;
}

function MetricCard({ label, value, detail, icon: Icon }) {
  return (
    <article className={styles.metricCard}>
      <div className={styles.metricIcon}>{Icon && <Icon size={17} />}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </article>
  );
}

function SectionCard({ title, icon: Icon, children, className = "" }) {
  return (
    <section className={`${styles.sectionCard} ${className}`}>
      <div className={styles.cardHeading}>
        {Icon && <Icon size={16} />}
        <h3>{title}</h3>
      </div>
      {children}
    </section>
  );
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className={styles.tooltip}>
      {label && <strong>{label}</strong>}
      {payload.map((item) => (
        <span key={item.dataKey} style={{ color: item.color || item.fill }}>
          {item.name}: {formatPercentage(item.value)}
        </span>
      ))}
    </div>
  );
}

function HistoryTooltip({ active, payload }) {
  const assessment = payload?.[0]?.payload;
  if (!active || !assessment) return null;

  return (
    <div className={styles.tooltip}>
      <strong>{assessment.name}</strong>
      <span>{assessment.fullDate}</span>
      <span>Type: {assessment.typeLabel}</span>
      <span>Subject: {assessment.subject || "—"}</span>
      <span>
        Marks: {assessment.marks} / {assessment.maximum}
      </span>
      <span>Score: {formatPercentage(assessment.calculatedPercentage)}</span>
      {assessment.exam_id !== null && assessment.exam_id !== undefined && (
        <span>Exam ID: {assessment.exam_id}</span>
      )}
    </div>
  );
}

function MeasuredChart({ children, className }) {
  const containerRef = useRef(null);
  const [dimensions, setDimensions] = useState(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver((entries) => {
      const bounds = entries[0]?.contentRect;
      if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;

      const nextDimensions = {
        width: Math.max(1, Math.round(bounds.width)),
        height: Math.max(1, Math.round(bounds.height)),
      };
      setDimensions((current) =>
        current?.width === nextDimensions.width &&
        current?.height === nextDimensions.height
          ? current
          : nextDimensions,
      );
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={className} ref={containerRef}>
      {dimensions && (
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          minHeight={0}
          initialDimension={dimensions}
        >
          {children}
        </ResponsiveContainer>
      )}
    </div>
  );
}

export default function StudentProfileDrawer({
  student,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState("overview");
  const [loadedData, setLoadedData] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [historyType, setHistoryType] = useState("");
  const [historySubject, setHistorySubject] = useState("");

  const studentId = student?.student_id;
  const studentClassId = student?.class_id;
  const requestKey = `${studentId}:${retryCount}`;
  const currentData =
    loadedData?.requestKey === requestKey ? loadedData : null;
  const profile = currentData?.profile || null;
  const profileState = currentData?.profileState || "loading";
  const profileError = currentData?.profileError || "";
  const report = currentData?.report || null;
  const reportState = currentData?.reportState || "loading";
  const reportError = currentData?.reportError || "";
  const classAnalytics = useMemo(
    () =>
      currentData?.classAnalytics || {
        status: "loading",
        byStudent: {},
      },
    [currentData],
  );

  useEffect(() => {
    if (studentId === null || studentId === undefined) return undefined;
    let cancelled = false;

    const updateData = (values) => {
      setLoadedData((previous) => ({
        ...(previous?.requestKey === requestKey ? previous : {}),
        requestKey,
        ...values,
      }));
    };

    async function loadProfile() {
      try {
        const response = await api.get(`/students/${studentId}`);
        if (cancelled) return;
        if (response.data?.student) {
          updateData({ profile: response.data, profileState: "loaded" });
        } else {
          updateData({
            profileError: "Student profile details are not available.",
            profileState: "error",
          });
        }
      } catch (error) {
        if (!cancelled) {
          updateData({
            profileError: getErrorMessage(error),
            profileState: "error",
          });
        }
      }
    }

    async function loadReport() {
      try {
        const response = await api.get(
          `/students/reports/student/${studentId}`,
          { params: { report_type: "ALL" } },
        );
        if (cancelled) return;
        updateData({
          report: response.data || null,
          reportState: "loaded",
        });
      } catch (error) {
        if (!cancelled) {
          updateData({
            reportError: getErrorMessage(error),
            reportState: "error",
          });
        }
      }
    }

    async function loadClassAnalytics() {
      if (!studentClassId) {
        updateData({
          classAnalytics: { status: "loaded", byStudent: {} },
        });
        return;
      }

      try {
        const response = await api.get("/students/reports/consolidated", {
          params: {
            view: "CLASS",
            output_format: "MATRIX",
            class_id: studentClassId,
          },
        });
        if (cancelled) return;

        const rows = Array.isArray(response.data?.results)
          ? response.data.results
          : [];
        updateData({
          classAnalytics: {
            status: "loaded",
            byStudent: Object.fromEntries(
              rows.map((row) => [String(row.student_id), row]),
            ),
          },
        });
      } catch (error) {
        if (!cancelled) {
          updateData({
            classAnalytics: {
              status: "error",
              message: getErrorMessage(error),
            },
          });
        }
      }
    }

    loadProfile();
    loadReport();
    loadClassAnalytics();

    return () => {
      cancelled = true;
    };
  }, [requestKey, retryCount, studentClassId, studentId]);

  useEffect(() => {
    if (!student) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, student]);

  const profileStudent = profile?.student || student || {};
  const parents = Array.isArray(profile?.parents) ? profile.parents : [];
  const reportAssessments = useMemo(
    () => (Array.isArray(report?.assessments) ? report.assessments : []),
    [report],
  );
  const formalAssessmentSummary = useMemo(
    () => summarizeFormalAssessments(reportAssessments),
    [reportAssessments],
  );
  const formalSubjectSummaries = useMemo(() => {
    const recordsBySubject = new Map();
    reportAssessments.forEach((assessment) => {
      if (!isFormalAssessment(assessment)) return;
      const subjectKey = String(assessment.subject || "")
        .trim()
        .toLowerCase();
      const records = recordsBySubject.get(subjectKey) || [];
      records.push(assessment);
      recordsBySubject.set(subjectKey, records);
    });

    return Object.fromEntries(
      [...recordsBySubject.entries()].map(([subject, records]) => [
        subject,
        summarizeFormalAssessments(records),
      ]),
    );
  }, [reportAssessments]);
  const historyTypes = useMemo(
    () =>
      [...new Set(
        reportAssessments
          .map(getAssessmentTypeLabel)
          .filter(Boolean),
      )].sort((a, b) => a.localeCompare(b)),
    [reportAssessments],
  );
  const historySubjects = useMemo(
    () =>
      [...new Set(
        reportAssessments
          .map((assessment) => String(assessment.subject || "").trim())
          .filter(Boolean),
      )].sort((a, b) => a.localeCompare(b)),
    [reportAssessments],
  );
  const filteredHistory = useMemo(
    () =>
      reportAssessments.filter((assessment) => {
        const type = getAssessmentTypeLabel(assessment);
        const subject = String(assessment.subject || "").trim();
        return (
          (!historyType || type === historyType) &&
          (!historySubject || subject === historySubject)
        );
      }),
    [historySubject, historyType, reportAssessments],
  );
  const validAttempts = useMemo(
    () => getValidAttempts(reportAssessments),
    [reportAssessments],
  );
  const historyTrendData = useMemo(
    () =>
      getValidAttempts(filteredHistory).map((attempt, index) => {
        const fullDate = formatDate(attempt.assessment_date);
        const name =
          attempt.assessment_name ||
          (attempt.assessment_id
            ? `Assessment ${attempt.assessment_id}`
            : "Assessment");
        return {
          ...attempt,
          label: fullDate === "—" ? `Assessment ${index + 1}` : fullDate,
          fullDate,
          name,
          typeLabel: getAssessmentTypeLabel(attempt),
          percentage: Number(attempt.calculatedPercentage.toFixed(2)),
        };
      }),
    [filteredHistory],
  );

  const classResult =
    classAnalytics?.status === "loaded"
      ? classAnalytics.byStudent?.[String(studentId)]
      : null;
  const classPeers = useMemo(
    () =>
      classAnalytics?.status === "loaded"
        ? Object.values(classAnalytics.byStudent || {})
        : [],
    [classAnalytics],
  );
  const profileAttempts = validAttempts;
  const attemptStats = useMemo(() => {
    const obtained = profileAttempts.reduce(
      (total, attempt) => total + attempt.marks,
      0,
    );
    const maximum = profileAttempts.reduce(
      (total, attempt) => total + attempt.maximum,
      0,
    );
    return {
      attempted: profileAttempts.length,
      reportPercentage: maximum > 0 ? (obtained / maximum) * 100 : null,
    };
  }, [profileAttempts]);
  const classComparison = useMemo(
    () => getComparableSummary(classPeers, studentId),
    [classPeers, studentId],
  );
  const sectionComparison = useMemo(
    () => profileStudent.section_name
      ? getComparableSummary(
          classPeers,
          studentId,
          profileStudent.section_name,
        )
      : { average: null, rank: null, count: 0 },
    [classPeers, profileStudent.section_name, studentId],
  );
  const hasValidAttempts =
    reportState === "loaded" && attemptStats.attempted > 0;
  const overallPercentage = hasValidAttempts
    ? attemptStats.reportPercentage
    : null;
  const classAverage = classComparison.average;
  const classRank = classComparison.rank;
  const sectionAverage = sectionComparison.average;
  const sectionRank = sectionComparison.rank;
  const comparisonStudentPercentage = toNumber(classResult?.percentage);
  const trendData = profileAttempts.map((attempt, index) => ({
    label: attempt.assessment_date
      ? formatDate(attempt.assessment_date)
      : `Assessment ${index + 1}`,
    name:
      attempt.assessment_name ||
      attempt.subject ||
      `Assessment ${index + 1}`,
    percentage: Number(attempt.calculatedPercentage.toFixed(2)),
  }));
  const subjectStats = useMemo(() => {
    const subjectMap = new Map();
    profileAttempts.forEach((attempt) => {
      const label = String(attempt.subject || "").trim();
      if (!label) return;
      const key = label.toLowerCase();
      const current = subjectMap.get(key) || {
        subject: label,
        obtained: 0,
        maximum: 0,
        examLinkedAttempts: 0,
        otherAssessmentAttempts: 0,
      };
      current.obtained += attempt.marks;
      current.maximum += attempt.maximum;
      if (attempt.exam_id !== null && attempt.exam_id !== undefined) {
        current.examLinkedAttempts += 1;
      } else {
        current.otherAssessmentAttempts += 1;
      }
      subjectMap.set(key, current);
    });

    return [...subjectMap.values()]
      .map((subjectItem) => ({
        ...subjectItem,
        percentage:
          subjectItem.maximum > 0
            ? (subjectItem.obtained / subjectItem.maximum) * 100
            : null,
      }))
      .sort((a, b) => a.subject.localeCompare(b.subject));
  }, [profileAttempts]);

  const subjectComparisons = useMemo(() => {
    const comparisons = {};
    subjectStats.forEach((subjectItem) => {
      comparisons[subjectItem.subject.toLowerCase()] = {
        class: getSubjectComparableSummary(
          classPeers,
          studentId,
          subjectItem.subject,
        ),
        section: profileStudent.section_name
          ? getSubjectComparableSummary(
              classPeers,
              studentId,
              subjectItem.subject,
              profileStudent.section_name,
            )
          : { average: null, rank: null, count: 0 },
      };
    });
    return comparisons;
  }, [
    classPeers,
    profileStudent.section_name,
    studentId,
    subjectStats,
  ]);

  const subjectChartData = subjectStats.map((subjectItem) => ({
    subject:
      subjectItem.subject.length > 14
        ? `${subjectItem.subject.slice(0, 12)}…`
        : subjectItem.subject,
    percentage: Number(subjectItem.percentage.toFixed(2)),
    classAverage:
      subjectComparisons[subjectItem.subject.toLowerCase()]?.class.average ??
      null,
    sectionAverage:
      subjectComparisons[subjectItem.subject.toLowerCase()]?.section.average ??
      null,
    fullSubject: subjectItem.subject,
  }));

  const strongestSubject =
    subjectStats.length > 0
      ? subjectStats.reduce((strongest, item) =>
          item.percentage > strongest.percentage ? item : strongest,
        )
      : null;
  const weakestSubject =
    subjectStats.length > 0
      ? subjectStats.reduce((weakest, item) =>
          item.percentage < weakest.percentage ? item : weakest,
        )
      : null;

  const tabs = [
    { id: "overview", label: "Academic Overview", icon: TrendingUp },
    { id: "subjects", label: "Subject Analysis", icon: BookOpen },
    { id: "history", label: "Exam History", icon: CalendarDays },
    { id: "insights", label: "Insights", icon: Lightbulb },
  ];

  if (!student || typeof document === "undefined") return null;

  function retryRequests() {
    setRetryCount((count) => count + 1);
  }

  function renderReportState(content) {
    if (reportState === "loading") {
      return <LoadingState label="Loading recorded assessment data…" />;
    }
    if (reportState === "error") {
      return <ErrorState message={reportError} onRetry={retryRequests} />;
    }
    return content;
  }

  function renderOverview() {
    const reportHasAttempts = attemptStats.attempted > 0;
    const comparisonData =
      comparisonStudentPercentage === null
        ? []
        : [
            {
              label: "Student",
              percentage: Number(comparisonStudentPercentage.toFixed(2)),
            },
            ...(sectionAverage === null
              ? []
              : [{
                  label: "Section average",
                  percentage: Number(sectionAverage.toFixed(2)),
                }]),
            ...(classAverage === null
              ? []
              : [{
                  label: "Class average",
                  percentage: Number(classAverage.toFixed(2)),
                }]),
          ];

    return (
      <>
        <div className={styles.metricsGrid}>
          <MetricCard
            icon={Award}
            label="Overall percentage"
            value={formatPercentage(overallPercentage)}
            detail={
              overallPercentage === null
                ? "No recorded assessment result"
                : "Weighted from recorded marks"
            }
          />
          <MetricCard
            icon={ClipboardList}
            label="Class rank"
            value={classRank === null ? "—" : `#${classRank}`}
            detail={
              classRank === null
                ? "No comparable assessment set"
                : `Among ${classComparison.count} comparable students`
            }
          />
          <MetricCard
            icon={Users}
            label="Section rank"
            value={sectionRank === null ? "—" : `#${sectionRank}`}
            detail={
              sectionRank === null
                ? "No comparable section data"
                : `Among ${sectionComparison.count} comparable students`
            }
          />
          <MetricCard
            icon={CheckCircle2}
            label="Assessments attempted"
            value={reportState === "loaded" ? attemptStats.attempted : "—"}
            detail={
              reportHasAttempts
                ? "Valid recorded attempts"
                : reportState === "loaded"
                  ? "No valid attempts recorded"
                  : "Assessment data not loaded"
            }
          />
          <MetricCard
            icon={BookOpen}
            label="Formal exam result"
            value={
              reportState !== "loaded"
                ? "—"
                : formalAssessmentSummary.percentage !== null
                  ? formatPercentage(formalAssessmentSummary.percentage)
                  : formalAssessmentSummary.state === "all-absent"
                    ? "Absent"
                    : formalAssessmentSummary.state === "incomplete"
                    ? formalAssessmentSummary.missingCount > 0
                      ? "Not entered"
                      : "Unavailable"
                      : "—"
            }
            detail={
              reportState !== "loaded"
                ? "Assessment data not loaded"
                : formalAssessmentSummary.records.length === 0
                  ? "No exam-linked result rows"
                  : `Weighted from ${formalAssessmentSummary.scoredCount} scored result rows`
            }
          />
        </div>

        {renderReportState(
          <div className={styles.chartGrid}>
            <SectionCard title="Performance trend" icon={TrendingUp}>
              {trendData.length === 0 ? (
                <EmptyState>No valid assessment results are available for a trend.</EmptyState>
              ) : (
                <MeasuredChart className={styles.chart}>
                    <LineChart data={trendData} margin={{ top: 8, right: 12, bottom: 4, left: -16 }}>
                      <CartesianGrid stroke="#34405c" strokeDasharray="3 5" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} />
                      <Tooltip content={<CustomTooltip />} />
                      <Line
                        type="monotone"
                        dataKey="percentage"
                        name="Score"
                        stroke="#a5b4fc"
                        strokeWidth={2.5}
                        dot={{ r: 3, fill: "#a5b4fc", strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />
                    </LineChart>
                </MeasuredChart>
              )}
            </SectionCard>

            <SectionCard title="Formal assessment status" icon={CheckCircle2}>
              {formalAssessmentSummary.records.length === 0 ? (
                <>
                  <EmptyState>
                    {getFormalAssessmentStatusLabel(formalAssessmentSummary)}
                  </EmptyState>
                  <p className={styles.inlineNotice}>
                    The SGS student report returns assessments with result
                    rows only, so it cannot distinguish an exam not conducted
                    from a result that has not been entered.
                  </p>
                </>
              ) : (
                <>
                  <div className={styles.fact}>
                    <strong>
                      {getFormalAssessmentStatusLabel(formalAssessmentSummary)}
                      {formalAssessmentSummary.percentage !== null
                        ? ` · ${formatPercentage(formalAssessmentSummary.percentage)}`
                        : ""}
                    </strong>
                    <p>
                      {formalAssessmentSummary.records.length} exam-linked
                      result rows; {formalAssessmentSummary.scoredCount} scored,{" "}
                      {formalAssessmentSummary.absentCount} absent,{" "}
                      {formalAssessmentSummary.missingCount} without marks,{" "}
                      {formalAssessmentSummary.maximumUnavailableCount} with
                      unavailable maximum marks.
                    </p>
                  </div>
                  {formalAssessmentSummary.unclassifiedTypeCount > 0 && (
                    <p className={styles.inlineNotice}>
                      {formalAssessmentSummary.unclassifiedTypeCount} formal
                      result row(s) have no SGS assessment_type value. They are
                      classified as formal by exam_id and shown as unclassified
                      in the history.
                    </p>
                  )}
                  <div className={styles.tableWrap}>
                    <table className={styles.detailTable}>
                      <thead>
                        <tr>
                          <th>Assessment</th>
                          <th>SGS type</th>
                          <th>Subject</th>
                          <th>Marks</th>
                          <th>Status</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {formalAssessmentSummary.records.map(
                          (assessment, index) => {
                            const resultStatus = getAssessmentResultStatus(
                              assessment,
                              SGS_DEFAULT_PASS_PERCENTAGE,
                            );
                            return (
                              <tr
                                key={
                                  assessment.result_id ||
                                  `${assessment.assessment_id || "formal"}-${index}`
                                }
                              >
                                <td>
                                  {assessment.assessment_name ||
                                    `Assessment ${assessment.assessment_id}`}
                                </td>
                                <td>{getAssessmentTypeLabel(assessment)}</td>
                                <td>{assessment.subject || "—"}</td>
                                <td>
                                  {assessment.marks_obtained ?? "—"} /{" "}
                                  {assessment.max_marks ?? "—"}
                                </td>
                                <td>
                                  <span
                                    className={
                                      resultStatus.kind === "pass"
                                        ? styles.passText
                                        : resultStatus.kind === "fail"
                                          ? styles.failText
                                          : styles.mutedText
                                    }
                                  >
                                    {resultStatus.label}
                                  </span>
                                </td>
                                <td>{formatDate(assessment.assessment_date)}</td>
                              </tr>
                            );
                          },
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className={styles.inlineNotice}>
                    The SGS response has no result-verification field, so
                    status reflects only the returned result rows. Rows with
                    null marks are shown as not entered.
                  </p>
                </>
              )}
            </SectionCard>

            <SectionCard
              title="Class and section comparison"
              icon={Award}
              className={styles.comparisonCard}
            >
              {classAnalytics?.status === "error" ? (
                <EmptyState>Class and section comparisons are unavailable from the current API.</EmptyState>
              ) : comparisonData.length === 0 ||
                (classAverage === null && sectionAverage === null) ? (
                <EmptyState>
                  {classAnalytics?.status === "loading"
                    ? "Loading class comparison…"
                    : "No comparable student results are available for this class."}
                </EmptyState>
              ) : (
                <div className={styles.comparisonLayout}>
                  <MeasuredChart className={styles.comparisonChart}>
                      <BarChart data={comparisonData} margin={{ top: 8, right: 14, bottom: 0, left: -16 }}>
                        <CartesianGrid stroke="#34405c" strokeDasharray="3 5" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar
                          dataKey="percentage"
                          name="Percentage"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={42}
                        >
                          {comparisonData.map((entry) => (
                            <Cell
                              key={entry.label}
                              fill={
                                entry.label === "Student"
                                  ? "#9CA3AF"
                                  : entry.label === "Section average"
                                    ? "#34D399"
                                    : "#F59E0B"
                              }
                            />
                          ))}
                        </Bar>

                      </BarChart>
                  </MeasuredChart>
                  <div className={styles.comparisonNumbers}>
                    <span>Student <strong>{formatPercentage(comparisonStudentPercentage)}</strong></span>
                    <span>Section average <strong>{formatPercentage(sectionAverage)}</strong></span>
                    <span>Class average <strong>{formatPercentage(classAverage)}</strong></span>
                  </div>
                </div>
              )}
            </SectionCard>
          </div>,
        )}
      </>
    );
  }

  function renderSubjects() {
    return renderReportState(
      subjectStats.length === 0 ? (
        <EmptyState>No recorded subject results are available for this student.</EmptyState>
      ) : (
        <>
          <div className={styles.subjectHighlights}>
            <div>
              <span>Strongest subject</span>
              <strong>{strongestSubject?.subject || "—"}</strong>
              <small>{formatPercentage(strongestSubject?.percentage)}</small>
            </div>
            <div>
              <span>Lowest subject</span>
              <strong>{weakestSubject?.subject || "—"}</strong>
              <small>{formatPercentage(weakestSubject?.percentage)}</small>
            </div>
          </div>

          <SectionCard title="Subject vs class and section averages" icon={BookOpen}>
            <MeasuredChart className={styles.subjectChart}>
                <BarChart
                  data={subjectChartData}
                  margin={{ top: 8, right: 12, bottom: 3, left: -16 }}
                >
                  <CartesianGrid stroke="#34405c" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="subject" tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} />
                  <Tooltip
                    formatter={(value, name) => [formatPercentage(value), name]}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullSubject || ""}
                  />
                  <Legend wrapperStyle={{ color: "#b9c3df", fontSize: 11 }} />

                  <Bar
                    dataKey="percentage"
                    name="Student"
                    fill="#9CA3AF"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />

                  <Bar
                    dataKey="sectionAverage"
                    name="Section average"
                    fill="#34D399"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />

                  <Bar
                    dataKey="classAverage"
                    name="Class average"
                    fill="#F59E0B"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />

                  </BarChart>
            </MeasuredChart>
          </SectionCard>

          <div className={styles.tableWrap}>
            <table className={styles.detailTable}>
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Percentage</th>
                  <th>Class avg.</th>
                  <th>Section avg.</th>
                  <th>Class rank</th>
                  <th>Section rank</th>
                  <th>Exam-linked attempts</th>
                  <th>Other assessment attempts</th>
                  <th>Formal result</th>
                </tr>
              </thead>
              <tbody>
                {subjectStats.map((subjectItem) => {
                  const comparisons =
                    subjectComparisons[subjectItem.subject.toLowerCase()];
                  const formalSummary =
                    formalSubjectSummaries[subjectItem.subject.toLowerCase()];
                  const unclassifiedTypeNote =
                    formalSummary?.unclassifiedTypeCount > 0
                      ? " · Unclassified type"
                      : "";
                  const formalResult = formalSummary
                    ? formalSummary.percentage !== null
                      ? `${formatPercentage(formalSummary.percentage)} · ${getFormalAssessmentStatusLabel(formalSummary)}${unclassifiedTypeNote}`
                      : `${getFormalAssessmentStatusLabel(formalSummary)}${unclassifiedTypeNote}`
                    : "Not applicable";
                  const classSubjectAverage = comparisons?.class.average ?? null;
                  const sectionSubjectAverage =
                    comparisons?.section.average ?? null;
                  return (
                    <tr key={subjectItem.subject.toLowerCase()}>
                      <td>{subjectItem.subject}</td>
                      <td>{formatPercentage(subjectItem.percentage)}</td>
                      <td>{formatPercentage(classSubjectAverage)}</td>
                      <td>{formatPercentage(sectionSubjectAverage)}</td>
                      <td>
                        {comparisons?.class.rank
                          ? `#${comparisons.class.rank}`
                          : "—"}
                      </td>
                      <td>
                        {comparisons?.section.rank
                          ? `#${comparisons.section.rank}`
                          : "—"}
                      </td>
                      <td>{subjectItem.examLinkedAttempts}</td>
                      <td>{subjectItem.otherAssessmentAttempts}</td>
                      <td>
                        <span className={styles.mutedText}>
                          {formalResult}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {classAnalytics?.status === "error" && (
            <p className={styles.inlineNotice}>
              Class averages are unavailable; student subject results above are
              calculated from the recorded assessment data.
            </p>
          )}
        </>
      ),
    );
  }

  function renderHistory() {
    return renderReportState(
      reportAssessments.length === 0 ? (
        <>
          <EmptyState>No assessment result rows are available for this student.</EmptyState>
          <p className={styles.inlineNotice}>
            The SGS report returns rows only when a student result row exists;
            it cannot distinguish an exam that was not conducted from one with
            no result entered.
          </p>
        </>
      ) : (
        <>
          <div className={styles.historyFilters}>
            <label>
              Assessment type
              <select
                value={historyType}
                onChange={(event) => setHistoryType(event.target.value)}
              >
                <option value="">All types</option>
                {historyTypes.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              Subject
              <select
                value={historySubject}
                onChange={(event) => setHistorySubject(event.target.value)}
              >
                <option value="">All subjects</option>
                {historySubjects.map((subject) => (
                  <option key={subject} value={subject}>{subject}</option>
                ))}
              </select>
            </label>
          </div>
          {filteredHistory.length === 0 ? (
            <EmptyState>No assessment history matches these filters.</EmptyState>
          ) : (
            <>
              <SectionCard title="Performance trend" icon={TrendingUp}>
                {historyTrendData.length === 0 ? (
                  <EmptyState>
                    No scored results match these filters. Absent and
                    unrecorded-mark rows remain visible in the history table.
                  </EmptyState>
                ) : (
                  <MeasuredChart className={styles.chart}>
                    <LineChart
                      data={historyTrendData}
                      margin={{ top: 8, right: 12, bottom: 4, left: -16 }}
                    >
                      <CartesianGrid
                        stroke="#34405c"
                        strokeDasharray="3 5"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        interval="preserveStartEnd"
                        minTickGap={12}
                        angle={-25}
                        textAnchor="end"
                        height={58}
                        tick={{ fill: "#aeb8d3", fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fill: "#aeb8d3", fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(value) => `${value}%`}
                      />
                      <Tooltip content={<HistoryTooltip />} />
                      <Line
                        type="monotone"
                        dataKey="percentage"
                        name="Score"
                        stroke="#a5b4fc"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: "#a5b4fc", strokeWidth: 0 }}
                        activeDot={{ r: 6 }}
                      />
                    </LineChart>
                  </MeasuredChart>
                )}
                <p className={styles.inlineNotice}>
                  The trend includes scored attempts only; absent or
                  unentered-mark records are not plotted.
                </p>
              </SectionCard>
              <div className={styles.tableWrap}>
                <table className={styles.detailTable}>
                  <thead>
                    <tr>
                      <th>Assessment</th>
                      <th>Type</th>
                      <th>Subject</th>
                      <th>Marks</th>
                      <th>Maximum</th>
                      <th>Percentage</th>
                      <th>Result</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((assessment, index) => {
                      const percentage = getAssessmentPercentage(assessment);
                      const resultStatus = getAssessmentResultStatus(
                        assessment,
                        SGS_DEFAULT_PASS_PERCENTAGE,
                      );
                      return (
                        <tr
                          key={
                            assessment.result_id ||
                            `${assessment.assessment_id || "assessment"}-${index}`
                          }
                        >
                          <td>
                            {assessment.assessment_name ||
                              `Assessment ${assessment.assessment_id}`}
                          </td>
                          <td>{getAssessmentTypeLabel(assessment)}</td>
                          <td>{assessment.subject || "—"}</td>
                          <td>{assessment.marks_obtained ?? "—"}</td>
                          <td>{assessment.max_marks ?? "—"}</td>
                          <td>{formatPercentage(percentage)}</td>
                          <td>
                            <span
                              className={
                                resultStatus.kind === "pass"
                                  ? styles.passText
                                  : resultStatus.kind === "fail"
                                    ? styles.failText
                                    : styles.mutedText
                              }
                            >
                              {resultStatus.label}
                            </span>
                          </td>
                          <td>{formatDate(assessment.assessment_date)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={styles.inlineNotice}>
                The SGS student report returns only existing result rows.
                Assessments with no student result row cannot be listed or
                classified from this response and are not filled with zero.
              </p>
            </>
          )}
        </>
      ),
    );
  }

  function renderInsights() {
    return renderReportState(
      profileAttempts.length === 0 ? (
        <EmptyState>
          No scored academic insights can be shown without recorded assessment
          results.
        </EmptyState>
      ) : (
        <div className={styles.insightGrid}>
          <SectionCard title="Strengths" icon={CheckCircle2}>
            {strongestSubject ? (
              <div className={styles.fact}>
                <strong>{strongestSubject.subject}</strong>
                <p>
                  Highest recorded subject percentage:{" "}
                  {formatPercentage(strongestSubject.percentage)}.
                </p>
              </div>
            ) : (
              <EmptyState>No subject-level result is available.</EmptyState>
            )}
          </SectionCard>
          <SectionCard title="Areas needing attention" icon={AlertCircle}>
            <div className={styles.fact}>
              <strong>
                {attemptStats.attempted} valid assessment attempts
              </strong>
              <p>
                {formalAssessmentSummary.records.length === 0
                  ? "No exam-linked result rows were returned; SGS cannot distinguish an exam not conducted from a result not entered."
                  : `${getFormalAssessmentStatusLabel(formalAssessmentSummary)}: ${formalAssessmentSummary.scoredCount} scored, ${formalAssessmentSummary.absentCount} absent, and ${formalAssessmentSummary.missingCount} without marks.`}
              </p>
              {weakestSubject && (
                <p>
                  Lowest recorded subject percentage: {weakestSubject.subject}{" "}
                  ({formatPercentage(weakestSubject.percentage)}).
                </p>
              )}
            </div>
          </SectionCard>
          <SectionCard title="Suggested actions" icon={Lightbulb}>
            <div className={styles.fact}>
              <strong>Review the recorded assessment history.</strong>
              <p>
                {weakestSubject
                  ? `Start with ${weakestSubject.subject}, which has the lowest recorded percentage.`
                  : "Continue monitoring results as assessments are recorded."}
              </p>
            </div>
          </SectionCard>
        </div>
      ),
    );
  }

  const activeTabBody = {
    overview: renderOverview,
    subjects: renderSubjects,
    history: renderHistory,
    insights: renderInsights,
  }[activeTab];

  return createPortal(
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-profile-title"
      >
        <header className={styles.drawerHeader}>
          <div className={styles.profileIdentity}>
            <span className={styles.profileAvatar}>
              {getInitials(profileStudent.full_name) || "ST"}
            </span>
            <div className={styles.profileTitle}>
              <span className={styles.profileEyebrow}>STUDENT PROFILE</span>
              <h2 id="student-profile-title">
                {profileStudent.full_name || "Student"}
              </h2>
              <p>
                Admission {profileStudent.admission_no || "—"}
                <span aria-hidden="true"> · </span>
                {profileStudent.class_name || "Class unavailable"}
                {profileStudent.section_name
                  ? ` · Section ${profileStudent.section_name}`
                  : ""}
                {profileStudent.roll_no ? ` · Roll ${profileStudent.roll_no}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close student profile"
          >
            <X size={20} />
          </button>
        </header>

        <div className={styles.headerDetails}>
          <span>
            <small>Class</small>
            {profileStudent.class_name || "—"}
          </span>
          <span>
            <small>Section</small>
            {profileStudent.section_name || "—"}
          </span>
          <span>
            <small>Roll number</small>
            {profileStudent.roll_no || "—"}
          </span>
          <span>
            <small>Student phone</small>
            {profileStudent.student_phone || "—"}
          </span>
          <span>
            <small>Email</small>
            {profileStudent.email_id || "—"}
          </span>
          {profileState === "loading" && (
            <span className={styles.parentHeaderDetail}>
              <small>Parents / guardians</small>
              Loading…
            </span>
          )}
          {profileState === "error" && (
            <span className={styles.parentHeaderDetail}>
              <small>Parents / guardians</small>
              Unavailable
            </span>
          )}
          {profileState === "loaded" && parents.map((parent, index) => (
            <span className={styles.parentHeaderDetail} key={parent.id || index}>
              <small>{parent.relationship_type || "Parent / guardian"}</small>
              {parent.full_name || "—"}
              {parent.phone ? ` · ${parent.phone}` : ""}
              {parent.email ? ` · ${parent.email}` : ""}
            </span>
          ))}
          {profileState === "loaded" && parents.length === 0 && (
            <span className={styles.parentHeaderDetail}>
              <small>Parents / guardians</small>
              Not provided
            </span>
          )}
        </div>

        {profileState === "error" && (
          <div className={styles.profileNotice} role="status">
            <AlertCircle size={15} />
            <span>
              Profile details could not be loaded. Basic student information
              remains available.
            </span>
            <button type="button" onClick={retryRequests}>
              Retry
            </button>
          </div>
        )}

        <nav
          className={styles.tabs}
          role="tablist"
          aria-label="Student profile sections"
        >
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              className={`${styles.tab} ${activeTab === id ? styles.activeTab : ""}`}
              onClick={() => setActiveTab(id)}
              id={`student-tab-${id}`}
              role="tab"
              aria-label={label}
              aria-controls={`student-panel-${id}`}
              aria-selected={activeTab === id}
              tabIndex={activeTab === id ? 0 : -1}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div
          className={styles.drawerContent}
          id={`student-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`student-tab-${activeTab}`}
          tabIndex={0}
          key={activeTab}
        >
          {activeTabBody()}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
