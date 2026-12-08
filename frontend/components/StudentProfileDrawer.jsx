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
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "@/services/api";
import styles from "./StudentProfileDrawer.module.css";

const PASS_PERCENTAGE = 35;
const CHART_COLORS = ["#6ee7b7", "#fb7185"];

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

function getAssessmentPercentage(assessment) {
  const storedPercentage = toNumber(assessment.percentage);
  if (storedPercentage !== null) return storedPercentage;

  const marks = toNumber(assessment.marks_obtained);
  const maximum = toNumber(assessment.max_marks);
  if (marks === null || maximum === null || maximum <= 0) return null;
  return (marks / maximum) * 100;
}

function getAssessmentTypeLabel(assessment) {
  return String(
    assessment.exam_name ||
      assessment.exam_type ||
      assessment.assessment_type ||
      assessment.report_category ||
      "",
  ).trim();
}

function getValidAttempts(assessments) {
  return assessments
    .filter((assessment) => assessment.is_absent !== true)
    .map((assessment) => ({
      ...assessment,
      calculatedPercentage: getAssessmentPercentage(assessment),
      marks: toNumber(assessment.marks_obtained),
      maximum: toNumber(assessment.max_marks),
    }))
    .filter(
      (assessment) =>
        assessment.calculatedPercentage !== null &&
        assessment.marks !== null &&
        assessment.maximum !== null &&
        assessment.maximum > 0,
    );
}

function compareStableIds(left, right) {
  const leftNumber = toNumber(left);
  const rightNumber = toNumber(right);
  if (leftNumber !== null && rightNumber !== null && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }
  return String(left ?? "").localeCompare(String(right ?? ""), undefined, {
    numeric: true,
  });
}

function getAssessmentGroups(assessments, studentId) {
  const groups = new Map();
  assessments.forEach((assessment, index) => {
    if (
      assessment.student_id !== null &&
      assessment.student_id !== undefined &&
      String(assessment.student_id) !== String(studentId)
    ) {
      return;
    }

    const assessmentId = assessment.assessment_id;
    const key =
      assessmentId === null || assessmentId === undefined
        ? `row:${index}`
        : `assessment:${assessmentId}`;
    if (!groups.has(key)) {
      groups.set(key, {
        id: assessmentId ?? key,
        metadata: assessment,
        records: [],
      });
    }
    groups.get(key).records.push(assessment);
  });

  return [...groups.values()]
    .map((group) => {
      const subjects = new Map();
      group.records.forEach((record) => {
        const subject = String(record.subject || "").trim();
        if (!subject) return;
        const subjectKey = subject.toLocaleLowerCase();
        const current = subjects.get(subjectKey) || {
          key: subjectKey,
          subject,
          marks: 0,
          maximum: 0,
          validRecords: 0,
          absent: false,
          recorded: true,
        };
        current.absent = current.absent || record.is_absent === true;
        const marks = toNumber(record.marks_obtained);
        const maximum = toNumber(record.max_marks);
        if (
          record.is_absent !== true &&
          marks !== null &&
          maximum !== null &&
          maximum > 0
        ) {
          current.marks += marks;
          current.maximum += maximum;
          current.validRecords += 1;
        }
        subjects.set(subjectKey, current);
      });

      const subjectList = [...subjects.values()].map((item) => ({
        ...item,
        percentage:
          item.validRecords > 0 && item.maximum > 0
            ? (item.marks / item.maximum) * 100
            : null,
      }));
      const normalizedSubjects = new Map(
        subjectList.map((item) => [item.key, item]),
      );
      const obtained = subjectList.reduce(
        (total, item) => total + (item.percentage === null ? 0 : item.marks),
        0,
      );
      const maximum = subjectList.reduce(
        (total, item) => total + (item.percentage === null ? 0 : item.maximum),
        0,
      );
      const assessmentDate = group.metadata.assessment_date;
      const timestamp = assessmentDate
        ? new Date(assessmentDate).getTime()
        : Number.NaN;
      const name =
        group.metadata.assessment_name ||
        group.metadata.exam_name ||
        "Assessment";
      const idLabel =
        group.metadata.assessment_id === null ||
        group.metadata.assessment_id === undefined
          ? ""
          : ` · #${group.metadata.assessment_id}`;

      return {
        ...group,
        subjects: normalizedSubjects,
        subjectList,
        timestamp: Number.isNaN(timestamp) ? null : timestamp,
        overallPercentage: maximum > 0 ? (obtained / maximum) * 100 : null,
        label: `${name} · ${formatDate(assessmentDate)}${idLabel}`,
      };
    })
    .sort((left, right) => {
      if (left.timestamp !== right.timestamp) {
        if (left.timestamp === null) return -1;
        if (right.timestamp === null) return 1;
        return left.timestamp - right.timestamp;
      }
      return compareStableIds(left.id, right.id);
    });
}

