
"use client";

import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { SlidersHorizontal } from "lucide-react";

export default function TeachersSection({
  teachers = [],
  loaded = false,
  loading = false,
  error = "",
  fetchTeachers,
  fetchSubjects,
  fetchTeacherFilters,
  onStatusChange,
  total = 0,
  page = 1,
  pageSize = 20,
  onPageChange,
  onFiltersChange,
}) {
  const [teacherType, setTeacherType] = useState("all");
  const [selectedSubject, setSelectedSubject] = useState("");

  const [subjects, setSubjects] = useState([]);
  const [subjectsLoaded, setSubjectsLoaded] = useState(false);
  const [subjectsLoading, setSubjectsLoading] = useState(false);

  const [teacherTypes, setTeacherTypes] = useState([]);
  const [optionsError, setOptionsError] = useState("");

  const [filteredTeachers, setFilteredTeachers] = useState(teachers);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [filterLoading, setFilterLoading] = useState(false);
  const [filterError, setFilterError] = useState("");

  // ==========================================
  // SYNC INITIAL TEACHERS FROM PAGE
  // ==========================================
  useEffect(() => {
    setFilteredTeachers(teachers);
  }, [teachers, teacherType, selectedSubject]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      onFiltersChange?.({
        teacher_type: teacherType,
        subject: selectedSubject,
        status: statusFilter,
        search: searchText.trim(),
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [teacherType, selectedSubject, statusFilter, searchText, onFiltersChange]);

  // ==========================================
  // LOAD TEACHER FILTER OPTIONS
  // ==========================================
  useEffect(() => {
    const controller = new AbortController();

    const loadTeacherTypes = async () => {
      try {
        setOptionsError("");

        const data = await fetchTeacherFilters(
          controller.signal
        );

        if (!controller.signal.aborted) {
          setTeacherTypes(
            Array.isArray(data) ? data : []
          );
        }
      } catch (error) {
        if (
          controller.signal.aborted ||
          axios.isCancel(error)
        ) {
          return;
        }

        console.error("Teacher Filters API Error:", error);

        setOptionsError(
          error.response?.data?.detail ||
            error.message ||
            "Unable to load teacher filter options."
        );
      }
    };

    loadTeacherTypes();

    return () => {
      controller.abort();
    };
  }, [fetchTeacherFilters]);

  // ==========================================
  // LOAD SUBJECTS ONLY WHEN SUBJECT FILTER
  // IS SELECTED
  // ==========================================
  useEffect(() => {
    if (teacherType !== "subject" || subjectsLoaded) {
      return;
    }

    const controller = new AbortController();

    const loadSubjects = async () => {
      try {
        setSubjectsLoading(true);
        setFilterError("");

        const data = await fetchSubjects(
          controller.signal
        );

        if (controller.signal.aborted) return;

        const subjectNames = data
          .map((item) =>
            typeof item === "string"
              ? item
              : item?.subject_name
          )
          .filter(Boolean);

        setSubjects(subjectNames);
        setSubjectsLoaded(true);
      } catch (error) {
        if (
          controller.signal.aborted ||
          axios.isCancel(error)
        ) {
          return;
        }

        console.error("Teacher Subjects API Error:", error);

        setFilterError(
          error.response?.data?.detail ||
            error.message ||
            "Unable to load subjects."
        );
      } finally {
        if (!controller.signal.aborted) {
          setSubjectsLoading(false);
        }
      }
    };

    loadSubjects();

    return () => {
      controller.abort();
    };
  }, [teacherType, subjectsLoaded, fetchSubjects]);

  // ==========================================
  // SUBJECT DROPDOWN OPTIONS
  // ==========================================
  const subjectOptions = useMemo(
    () =>
      [...new Set(subjects)].sort((a, b) =>
        a.localeCompare(b)
      ),
    [subjects]
  );

  // ==========================================
  // READ TEACHER ASSIGNMENTS
  // ==========================================
  const getAssignments = (teacher) => {
    let assignments = teacher.assignments || [];

    if (typeof assignments === "string") {
      try {
        assignments = JSON.parse(assignments);
      } catch {
        assignments = [];
      }
    }

    return Array.isArray(assignments) ? assignments : [];
  };

  // ==========================================
  // GROUP ASSIGNMENTS BY CLASS AND SECTION
  // ==========================================
  const getGroupedAssignments = (teacher) => {
    const assignments = getAssignments(teacher);
    const groups = new Map();

    assignments.forEach((item) => {
      const key = `${item.class_id ?? ""}-${item.class_name ?? ""}-${item.section ?? ""}`;

      if (!groups.has(key)) {
        groups.set(key, {
          className:
            item.class_name ||
            (item.class_id
              ? `Class ${item.class_id}`
              : "Class -"),
          section: item.section || "",
          subjects: new Set(),
          isClassTeacher: false,
        });
      }

      const group = groups.get(key);

      if (item.subject_name) {
        group.subjects.add(item.subject_name.trim());
      }

      if (item.is_class_teacher) {
        group.isClassTeacher = true;
      }
    });

    return Array.from(groups.values()).map((group) => ({
      ...group,
      subjects: Array.from(group.subjects),
    }));
  };

  const displayedTeachers = filteredTeachers;

  // ==========================================
  // TEACHER TYPE CHANGE
  // ==========================================
  const handleTeacherTypeChange = (event) => {
    setTeacherType(event.target.value);
    setSelectedSubject("");
    setFilterError("");
  };

  // ==========================================
  // RESET FILTERS
  // ==========================================
  const handleReset = () => {
    setTeacherType("all");
    setSelectedSubject("");
    setSearchText("");
    setStatusFilter("all");
    setFilterError("");
  };

  // ==========================================
  // UI
  // ==========================================
  return (
    <main className="teachers-page">
      <header className="teachers-header">
        <div>
          <p className="teachers-eyebrow">TEACHER DIRECTORY</p>
          <h1>Teachers</h1>
          <p className="teachers-subtitle">Explore teacher profiles, assignments, and status.</p>
        </div>
        <div className="teachers-heading-count" aria-label="Total teachers">
          <strong>{loading || filterLoading ? "..." : total}</strong>
          <small>teachers</small>
        </div>
      </header>

      {/* SEARCH AND FILTERS */}
      <section className={`teachers-toolbar ${teacherType === "subject" ? "has-subject-filter" : ""}`} aria-label="Teacher filters">
        <div className="teacher-filter-group teacher-search-group">
          <label htmlFor="teacher-search">
            Search
          </label>

          <input
            id="teacher-search"
            type="search"
            placeholder="Search name, class, section, subject, phone..."
            value={searchText}
            onChange={(event) =>
              setSearchText(event.target.value)
            }
          />
        </div>

        <div className="teacher-filter-group teacher-type-group">
          <label htmlFor="teacher-type-filter">
            Teacher Type
          </label>

          <select
            id="teacher-type-filter"
            value={teacherType}
            onChange={handleTeacherTypeChange}
          >
            {teacherTypes.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </div>

        {teacherType === "subject" && (
          <div className="teacher-filter-group teacher-subject-group">
            <label htmlFor="teacher-subject-filter">
              Subject
            </label>

            <select
              id="teacher-subject-filter"
              value={selectedSubject}
              disabled={subjectsLoading}
              onChange={(event) =>
                setSelectedSubject(event.target.value)
              }
            >
              <option value="">
                {subjectsLoading
                  ? "Loading subjects..."
                  : "All Subjects"}
              </option>

              {subjectOptions.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="teacher-filter-group teacher-status-group">
          <label htmlFor="teacher-status-filter">Status</label>
          <select id="teacher-status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {(teacherType !== "all" ||
          selectedSubject ||
          searchText ||
          statusFilter !== "all") && (
          <button
            type="button"
            className="teacher-reset-btn"
            onClick={handleReset}
          >
             Clear filters
          </button>
        )}
      </section>

      {/* FILTER OPTION ERROR */}
      {optionsError && (
        <p className="teacher-filter-error" role="alert">
          {optionsError}
        </p>
      )}

      {/* INITIAL TEACHER API ERROR */}
      {error && (
        <p className="teacher-filter-error" role="alert">
          {error}
        </p>
      )}

      {/* FILTER API ERROR */}
      {filterError && (
        <p className="teacher-filter-error" role="alert">
          {filterError}
        </p>
      )}

      {/* TEACHERS TABLE */}
      <section className="teachers-table-panel" aria-label="Teachers list">
        <div className="teachers-table-heading">
          <div>
            <div className="teachers-section-title">
              <SlidersHorizontal size={17} aria-hidden="true" />
              <h2>Teacher directory</h2>
            </div>
            <p>Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} teachers</p>
          </div>
        </div>
        <div className="table-scroll-wrapper">
          <table className="teachers-table">
          <thead>
            <tr>
              <th>Teacher ID</th>
              <th>Teacher Name</th>
              <th>Role</th>
              <th>Assigned Classes & Subjects</th>
              <th>Phone Number</th>
              <th>Status</th>
            </tr>
          </thead>

          <tbody>
            {loading || filterLoading ? (
              <tr>
                <td colSpan={6}>
                  Loading teachers...
                </td>
              </tr>
            ) : error && teacherType === "all" ? (
              <tr>
                <td colSpan={6}>
                  Unable to load teachers.
                </td>
              </tr>
            ) : displayedTeachers.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  No teachers found
                </td>
              </tr>
            ) : (
              displayedTeachers.map((teacher) => {
                const assignments =
                  getGroupedAssignments(teacher);

                return (
                  <tr key={teacher.teacher_id}>
                    <td>{teacher.teacher_id ?? "-"}</td>

                    <td className="teacher-name-cell">
                      {teacher.full_name || "-"}
                    </td>

                    <td>{teacher.role || "-"}</td>

                    <td>
                      {assignments.length > 0 ? (
                        <div className="teacher-assignment-list">
                          {assignments.map((item, index) => (
                            <div
                              className="teacher-assignment-line"
                              key={`${teacher.teacher_id}-${item.className}-${item.section}-${index}`}
                            >
                              <strong>{item.className}</strong>

                              {item.section && (
                                <span>
                                  {" "}
                                  - Section {item.section}
                                </span>
                              )}

                              {item.subjects.length > 0 && (
                                <span className="teacher-subjects">
                                  {" : "}
                                  {item.subjects.join(", ")}
                                </span>
                              )}

                              {item.isClassTeacher && (
                                <span className="class-teacher-label">
                                  {" "}(Class Teacher)
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="no-assignment">
                          No assignments
                        </span>
                      )}
                    </td>

                    <td className="teacher-phone-cell">
                      {teacher.phone || "-"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`teacher-status-button ${String(teacher.status).toLowerCase() === "active" ? "active" : "inactive"}`}
                        onClick={() => onStatusChange?.(teacher)}
                      >
                        {teacher.status || "Inactive"}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          </table>
        </div>
        <div className="teachers-mobile-cards">
          {loading || filterLoading ? (
            <p className="teacher-mobile-empty">Loading teachers...</p>
          ) : error && teacherType === "all" ? (
            <p className="teacher-mobile-empty">Unable to load teachers.</p>
          ) : displayedTeachers.length === 0 ? (
            <p className="teacher-mobile-empty">No teachers found</p>
          ) : displayedTeachers.map((teacher) => {
            const assignments = getGroupedAssignments(teacher);
            return (
              <article className="teacher-mobile-card" key={teacher.teacher_id}>
                <div className="teacher-mobile-card-header">
                  <div>
                    <h3>{teacher.full_name || "-"}</h3>
                    <span>ID: {teacher.teacher_id ?? "-"}</span>
                  </div>
                  <button
                    type="button"
                    className={`teacher-status-button ${String(teacher.status).toLowerCase() === "active" ? "active" : "inactive"}`}
                    onClick={() => onStatusChange?.(teacher)}
                  >
                    {teacher.status || "Inactive"}
                  </button>
                </div>
                <div className="teacher-mobile-details">
                  <div>
                    <small>Role</small>
                    <span>{teacher.role || "-"}</span>
                  </div>
                  <div>
                    <small>Phone Number</small>
                    <span>{teacher.phone || "-"}</span>
                  </div>
                  <div>
                    <small>Assigned Classes &amp; Subjects</small>
                    {assignments.length ? assignments.map((item, index) => (
                      <p key={`${teacher.teacher_id}-${index}`}>
                        <strong>{item.className}</strong>
                        {item.section && ` - Section ${item.section}`}
                        {item.subjects.length > 0 && ` : ${item.subjects.join(", ")}`}
                        {item.isClassTeacher && " (Class Teacher)"}
                      </p>
                    )) : <span>No assignments</span>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      <div className="teachers-pagination" aria-label="Teacher pagination">
        <span>Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
        <div className="teachers-pagination-controls">
          <button type="button" onClick={() => onPageChange?.(page - 1)} disabled={page <= 1}>Previous</button>
          <strong>Page {page} of {Math.max(1, Math.ceil(total / pageSize))}</strong>
          <button type="button" onClick={() => onPageChange?.(page + 1)} disabled={page >= Math.max(1, Math.ceil(total / pageSize))}>Next</button>
        </div>
      </div>
      </section>
    </main>
  );
}
