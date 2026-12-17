"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, GraduationCap, Users, BookOpen } from "lucide-react";
import api from "@/services/api";
import styles from "./StudentResultsTab.module.css";

export default function StudentResultsTab({ teacherMaster = [] }) {
  const [teacherId, setTeacherId] = useState("");
  const [teacherSearch, setTeacherSearch] = useState("");
  const [showTeacherOptions, setShowTeacherOptions] = useState(false);
  const [classId, setClassId] = useState("");
  const [section, setSection] = useState("");
  const [subject, setSubject] = useState("");
  const [examType, setExamType] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);

  const [options, setOptions] = useState({ exam_types: [], assessments: [] });
  const [report, setReport] = useState(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState("");

  const filteredTeacherMaster = useMemo(() => {
    const search = teacherSearch.trim().toLowerCase();
    if (!search) return teacherMaster;

    return teacherMaster.filter((teacher) =>
      String(teacher.full_name || "").toLowerCase().includes(search) ||
      String(teacher.teacher_id || "").includes(search)
    );
  }, [teacherMaster, teacherSearch]);

  const assignments = useMemo(() => {
    const teacher = teacherMaster.find(
      (item) => String(item.teacher_id) === String(teacherId)
    );
    return (teacher?.assignments || []).filter(
      (item) => item.is_active === true
    );
  }, [teacherMaster, teacherId]);

  const classOptions = useMemo(() => {
    const unique = new Map();
    assignments.forEach((item) => {
      if (item.class_id != null) {
        unique.set(String(item.class_id), {
          id: String(item.class_id),
          label: item.class_name || `Class ${item.class_id}`,
        });
      }
    });
    return [...unique.values()];
  }, [assignments]);

  const sectionOptions = useMemo(() => {
    return [...new Set(
      assignments
        .filter((item) => String(item.class_id) === String(classId))
        .flatMap((item) => String(item.section || "").split(",").map((name) => name.trim()))
        .filter(Boolean)
    )].sort();
  }, [assignments, classId]);

  const subjectOptions = useMemo(() => {
    return [...new Set(
      assignments
        .filter(
          (item) =>
            String(item.class_id) === String(classId) &&
            String(item.section) === String(section)
        )
        .map((item) => item.subject_name || item.subject)
        .filter(Boolean)
    )].sort();
  }, [assignments, classId, section]);

  useEffect(() => {
    setClassId("");
    setSection("");
    setSubject("");
    setExamType("");
    setSelectedIds([]);
    setOptions({ exam_types: [], assessments: [] });
    setReport(null);
    setError("");
  }, [teacherId]);

  useEffect(() => {
    setSection("");
    setSubject("");
    setExamType("");
    setSelectedIds([]);
    setOptions({ exam_types: [], assessments: [] });
    setReport(null);
  }, [classId]);

  useEffect(() => {
    setSubject("");
    setExamType("");
    setSelectedIds([]);
    setOptions({ exam_types: [], assessments: [] });
    setReport(null);
  }, [section]);

  useEffect(() => {
    setExamType("");
    setSelectedIds([]);
    setOptions({ exam_types: [], assessments: [] });
    setReport(null);
  }, [subject]);

  useEffect(() => {
    if (!teacherId || !classId || !section || !subject) return;

    let cancelled = false;
    const load = async () => {
      try {
        setLoadingOptions(true);
        setError("");
        const response = await api.get(
          "/headmaster/student-results/options",
          {
            params: {
              teacher_id: teacherId,
              class_id: classId,
              section,
              subject,
            },
          }
        );
        if (!cancelled) {
          setOptions(response.data || { exam_types: [], assessments: [] });
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            Array.isArray(err.response?.data?.detail) ? err.response.data.detail.map((item) => item.msg || JSON.stringify(item)).join(", ") : typeof err.response?.data?.detail === "string" ? err.response.data.detail : "Unable to load assessments."
          );
          setOptions({ exam_types: [], assessments: [] });
        }
      } finally {
        if (!cancelled) setLoadingOptions(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [teacherId, classId, section, subject]);

  const filteredAssessments = useMemo(
    () => options.assessments.filter((item) => item.exam_type === examType),
    [options.assessments, examType]
  );

  const toggleAssessment = (id) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= 5) {
        setError("Select a maximum of 5 assessments.");
        return current;
      }
      setError("");
      return [...current, id];
    });
    setReport(null);
  };

  const generateReport = async () => {
    if (selectedIds.length < 2 || selectedIds.length > 5) {
      setError("Please select between 2 and 5 assessments.");
      return;
    }

    try {
      setLoadingReport(true);
      setError("");
      setReport(null);

      const params = new URLSearchParams({
        teacher_id: teacherId,
        class_id: classId,
        section,
        subject,
        exam_type: examType,
      });
      selectedIds.forEach((id) => params.append("assessment_ids", id));

      const response = await api.get(
        `/headmaster/student-results?${params.toString()}`
      );
      setReport(response.data);
    } catch (err) {
      setError(Array.isArray(err.response?.data?.detail) ? err.response.data.detail.map((item) => item.msg || JSON.stringify(item)).join(", ") : typeof err.response?.data?.detail === "string" ? err.response.data.detail : "Unable to generate student results.");
    } finally {
      setLoadingReport(false);
    }
  };

  const exportCsv = () => {
    if (!report) return;
    const headers = [
      "Student ID",
      "Roll No",
      "Student Name",
      ...report.assessments.flatMap((item) => [
        `${item.title} Marks`,
        `${item.title} Percentage`,
      ]),
      "Trend",
      "Trend Delta (pp)",
    ];

    const rows = report.students.map((student) => [
      student.student_id,
      student.roll_no ?? "",
      student.student_name ?? "",
      ...student.results.flatMap((result) => {
        if (result.status !== "Present") return [result.status, ""];
        return [
          `${result.marks}/${report.assessments.find(
            (item) => item.assessment_id === result.assessment_id
          )?.max_marks ?? ""}`,
          result.percentage == null ? "" : `${result.percentage.toFixed(2)}%`,
        ];
      }),
      student.trend.status,
      student.trend.delta == null ? "" : student.trend.delta,
    ]);

    const escape = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [headers, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `student-results-${classId}-${section}-${subject}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className={styles.wrapper}>
      <div className={styles.heading}>
        <div>
          <h2><GraduationCap size={22} /> Student Results</h2>
          <p>Compare student marks across assessments and view improvement trends.</p>
        </div>
      </div>

      <div className={styles.filters}>
                <label>
          <span><Users size={16} /> Teacher</span>
          <div className={styles.teacherPicker}>
            <input
              type="search"
              className={styles.teacherSearch}
              placeholder="Search teacher..."
              value={teacherSearch}
              onFocus={() => setShowTeacherOptions(true)}
              onChange={(e) => {
                setTeacherSearch(e.target.value);
                setTeacherId("");
                setShowTeacherOptions(true);
              }}
              onBlur={() => {
                setTimeout(() => setShowTeacherOptions(false), 150);
              }}
            />

            {showTeacherOptions && (
              <div className={styles.teacherDropdown}>
                {filteredTeacherMaster.length > 0 ? (
                  filteredTeacherMaster.map((teacher) => (
                    <button
                      type="button"
                      key={teacher.teacher_id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setTeacherId(String(teacher.teacher_id));
                        setTeacherSearch(teacher.full_name || "");
                        setShowTeacherOptions(false);
                      }}
                    >
                      {teacher.full_name}
                    </button>
                  ))
                ) : (
                  <p>No matching teachers found.</p>
                )}
              </div>
            )}
          </div>
        </label>

        <label>
          <span><GraduationCap size={16} /> Class</span>
          <select value={classId} onChange={(e) => setClassId(e.target.value)} disabled={!teacherId}>
            <option value="">Select Class</option>
            {classOptions.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>

        <label>
          <span>Section</span>
          <select value={section} onChange={(e) => setSection(e.target.value)} disabled={!classId}>
            <option value="">Select Section</option>
            {sectionOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>

        <label>
          <span><BookOpen size={16} /> Subject</span>
          <select value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!section}>
            <option value="">Select Subject</option>
            {subjectOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>

        <label>
          <span>Exam Type</span>
          <select value={examType} onChange={(e) => {
            setExamType(e.target.value);
            setSelectedIds([]);
            setReport(null);
          }} disabled={!subject || loadingOptions}>
            <option value="">{loadingOptions ? "Loading..." : "Select Exam Type"}</option>
            {options.exam_types.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>

      {examType && (
        <div className={styles.assessmentBox}>
          <h3>Select Assessments (2–5)</h3>
          <div className={styles.assessmentList}>
            {filteredAssessments.map((item) => (
              <label key={item.assessment_id} className={styles.assessmentOption}>
                <input
                  type="checkbox"
                  checked={selectedIds.includes(item.assessment_id)}
                  onChange={() => toggleAssessment(item.assessment_id)}
                />
                <span>
                  <strong>{item.title}</strong>
                  <small>
                    {item.assessment_date || "Date not set"} · Max: {item.max_marks ?? "—"}
                  </small>
                </span>
              </label>
            ))}
            {filteredAssessments.length === 0 && <p>No assessments found for this exam type.</p>}
          </div>
          <p className={styles.hint}>{selectedIds.length} of 5 selected. Select at least 2.</p>
          <button
            type="button"
            className={styles.generate}
            onClick={generateReport}
            disabled={loadingReport || selectedIds.length < 2}
          >
            {loadingReport ? "Generating..." : "Generate Student Results"}
          </button>
        </div>
      )}

      {error && <p className={styles.error}>{error}</p>}

      {report && (
        <div className={styles.report}>
          <div className={styles.reportHeader}>
            <h3>Consolidated Student Results</h3>
            <button type="button" onClick={exportCsv} className={styles.export}>
              <FileSpreadsheet size={17} /> Export Excel (CSV)
            </button>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Roll No</th>
                  <th>Student Name</th>
                  {report.assessments.map((item) => (
                    <th key={item.assessment_id}>
                      {item.title}
                      <small>Max: {item.max_marks ?? "—"}</small>
                    </th>
                  ))}
                  <th>Trend</th>
                </tr>
              </thead>
              <tbody>
                {report.students.map((student) => (
                  <tr key={student.student_id}>
                    <td>{student.roll_no || "—"}</td>
                    <td>{student.student_name || "—"}</td>
                    {student.results.map((result) => (
                      <td key={result.assessment_id}>
                        {result.status === "Present"
                          ? `${result.marks}/${report.assessments.find((item) => item.assessment_id === result.assessment_id)?.max_marks ?? "—"} (${result.percentage?.toFixed(2) ?? "—"}%)`
                          : result.status}
                      </td>
                    ))}
                    <td>
                      <strong className={
                        student.trend.status === "Improved" ? styles.improved :
                        student.trend.status === "Declined" ? styles.declined : ""
                      }>
                        {student.trend.delta == null
                          ? student.trend.status
                          : `${student.trend.delta > 0 ? "↑ +" : student.trend.delta < 0 ? "↓ " : ""}${student.trend.delta.toFixed(2)} pp · ${student.trend.status}`}
                      </strong>
                    </td>
                  </tr>
                ))}
                {report.students.length === 0 && (
                  <tr><td colSpan={report.assessments.length + 3}>No active students found for this class and section.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}