function assessmentsAreCompatible(latest, previous) {
  const fields = [
    "assessment_type",
    "report_category",
    "exam_type",
    "academic_year",
    "class_id",
    "class_name",
    "section",
  ];
  return fields.every((field) => {
    const latestValue = latest.metadata?.[field];
    const previousValue = previous.metadata?.[field];
    if (
      latestValue === null ||
      latestValue === undefined ||
      String(latestValue).trim() === "" ||
      previousValue === null ||
      previousValue === undefined ||
      String(previousValue).trim() === ""
    ) {
      return true;
    }
    return (
      String(latestValue).trim().toLocaleLowerCase() ===
      String(previousValue).trim().toLocaleLowerCase()
    );
  });
}

function getHistoryComparison(groups) {
  const latest = groups[groups.length - 1] || null;
  let previous = null;
  if (latest) {
    for (let index = groups.length - 2; index >= 0; index -= 1) {
      const candidate = groups[index];
      const sharesSubject = [...latest.subjects.keys()].some((subjectKey) =>
        candidate.subjects.has(subjectKey),
      );
      if (sharesSubject && assessmentsAreCompatible(latest, candidate)) {
        previous = candidate;
        break;
      }
    }
  }

  const subjectKeys = new Set([
    ...(latest ? [...latest.subjects.keys()] : []),
    ...(previous ? [...previous.subjects.keys()] : []),
  ]);
  const comparisons = [...subjectKeys]
    .map((key) => {
      const latestSubject = latest?.subjects.get(key) || null;
      const previousSubject = previous?.subjects.get(key) || null;
      const difference =
        latestSubject?.percentage !== null &&
        latestSubject?.percentage !== undefined &&
        previousSubject?.percentage !== null &&
        previousSubject?.percentage !== undefined
          ? latestSubject.percentage - previousSubject.percentage
          : null;
      const roundedDifference =
        difference === null ? null : Number(difference.toFixed(2));
      return {
        key,
        subject:
          latestSubject?.subject || previousSubject?.subject || key,
        latest: latestSubject,
        previous: previousSubject,
        difference: roundedDifference,
        status:
          roundedDifference === null
            ? "unavailable"
            : roundedDifference > 0
              ? "improved"
              : roundedDifference < 0
                ? "declined"
                : "unchanged",
      };
    })
    .sort((left, right) => left.subject.localeCompare(right.subject));

  return { latest, previous, comparisons };
}

