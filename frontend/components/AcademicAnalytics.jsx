
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Users,
  BookOpen,
  Award,
  GraduationCap,
  Search,
  RefreshCw,
  AlertCircle,
  TrendingUp,
} from "lucide-react";
import api from "@/services/api";
import "./AcademicAnalytics.css";

function DonutChart({ pass = 0, fail = 0 }) {
  const total = Number(pass || 0) + Number(fail || 0);
  const passPercent = total ? (Number(pass || 0) / total) * 100 : 0;
  const failPercent = total ? 100 - passPercent : 0;

  return (
    <div className="aa-donut-layout">
      <div
        className="aa-donut"
        style={{
          background: total
            ? `conic-gradient(#16a34a 0% ${passPercent}%, #ef4444 ${passPercent}% 100%)`
            : "#e5e7eb",
        }}
        role="img"
        aria-label={`Pass ${passPercent.toFixed(1)} percent, Fail ${failPercent.toFixed(1)} percent`}
      >
        <div className="aa-donut-hole">
          <strong>{total}</strong>
          <span>Results</span>
        </div>
      </div>
      <div className="aa-donut-legend">
        <div>
          <i className="aa-legend-pass" />
          <span>Pass</span>
          <strong>{pass}</strong>
        </div>
        <div>
          <i className="aa-legend-fail" />
          <span>Fail</span>
          <strong>{fail}</strong>
        </div>
      </div>
    </div>
  );
}