function getComparableSummary(targetAttempts, peers, studentId, section) {
  const expectedAssessments = new Map(
    targetAttempts.map((attempt) => [
      String(attempt.assessment_id),
      attempt.maximum,
    ]),
  );
  if (expectedAssessments.size === 0 || targetAttempts.some((attempt) => attempt.assessment_id == null)) {
    return { average: null, rank: null, count: 0 };
  }

  const scores = [];
  peers.forEach((peer) => {
    if (
      section &&
      String(peer.section || "").trim().toLowerCase() !==
        String(section).trim().toLowerCase()
    ) {
      return;
    }

    const records = new Map(
      getValidAttempts(peer.assessment_records || []).map((attempt) => [
        String(attempt.assessment_id),
        attempt,
      ]),
    );
    let obtained = 0;
    let maximum = 0;
    for (const [assessmentId, expectedMaximum] of expectedAssessments) {
      const record = records.get(assessmentId);
      if (
        !record ||
        Math.abs(record.maximum - expectedMaximum) > 0.001
      ) {
        return;
      }
      obtained += record.marks;
      maximum += record.maximum;
    }
    if (maximum > 0) {
      scores.push({
        studentId: String(peer.student_id),
        percentage: (obtained / maximum) * 100,
      });
    }
  });

  const target = scores.find((score) => score.studentId === String(studentId));
  if (!target || scores.length === 0) {
    return { average: null, rank: null, count: scores.length };
  }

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
  const availablePayload = payload?.filter(
    (item) => item.value !== null && item.value !== undefined,
  );
  if (!active || !availablePayload?.length) return null;
  return (
    <div className={styles.tooltip}>
      {label && <strong>{label}</strong>}
      {availablePayload.map((item) => (
        <span key={item.dataKey} style={{ color: item.color || item.fill }}>
          {item.name}: {formatPercentage(item.value)}
        </span>
      ))}
    </div>
  );
}

function HistoryTrendTooltip({ active, payload, subjects }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <div className={styles.tooltip}>
      <strong>{point.examName}</strong>
      <span>{point.assessmentDate}</span>
      {point.assessmentId && <span>Assessment ID: {point.assessmentId}</span>}
      {point.assessmentType && (
        <span>Exam / assessment type: {point.assessmentType}</span>
      )}
      {point.academicYear && <span>Academic year: {point.academicYear}</span>}
      {(point.className || point.section) && (
        <span>
          Class / section: {[point.className, point.section].filter(Boolean).join(" · ")}
        </span>
      )}
      {subjects.map((subject) => {
        const result = point.historyResults[subject.key];
        const status =
          !result || result.percentage === null
            ? result?.absent
              ? "Absent"
              : "Missing"
            : result.percentage >= PASS_PERCENTAGE
              ? "Pass"
              : "Fail";
        const value =
          status === "Absent" || status === "Missing"
            ? status
            : `${result.marks} / ${result.maximum} · ${formatPercentage(result.percentage)} · ${status}`;
        const change =
          result?.change === null || result?.change === undefined
            ? ""
            : ` · ${result.change > 0 ? "+" : ""}${result.change.toFixed(1)} pp vs previous recorded attempt`;
        return (
          <span key={subject.key} style={{ color: subject.color }}>
            {subject.subject}: {value}{change}
          </span>
        );
      })}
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
  classAnalytics,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState("overview");
  const [loadedData, setLoadedData] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [historyType, setHistoryType] = useState("");
  const [historySubject, setHistorySubject] = useState("");
  const historyGraphRef = useRef(null);
  const [historyGraphViewportWidth, setHistoryGraphViewportWidth] = useState(0);

  const studentId = student?.student_id;
  const requestKey = `${studentId}:${retryCount}`;
  const currentData =
    loadedData?.requestKey === requestKey ? loadedData : null;
  const profile = currentData?.profile || null;
  const profileState = currentData?.profileState || "loading";
  const profileError = currentData?.profileError || "";
  const report = currentData?.report || null;
  const reportState = currentData?.reportState || "loading";
  const reportError = currentData?.reportError || "";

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

    loadProfile();
    loadReport();

    return () => {
      cancelled = true;
    };
  }, [requestKey, retryCount, studentId]);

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

  useEffect(() => {
    if (activeTab !== "history") return undefined;
    const viewport = historyGraphRef.current;
    if (!viewport) return undefined;

    const updateWidth = () => {
      setHistoryGraphViewportWidth(viewport.clientWidth);
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => window.removeEventListener("resize", updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [activeTab, historySubject, historyType, reportState]);

  const profileStudent = profile?.student || student || {};
  const parents = Array.isArray(profile?.parents) ? profile.parents : [];
  const primaryParent =
    parents.find(
      (parent) =>
        String(parent.relationship_type || "").toLowerCase() === "parent",
    ) ||
    parents.find(
      (parent) =>
        String(parent.relationship_type || "").toLowerCase() === "guardian",
    );
  const reportAssessments = useMemo(
    () => (Array.isArray(report?.assessments) ? report.assessments : []),
    [report],
  );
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
  const examHistory = useMemo(() => {
    const groups = getAssessmentGroups(reportAssessments, studentId);
    const comparison = getHistoryComparison(groups);
    const subjectNames = new Map();
    groups.forEach((group) => {
      group.subjectList.forEach((item) => {
        if (!subjectNames.has(item.key)) subjectNames.set(item.key, item.subject);
      });
    });
    const subjects = [...subjectNames.entries()]
      .sort((left, right) => left[1].localeCompare(right[1]))
      .map(([key, subject], index) => ({
        key: `historySubject${index}`,
        subject,
        subjectKey: key,
        color: `hsl(${Math.round(index * 137.508) % 360} 72% 68%)`,
      }));
    return { comparison, subjects };
  }, [reportAssessments, studentId]);
  const filteredHistoryTrend = useMemo(() => {
    const trendAssessments = reportAssessments.filter((assessment) => {
      const type = getAssessmentTypeLabel(assessment);
      return !historyType || type === historyType;
    });
    const allGroups = getAssessmentGroups(trendAssessments, studentId);
    const selectedSubjectKey = historySubject.toLocaleLowerCase();
    const groups = historySubject
      ? allGroups.filter((group) => group.subjects.has(selectedSubjectKey))
      : allGroups;
    const availableSubjects = new Set(
      groups.flatMap((group) => group.subjectList.map((item) => item.key)),
    );
    const subjects = examHistory.subjects.filter((item) =>
      availableSubjects.has(item.subjectKey) &&
      (!historySubject ||
        item.subject.toLocaleLowerCase() ===
          historySubject.toLocaleLowerCase()),
    );
    const dateCounts = new Map();
    groups.forEach((group) => {
      const dateLabel = group.timestamp === null
        ? "Date unavailable"
        : new Date(group.timestamp).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "2-digit",
          });
      dateCounts.set(dateLabel, (dateCounts.get(dateLabel) || 0) + 1);
    });
    const previousScores = new Map();
    const data = groups.map((group, index) => {
      const metadata = group.metadata;
      const dateLabel = group.timestamp === null
        ? "Date unavailable"
        : new Date(group.timestamp).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "2-digit",
          });
      const idSuffix =
        dateCounts.get(dateLabel) > 1
          ? ` #${metadata.assessment_id ?? index + 1}`
          : "";
      const point = {
        label: `${dateLabel}${idSuffix}`,
        assessmentId: metadata.assessment_id,
        examName:
          metadata.assessment_name || metadata.exam_name || "Assessment",
        assessmentDate: formatDate(metadata.assessment_date),
        assessmentType: getAssessmentTypeLabel(metadata),
        academicYear: metadata.academic_year || "",
        className: metadata.class_name || "",
        section: metadata.section || "",
        historyResults: {},
      };
      subjects.forEach((subject) => {
        const result = group.subjects.get(subject.subjectKey) || null;
        point[subject.key] = result?.percentage ?? null;
        const previousPercentage = previousScores.get(subject.subjectKey);
        point.historyResults[subject.key] = result
          ? {
              ...result,
              change:
                result.percentage === null ||
                previousPercentage === undefined
                  ? null
                  : result.percentage - previousPercentage,
            }
          : null;
        if (result?.percentage !== null && result?.percentage !== undefined) {
          previousScores.set(subject.subjectKey, result.percentage);
        }
      });
      return point;
    });
    return { data, subjects };
  }, [
    examHistory.subjects,
    historySubject,
    historyType,
    reportAssessments,
    studentId,
  ]);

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
  const comparisonAttempts = useMemo(
    () => getValidAttempts(classResult?.assessment_records || []),
    [classResult],
  );
  const profileAttempts =
    classAnalytics?.status === "loaded" && classResult
      ? comparisonAttempts
      : validAttempts;
  const attemptStats = useMemo(() => {
    const passed = profileAttempts.filter(
      (attempt) => attempt.calculatedPercentage >= PASS_PERCENTAGE,
    ).length;
    const failed = profileAttempts.length - passed;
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
      passed,
      failed,
      reportPercentage: maximum > 0 ? (obtained / maximum) * 100 : null,
    };
  }, [profileAttempts]);
  const classComparison = useMemo(
    () =>
      getComparableSummary(
        comparisonAttempts,
        classPeers,
        studentId,
        "",
      ),
    [classPeers, comparisonAttempts, studentId],
  );
  const sectionComparison = useMemo(
    () => {
      if (!profileStudent.section_name) {
        return { average: null, rank: null, count: 0 };
      }
      return getComparableSummary(
        comparisonAttempts,
        classPeers,
        studentId,
        profileStudent.section_name,
      );
    },
    [classPeers, comparisonAttempts, profileStudent.section_name, studentId],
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
  const comparisonMaximum = comparisonAttempts.reduce(
    (total, attempt) => total + attempt.maximum,
    0,
  );
  const comparisonStudentPercentage =
    comparisonMaximum > 0
      ? (comparisonAttempts.reduce(
          (total, attempt) => total + attempt.marks,
          0,
        ) /
          comparisonMaximum) *
        100
      : null;
  const trendData = profileAttempts.map((attempt, index) => ({
    label: attempt.assessment_date
      ? formatDate(attempt.assessment_date)
      : `Assessment ${index + 1}`,
    name:
      attempt.assessment_name ||
      attempt.exam_name ||
      attempt.subject ||
      `Assessment ${index + 1}`,
    percentage: Number(attempt.calculatedPercentage.toFixed(2)),
  }));
  const passFailData = [
    { name: "Passed", value: attemptStats.passed },
    { name: "Failed", value: attemptStats.failed },
  ].filter((item) => item.value > 0);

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
        passed: 0,
        failed: 0,
      };
      current.obtained += attempt.marks;
      current.maximum += attempt.maximum;
      if (attempt.calculatedPercentage >= PASS_PERCENTAGE) current.passed += 1;
      else current.failed += 1;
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
      const attempts = comparisonAttempts.filter(
        (attempt) =>
          String(attempt.subject || "").trim().toLowerCase() ===
          subjectItem.subject.toLowerCase(),
      );
      comparisons[subjectItem.subject.toLowerCase()] = {
        class: getComparableSummary(attempts, classPeers, studentId, ""),
        section: profileStudent.section_name
          ? getComparableSummary(
              attempts,
              classPeers,
              studentId,
              profileStudent.section_name,
            )
          : { average: null, rank: null, count: 0 },
      };
    });
    return comparisons;
  }, [
    classPeers,
    comparisonAttempts,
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
            label="Passed / failed"
            value={
              reportState === "loaded"
                ? `${attemptStats.passed} / ${attemptStats.failed}`
                : "—"
            }
            detail={`Pass threshold: ${PASS_PERCENTAGE}%`}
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

            <SectionCard title="Pass / fail" icon={CheckCircle2}>
              {!reportHasAttempts ? (
                <EmptyState>No valid assessment results are available.</EmptyState>
              ) : (
                <div className={styles.pieLayout}>
                  <div className={styles.pieChart}>
                    <MeasuredChart className={styles.pieInnerChart}>
                      <PieChart>
                        <Pie
                          data={passFailData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius="62%"
                          outerRadius="84%"
                          paddingAngle={4}
                          stroke="none"
                        >
                          {passFailData.map((item) => (
                            <Cell
                              key={item.name}
                              fill={item.name === "Passed" ? CHART_COLORS[0] : CHART_COLORS[1]}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </MeasuredChart>
                    <div className={styles.pieCenter}>
                      <strong>{attemptStats.attempted}</strong>
                      <span>attempts</span>
                    </div>
                  </div>
                  <div className={styles.legend}>
                    <span><i className={styles.passDot} /> Passed <b>{attemptStats.passed}</b></span>
                    <span><i className={styles.failDot} /> Failed <b>{attemptStats.failed}</b></span>
                  </div>
                </div>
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
                    : "No student and peer results share the same assessment set and maximum marks."}
                </EmptyState>
              ) : (
                <div className={styles.comparisonLayout}>
                  <MeasuredChart className={styles.comparisonChart}>
                      <BarChart data={comparisonData} margin={{ top: 8, right: 14, bottom: 0, left: -16 }}>
                        <CartesianGrid stroke="#34405c" strokeDasharray="3 5" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fill: "#aeb8d3", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar dataKey="percentage" name="Percentage" fill="#818cf8" radius={[5, 5, 0, 0]} maxBarSize={42} />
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
                  <Bar dataKey="percentage" name="Student" fill="#a5b4fc" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="sectionAverage" name="Section average" fill="#6ee7b7" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="classAverage" name="Class average" fill="#34d399" radius={[4, 4, 0, 0]} maxBarSize={28} />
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
                  <th>Passed</th>
                  <th>Failed</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {subjectStats.map((subjectItem) => {
                  const comparisons =
                    subjectComparisons[subjectItem.subject.toLowerCase()];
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
                      <td>{subjectItem.passed}</td>
                      <td>{subjectItem.failed}</td>
                      <td>
                        <span
                          className={
                            subjectItem.percentage >= PASS_PERCENTAGE
                              ? styles.passText
                              : styles.failText
                          }
                        >
                          {subjectItem.percentage >= PASS_PERCENTAGE ? "Pass" : "Fail"}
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
    const { latest, previous, comparisons } = examHistory.comparison;
    const historyChartWidth = Math.max(
      historyGraphViewportWidth,
      filteredHistoryTrend.data.length * 120,
      320,
    );
    const counts = comparisons.reduce(
      (total, item) => {
        if (item.status !== "unavailable") total[item.status] += 1;
        return total;
      },
      { improved: 0, declined: 0, unchanged: 0 },
    );
    const unavailableCount = comparisons.filter(
      (item) => item.status === "unavailable",
    ).length;
    const overallChange =
      latest?.overallPercentage !== null &&
      latest?.overallPercentage !== undefined &&
      previous?.overallPercentage !== null &&
      previous?.overallPercentage !== undefined
        ? latest.overallPercentage - previous.overallPercentage
        : null;

    return renderReportState(
      reportAssessments.length === 0 ? (
        <SectionCard title="Exam history and progress" icon={TrendingUp}>
          <EmptyState>
            No exam data is available in this student report.
          </EmptyState>
        </SectionCard>
      ) : (
        <>
          <SectionCard title="Latest exam comparison" icon={TrendingUp}>
            <div className={styles.historySummaryGrid}>
              <MetricCard
                label="Latest exam overall"
                value={formatPercentage(latest?.overallPercentage)}
                detail={latest?.label || "No exam data"}
              />
              <MetricCard
                label="Previous compatible exam"
                value={formatPercentage(previous?.overallPercentage)}
                detail={
                  previous?.label || "No compatible earlier exam"
                }
              />
              <MetricCard
                label="Overall improvement / decline"
                value={
                  overallChange === null
                    ? "—"
                    : `${overallChange > 0 ? "+" : ""}${overallChange.toFixed(1)} pp`
                }
                detail={
                  overallChange === null
                    ? "Requires valid marks in both exams"
                    : overallChange > 0
                      ? "Improved"
                      : overallChange < 0
                        ? "Declined"
                        : "No change"
                }
              />
              <MetricCard
                label="Improved subjects"
                value={counts.improved}
                detail={`${unavailableCount} unavailable comparisons`}
              />
              <MetricCard
                label="Declined subjects"
                value={counts.declined}
                detail={`${unavailableCount} unavailable comparisons`}
              />
              <MetricCard
                label="Unchanged subjects"
                value={counts.unchanged}
                detail={`${unavailableCount} unavailable comparisons`}
              />
            </div>

            {previous ? (
              <div className={styles.tableWrap}>
                <table className={styles.detailTable}>
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Previous marks / percentage</th>
                      <th>Latest marks / percentage</th>
                      <th>Difference</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisons.map((item) => {
                      const subjectColor = examHistory.subjects.find(
                        (entry) => entry.subjectKey === item.key,
                      )?.color;
                      const resultText = (result) => {
                        if (!result) return "Not recorded";
                        if (result.percentage === null) {
                          return result.absent ? "Absent" : "Marks unavailable";
                        }
                        return `${result.marks} / ${result.maximum}`;
                      };
                      const statusClass =
                        item.status === "improved"
                          ? styles.historyImproved
                          : item.status === "declined"
                            ? styles.historyDeclined
                            : item.status === "unchanged"
                              ? styles.historyUnchanged
                              : styles.mutedText;
                      return (
                        <tr key={item.key}>
                          <td>
                            <span
                              className={styles.historySubjectName}
                              style={{ "--subject-color": subjectColor }}
                            >
                              {item.subject}
                            </span>
                          </td>
                          {[item.previous, item.latest].map((result, index) => (
                            <td key={index}>
                              <span className={styles.historyResult}>
                                {resultText(result)}
                                <small>{formatPercentage(result?.percentage)}</small>
                              </span>
                            </td>
                          ))}
                          <td>
                            {item.difference === null
                              ? "—"
                              : `${item.difference > 0 ? "+" : ""}${item.difference.toFixed(2)} pp`}
                          </td>
                          <td className={statusClass}>
                            {item.status === "unavailable"
                              ? "Comparison unavailable"
                              : item.status}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.inlineNotice}>
                {latest
                  ? "No earlier exam with a compatible category and overlapping subjects is available for comparison."
                  : "No exam data is available for comparison."}
              </p>
            )}
            {unavailableCount > 0 && previous && (
              <p className={styles.inlineNotice}>
                Comparisons with absent, missing, or invalid marks are shown as
                unavailable and are not counted as zero.
              </p>
            )}
          </SectionCard>

          <div className={styles.historyFilters}>
            <label>
              Assessment / exam type
              <select
                value={historyType}
                onChange={(event) => setHistoryType(event.target.value)}
              >
                <option value="">All exams</option>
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

          <SectionCard title="All exams performance trend" icon={TrendingUp}>
            {filteredHistoryTrend.data.length === 0 ||
            filteredHistoryTrend.subjects.length === 0 ? (
              <EmptyState>
                No subject results match the selected history filters.
              </EmptyState>
            ) : (
              <>
                <div className={styles.historyTrendFrame}>
                  <div className={styles.historyTrendAxis} aria-hidden="true">
                    <LineChart
                      width={56}
                      height={310}
                      data={filteredHistoryTrend.data}
                      margin={{ top: 10, right: 0, bottom: 36, left: 0 }}
                    >
                      <XAxis
                        dataKey="label"
                        height={36}
                        tick={false}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={48}
                        domain={[0, 100]}
                        tick={{ fill: "#aeb8d3", fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(value) => `${value}%`}
                      />
                    </LineChart>
                  </div>
                  <div
                    className={styles.historyTrendScroll}
                    ref={historyGraphRef}
                    role="region"
                    aria-label="Scrollable exam performance trend"
                    tabIndex={0}
                  >
                    <LineChart
                      width={historyChartWidth}
                      height={310}
                      data={filteredHistoryTrend.data}
                      margin={{ top: 10, right: 18, bottom: 36, left: 0 }}
                    >
                      <CartesianGrid
                        stroke="#34405c"
                        strokeDasharray="3 5"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        interval={0}
                        tick={{ fill: "#aeb8d3", fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        tickMargin={8}
                        height={36}
                      />
                      <Tooltip
                        filterNull={false}
                        content={
                          <HistoryTrendTooltip
                            subjects={filteredHistoryTrend.subjects}
                          />
                        }
                      />
                      {filteredHistoryTrend.subjects.map((item) => (
                        <Line
                          key={item.key}
                          type="monotone"
                          dataKey={item.key}
                          name={item.subject}
                          stroke={item.color}
                          strokeWidth={2.5}
                          connectNulls={false}
                          dot={{
                            r: 4,
                            fill: item.color,
                            stroke: "#11152b",
                            strokeWidth: 1.5,
                          }}
                          activeDot={{ r: 6 }}
                        />
                      ))}
                    </LineChart>
                  </div>
                </div>
                <div className={styles.historyTrendLegend}>
                  {filteredHistoryTrend.subjects.map((item) => (
                    <span key={item.key}>
                      <i style={{ backgroundColor: item.color }} />
                      {item.subject}
                    </span>
                  ))}
                </div>
                <p className={styles.inlineNotice}>
                  Exams are ordered by date, with same-day exams distinguished
                  by ID. Absent and missing results appear as gaps.
                </p>
              </>
            )}
          </SectionCard>

          {filteredHistory.length === 0 ? (
            <EmptyState>No assessment history matches these filters.</EmptyState>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.detailTable}>
                <thead>
                  <tr>
                    <th>Assessment</th>
                    <th>Exam / assessment type</th>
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
                const absent = assessment.is_absent === true;
                const missingMarks =
                  toNumber(assessment.marks_obtained) === null ||
                  toNumber(assessment.max_marks) === null ||
                  toNumber(assessment.max_marks) <= 0;
                const percentage = absent || missingMarks
                  ? null
                  : getAssessmentPercentage(assessment);
                const result =
                  absent
                    ? "Absent"
                    : missingMarks || percentage === null
                      ? "Missing"
                      : percentage >= PASS_PERCENTAGE
                        ? "Pass"
                        : "Fail";
                return (
                  <tr
                    key={
                      assessment.result_id ||
                      `${assessment.assessment_id || "assessment"}-${index}`
                    }
                  >
                    <td>{assessment.assessment_name || assessment.exam_name || "Assessment"}</td>
                    <td>{getAssessmentTypeLabel(assessment) || "—"}</td>
                    <td>{assessment.subject || "—"}</td>
                    <td>{assessment.marks_obtained ?? "—"}</td>
                    <td>{assessment.max_marks ?? "—"}</td>
                    <td>{formatPercentage(percentage)}</td>
                    <td>
                      <span
                        className={
                          result === "Pass"
                            ? styles.passText
                            : result === "Fail"
                              ? styles.failText
                              : styles.mutedText
                        }
                      >
                        {result}
                      </span>
                    </td>
                    <td>{formatDate(assessment.assessment_date)}</td>
                  </tr>
                  );
                })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ),
    );
  }

  function renderInsights() {
    return renderReportState(
      profileAttempts.length === 0 ? (
        <EmptyState>
          No verified academic insights can be shown without recorded assessment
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
                {attemptStats.failed} of {attemptStats.attempted} valid attempts
              </strong>
              <p>
                {attemptStats.failed === 0
                  ? `No recorded attempts are below the ${PASS_PERCENTAGE}% pass threshold.`
                  : `These recorded attempts are below the ${PASS_PERCENTAGE}% pass threshold.`}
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
              {attemptStats.failed > 0 ? (
                <>
                  <strong>Review recorded results below the pass threshold.</strong>
                  <p>
                    {weakestSubject
                      ? `Start with ${weakestSubject.subject}, which has the lowest recorded percentage.`
                      : `${attemptStats.failed} recorded attempts are below the ${PASS_PERCENTAGE}% threshold.`}
                  </p>
                </>
              ) : (
                <>
                  <strong>Continue monitoring recorded progress.</strong>
                  <p>
                    No valid recorded attempts fall below the {PASS_PERCENTAGE}%
                    threshold. Reassess after the next recorded assessment.
                  </p>
                </>
              )}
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
          <span className={styles.parentHeaderDetail}>
            <small>Parent / guardian</small>
            {profileState === "loading"
              ? "Loading…"
              : profileError
                ? "Unavailable"
                : primaryParent?.full_name || "Not provided"}
            {primaryParent?.phone ? ` · ${primaryParent.phone}` : ""}
          </span>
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