function AssessmentLineChart({ items = [] }) {
  if (!items.length) {
    return <p className="aa-empty">No assessment trend data available.</p>;
  }

  const width = Math.max(560, items.length * 105);
  const height = 260;
  const left = 42;
  const right = 20;
  const top = 18;
  const bottom = 62;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;

  const points = items.map((item, index) => {
    const value = Math.min(
      100,
      Math.max(0, Number(item.overall_average || 0))
    );

    const x =
      items.length === 1
        ? left + chartWidth / 2
        : left + (index / (items.length - 1)) * chartWidth;

    const y = top + ((100 - value) / 100) * chartHeight;

    return { x, y, value, item };
  });

  const line = points
    .map((point) => `${point.x},${point.y}`)
    .join(" ");

  return (
    <div className="aa-line-wrap">
      <svg
        className="aa-line-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Assessment average trend line chart"
      >
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = top + ((100 - tick) / 100) * chartHeight;

          return (
            <g key={tick}>
              <line
                x1={left}
                y1={y}
                x2={width - right}
                y2={y}
                className="aa-grid-line"
              />
              <text
                x={left - 9}
                y={y + 4}
                textAnchor="end"
                className="aa-axis-label"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        <polyline points={line} className="aa-trend-line" />

        {points.map(({ x, y, value, item }, index) => (
          <g key={`${item.assessment_id}-${index}`}>
            <circle
              cx={x}
              cy={y}
              r="5"
              className="aa-trend-point"
            >
              <title>
                {`${item.assessment_title || "Assessment"}: ${value.toFixed(2)}%`}
              </title>
            </circle>

            <text
              x={x}
              y={y - 11}
              textAnchor="middle"
              className="aa-point-value"
            >
              {value.toFixed(0)}%
            </text>

            <text
              x={x}
              y={height - 34}
              textAnchor="middle"
              className="aa-x-label"
            >
              {(item.assessment_title || `Assessment ${index + 1}`).length > 14
                ? `${(item.assessment_title || `Assessment ${index + 1}`).slice(0, 12)}…`
                : item.assessment_title || `Assessment ${index + 1}`}
            </text>

            <text
              x={x}
              y={height - 17}
              textAnchor="middle"
              className="aa-x-sub-label"
            >
              {item.subject || ""}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function AcademicAnalytics({
  classMaster = [],
  classesLoading = false,
}) {
  const [targetType, setTargetType] = useState("school");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("");
  const [subjects, setSubjects] = useState([]);
  const [academicYear, setAcademicYear] = useState("");

  const [loading, setLoading] = useState(false);
  const [subjectsLoading, setSubjectsLoading] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);

  const classNames = useMemo(
    () =>
      [
        ...new Set(
          classMaster
            .map((item) => item.class_name)
            .filter(Boolean)
        ),
      ].sort(),
    [classMaster]
  );

  const sections = useMemo(
    () =>
      [
        ...new Set(
          classMaster
            .filter((item) => item.class_name === selectedClass)
            .flatMap((item) => String(item.section_name || "").split(",").map((name) => name.trim()))
            .filter(Boolean)
        ),
      ].sort(),
    [classMaster, selectedClass]
  );

  useEffect(() => {
    let cancelled = false;

    if (!selectedClass) {
      setSubjects([]);
      setSelectedSubject("");
      return undefined;
    }

    const fetchSubjects = async () => {
      try {
        setSubjectsLoading(true);

        const response = await api.get(
          "/headmaster/academic-analytics/subjects",
          {
            params: { class_name: selectedClass },
          }
        );

        if (!cancelled) {
          setSubjects(response.data?.subjects || []);
        }
      } catch (err) {
        console.error("Academic subjects error:", err);

        if (!cancelled) {
          setSubjects([]);
        }
      } finally {
        if (!cancelled) {
          setSubjectsLoading(false);
        }
      }
    };

    fetchSubjects();

    return () => {
      cancelled = true;
    };
  }, [selectedClass]);

  const handleClassChange = (value) => {
    setSelectedClass(value);
    setSelectedSection("");
    setSelectedSubject("");
    setRollNo("");
    setReport(null);
    setError("");
  };

  const handleGenerate = useCallback(async () => {
    setError("");
    setReport(null);

    if (
      (targetType === "class" || targetType === "student") &&
      !selectedClass
    ) {
      setError("Please select a class.");
      return;
    }

    if (
      targetType === "student" &&
      (!selectedSection || !rollNo.trim())
    ) {
      setError("Please select section and enter roll number.");
      return;
    }

    try {
      setLoading(true);

      const payload = {
        target_type: targetType,
        scope: selectedSubject ? "single_subject" : "all_subjects",
        class_name: selectedClass || null,
        section_name:
          targetType === "school" ? null : selectedSection || null,
        roll_no: targetType === "student" ? rollNo.trim() : null,
        subject_name: selectedSubject || null,
        academic_year: academicYear || null,
        user_info: {
          role: "Headmaster",
        },
      };

      const response = await api.post(
        "/headmaster/academic-analytics",
        payload
      );

      setReport(response.data);
    } catch (err) {
      console.error("Academic Analytics API error:", err);

      setError(
        err.response?.data?.detail ||
          "Unable to generate academic analytics."
      );
    } finally {
      setLoading(false);
    }
  }, [
    targetType,
    selectedClass,
    selectedSection,
    rollNo,
    selectedSubject,
    academicYear,
  ]);

  const summary = report?.summary || {};

  const formatPercentage = (value) =>
    `${Number(value || 0).toFixed(2)}%`;

  const renderBars = (items, labelKey = "name") => {
    if (!items?.length) {
      return <p className="aa-empty">No chart data available.</p>;
    }

    return (
      <div className="aa-bars">
        {items.map((item, index) => {
          const value = Math.min(
            100,
            Math.max(0, Number(item.overall_average || 0))
          );

          return (
            <div
              className="aa-bar-row"
              key={`${item[labelKey]}-${index}`}
            >
              <div
                className="aa-bar-label"
                title={item[labelKey]}
              >
                {item[labelKey] || "Unspecified"}
              </div>

              <div className="aa-bar-track">
                <div
                  className="aa-bar-fill"
                  style={{ width: `${value}%` }}
                />
              </div>

              <strong>{formatPercentage(value)}</strong>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="academic-analytics">
      <div className="aa-heading">
        <div>
          <h2>
            <GraduationCap size={25} />
            Academic Analytics
          </h2>
          <p>
            Analyze school, class and individual student performance.
          </p>
        </div>
      </div>

      <div className="aa-view-tabs">
        {[
          { value: "school", label: "Whole School" },
          { value: "class", label: "Class / Section" },
          { value: "student", label: "Individual Student" },
        ].map((item) => (
          <button
            key={item.value}
            type="button"
            className={targetType === item.value ? "active" : ""}
            onClick={() => {
              setTargetType(item.value);
              setReport(null);
              setError("");
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="aa-filter-card">
        <div className="aa-filter-grid">
          {(targetType === "class" || targetType === "student") && (
            <div className="aa-field">
              <label>Class</label>
              <select
                value={selectedClass}
                onChange={(e) => handleClassChange(e.target.value)}
                disabled={classesLoading}
              >
                <option value="">
                  {classesLoading ? "Loading classes..." : "Select Class"}
                </option>
                {classNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(targetType === "class" || targetType === "student") && (
            <div className="aa-field">
              <label>Section</label>
              <select
                value={selectedSection}
                onChange={(e) => {
                  setSelectedSection(e.target.value);
                  setReport(null);
                }}
                disabled={!selectedClass}
              >
                <option value="">
                  {targetType === "class" ? "All Sections" : "Select Section"}
                </option>
                {sections.map((section) => (
                  <option key={section} value={section}>
                    {section}
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetType === "student" && (
            <div className="aa-field">
              <label>Roll Number</label>
              <input
                value={rollNo}
                onChange={(e) =>
                  setRollNo(e.target.value.replace(/\D/g, ""))
                }
                placeholder="Enter roll number"
              />
            </div>
          )}

          <div className="aa-field">
            <label>Subject</label>
            <select
              value={selectedSubject}
              onChange={(e) => {
                setSelectedSubject(e.target.value);
                setReport(null);
              }}
              disabled={
                targetType === "school" ||
                !selectedClass ||
                subjectsLoading
              }
            >
              <option value="">
                {subjectsLoading ? "Loading subjects..." : "All Subjects"}
              </option>
              {subjects.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </select>
          </div>

          <div className="aa-field">
            <label>Academic Year (Optional)</label>
            <input
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="e.g. 2026-2027"
            />
          </div>
        </div>

        <button
          type="button"
          className="aa-generate-btn"
          onClick={handleGenerate}
          disabled={loading}
        >
          {loading ? (
            <RefreshCw size={18} className="aa-spin" />
          ) : (
            <Search size={18} />
          )}
          {loading ? "Generating..." : "Generate Analytics"}
        </button>

        {error && <p className="aa-error">{error}</p>}
      </div>

      {!report && !loading && (
        <div className="aa-empty-panel">
          <BarChart3 size={42} />
          <h3>Academic Performance Overview</h3>
          <p>Select your filters and generate the report.</p>
        </div>
      )}

      {loading && (
        <div className="aa-empty-panel">
          Loading academic analytics...
        </div>
      )}

      {report && (
        <>
          {report.message && (
            <p className="aa-info">{report.message}</p>
          )}

          <div className="aa-kpi-grid">
            <div className="aa-kpi-card">
              <Users />
              <span>Students Analysed</span>
              <strong>{summary.students_analysed ?? 0}</strong>
            </div>

            <div className="aa-kpi-card">
              <BarChart3 />
              <span>Overall Average</span>
              <strong>{formatPercentage(summary.overall_average)}</strong>
            </div>

            <div className="aa-kpi-card aa-pass">
              <Award />
              <span>Pass Records</span>
              <strong>{summary.pass_count ?? 0}</strong>
              <small>{formatPercentage(summary.pass_percentage)}</small>
            </div>

            <div className="aa-kpi-card aa-fail">
              <AlertCircle />
              <span>Fail Records</span>
              <strong>{summary.fail_count ?? 0}</strong>
              <small>{formatPercentage(summary.fail_percentage)}</small>
            </div>
          </div>

          <div className="aa-chart-grid">
            <section className="aa-section">
              <h3>
                <Award size={20} />
                Pass / Fail Distribution
              </h3>
              <DonutChart
                pass={summary.pass_count}
                fail={summary.fail_count}
              />
            </section>

            <section className="aa-section">
              <h3>
                <TrendingUp size={20} />
                Assessment Performance Trend
              </h3>
              <AssessmentLineChart
                items={report.assessment_trend || []}
              />
            </section>
          </div>

          <section className="aa-section">
            <h3>
              <BookOpen size={20} />
              Subject-wise Performance
            </h3>
            {renderBars(report.subject_performance)}
          </section>

          {targetType === "school" && (
            <section className="aa-section">
              <h3>
                <GraduationCap size={20} />
                Class-wise Performance
              </h3>
              {renderBars(report.class_performance)}
            </section>
          )}

          {targetType === "class" && !selectedSection && (
            <section className="aa-section">
              <h3>Section-wise Performance</h3>
              {renderBars(report.section_performance)}
            </section>
          )}

          {report.assessment_trend?.length > 0 && (
            <section className="aa-section">
              <h3>
                <BarChart3 size={20} />
                Assessment Details
              </h3>

              <div className="aa-table-wrap">
                <table className="aa-table">
                  <thead>
                    <tr>
                      <th>Assessment</th>
                      <th>Subject</th>
                      <th>Average</th>
                      <th>Pass</th>
                      <th>Fail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.assessment_trend.map((item) => (
                      <tr key={item.assessment_id}>
                        <td>{item.assessment_title || "-"}</td>
                        <td>{item.subject || "-"}</td>
                        <td>{formatPercentage(item.overall_average)}</td>
                        <td>{item.pass_count ?? 0}</td>
                        <td>{item.fail_count ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {targetType !== "school" && (
            <section className="aa-section">
              <h3>
                <Users size={20} />
                Student Results
              </h3>

              {report.student_results?.length ? (
                <div className="aa-table-wrap">
                  <table className="aa-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Roll No</th>
                        <th>Average</th>
                        <th>Pass</th>
                        <th>Fail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.student_results.map((item) => (
                        <tr key={item.student_id}>
                          <td>{item.student_name || "-"}</td>
                          <td>{item.roll_no || "-"}</td>
                          <td>{formatPercentage(item.overall_average)}</td>
                          <td>{item.pass_count ?? 0}</td>
                          <td>{item.fail_count ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="aa-empty">No student results available.</p>
              )}
            </section>
          )}

          {targetType === "student" && (
            <section className="aa-section">
              <h3>Student Subject-wise Results</h3>
              {renderBars(report.student_subject_results)}
            </section>
          )}

          <section className="aa-section aa-ai-section">
            <h3>AI Academic Insights</h3>

            {report.ai_report?.message && (
              <p className="aa-info">{report.ai_report.message}</p>
            )}

            {[
              ["Trend", report.ai_report?.trend],
              ["Strengths", report.ai_report?.strengths],
              ["Weaknesses", report.ai_report?.weaknesses],
              ["Recommendations", report.ai_report?.recommendations],
            ].map(([heading, value]) => (
              <div className="aa-ai-item" key={heading}>
                <strong>{heading}</strong>
                <p>{value || "No insight available."}</p>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
