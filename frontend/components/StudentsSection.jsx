"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import api from "@/services/api";
import StudentProfileDrawer from "@/components/StudentProfileDrawer";
import styles from "./StudentsSection.module.css";

function getStudentName(student) {
  return String(student?.full_name || "").trim();
}

function getInitials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function getErrorMessage(error) {
  return (
    error?.response?.data?.detail ||
    error?.message ||
    "Academic data could not be loaded."
  );
}

export default function StudentsSection({ students = [], loaded = false }) {
  const [classMaster, setClassMaster] = useState([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesError, setClassesError] = useState("");
  const [classAnalytics, setClassAnalytics] = useState({});
  const [analyticsRetry, setAnalyticsRetry] = useState(0);
  const [searchValue, setSearchValue] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);

  const activeStudents = useMemo(
    () =>
      students.filter(
        (student) =>
          String(student?.record_status || "").toLowerCase() === "active" &&
          student?.is_active === true,
      ),
    [students],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadClasses() {
      setClassesLoading(true);
      setClassesError("");
      try {
        const response = await api.get("/students/classes");
        if (!cancelled) {
          setClassMaster(Array.isArray(response.data) ? response.data : []);
        }
      } catch (error) {
        if (!cancelled) {
          setClassesError(getErrorMessage(error));
          setClassMaster([]);
        }
      } finally {
        if (!cancelled) setClassesLoading(false);
      }
    }

    loadClasses();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(searchValue.trim().toLowerCase()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [searchValue]);

  const classIds = useMemo(
    () => [
      ...new Set(
        activeStudents
          .map((student) => student.class_id)
          .filter((classId) => classId !== null && classId !== undefined)
          .map(String),
      ),
    ],
    [activeStudents],
  );
  const currentClassAnalytics = useMemo(
    () =>
      Object.fromEntries(
        classIds.map((classId) => [
          classId,
          classAnalytics[classId] || { status: "loading" },
        ]),
      ),
    [classAnalytics, classIds],
  );

  useEffect(() => {
    if (!loaded) return undefined;

    if (classIds.length === 0) {
      return undefined;
    }

    let cancelled = false;

    async function loadClassAnalytics() {
      const results = await Promise.all(
        classIds.map(async (classId) => {
          try {
            const response = await api.get("/students/reports/consolidated", {
              params: {
                view: "CLASS",
                output_format: "MATRIX",
                class_id: classId,
              },
            });
            const rows = Array.isArray(response.data?.results)
              ? response.data.results
              : [];
            const byStudent = Object.fromEntries(
              rows.map((row) => [String(row.student_id), row]),
            );
            const scoredRows = rows.filter(
              (row) =>
                row.percentage !== null &&
                row.percentage !== undefined &&
                Number.isFinite(Number(row.percentage)),
            );
            const average =
              scoredRows.length > 0
                ? scoredRows.reduce(
                    (total, row) => total + Number(row.percentage),
                    0,
                  ) / scoredRows.length
                : null;

            return [
              classId,
              {
                status: "loaded",
                byStudent,
                average,
                studentCount: rows.length,
              },
            ];
          } catch (error) {
            return [
              classId,
              { status: "error", message: getErrorMessage(error) },
            ];
          }
        }),
      );

      if (!cancelled) setClassAnalytics(Object.fromEntries(results));
    }

    loadClassAnalytics();
    return () => {
      cancelled = true;
    };
  }, [analyticsRetry, classIds, loaded]);

  const classOptions = useMemo(() => {
    const byId = new Map();

    classMaster.forEach((item) => {
      if (
        item.class_id === null ||
        item.class_id === undefined ||
        !String(item.class_name || "").trim()
      ) {
        return;
      }
      const key = String(item.class_id);
      if (!byId.has(key)) {
        byId.set(key, {
          id: key,
          name: String(item.class_name).trim(),
        });
      }
    });

    return [...byId.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }) ||
      a.id.localeCompare(b.id, undefined, { numeric: true }),
    );
  }, [classMaster]);

  const sectionOptions = useMemo(() => {
    return [
      ...new Set(
        classMaster
          .filter(
            (item) =>
              !selectedClass || String(item.class_id) === selectedClass,
          )
          .map((item) => String(item.section_name || "").trim())
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [classMaster, selectedClass]);

  const filteredStudents = useMemo(() => {
    return activeStudents.filter((student) => {
      const searchFields = [
        student.full_name,
        student.admission_no,
        student.roll_no,
      ];
      const matchesSearch =
        !debouncedSearch ||
        searchFields.some((value) =>
          String(value || "").toLowerCase().includes(debouncedSearch),
        );
      const matchesClass =
        !selectedClass || String(student.class_id) === selectedClass;
      const matchesSection =
        !selectedSection ||
        String(student.section_name || "").trim() === selectedSection;
      return matchesSearch && matchesClass && matchesSection;
    });
  }, [activeStudents, debouncedSearch, selectedClass, selectedSection]);

  const hasActiveFilters =
    Boolean(searchValue) ||
    Boolean(selectedClass) ||
    Boolean(selectedSection);
  const analyticsErrors = Object.values(currentClassAnalytics).filter(
    (item) => item.status === "error",
  );

  function clearFilters() {
    setSearchValue("");
    setDebouncedSearch("");
    setSelectedClass("");
    setSelectedSection("");
  }

  function openProfile(student) {
    setSelectedStudent(student);
  }

  function renderStudentRow(student) {
    const name = getStudentName(student) || "Unnamed student";

    return (
      <tr
        key={student.student_id}
        className={styles.studentRow}
        onClick={() => openProfile(student)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openProfile(student);
          }
        }}
        tabIndex={0}
        aria-label={`Open ${name} profile`}
      >
        <td>{student.admission_no || "—"}</td>
        <td>
          <button
            type="button"
            className={styles.studentIdentity}
            onClick={(event) => {
              event.stopPropagation();
              openProfile(student);
            }}
          >
            <span className={styles.avatar}>{getInitials(name) || <UserRound size={17} />}</span>
            <span className={styles.studentName}>{name}</span>
          </button>
        </td>
        <td>{student.roll_no || "—"}</td>
        <td>{student.class_name || "—"}</td>
        <td>{student.section_name || "—"}</td>
        <td>
          {student.parent_name || "—"}
        </td>
        <td>
          {student.parent_phone || "—"}
        </td>
        <td>
          <button
            type="button"
            className={styles.profileButton}
            onClick={(event) => {
              event.stopPropagation();
              openProfile(student);
            }}
          >
            Profile <ArrowUpRight size={14} />
          </button>
        </td>
      </tr>
    );
  }

  function renderStudentCard(student) {
    const name = getStudentName(student) || "Unnamed student";

    return (
      <article
        className={styles.studentCard}
        key={student.student_id}
        onClick={() => openProfile(student)}
      >
        <div className={styles.cardIdentity}>
          <span className={styles.avatar}>{getInitials(name) || <UserRound size={17} />}</span>
          <div className={styles.cardNameBlock}>
            <h3>{name}</h3>
            <span>Admission {student.admission_no || "—"}</span>
          </div>
          <ArrowUpRight className={styles.cardArrow} size={16} />
        </div>
        <div className={styles.cardDetails}>
          <span><small>Class</small>{student.class_name || "—"}</span>
          <span><small>Section</small>{student.section_name || "—"}</span>
          <span><small>Roll number</small>{student.roll_no || "—"}</span>
          <span><small>Parent / guardian</small>{student.parent_name || "—"}</span>
          <span><small>Parent phone</small>{student.parent_phone || "—"}</span>
        </div>
        <button
          type="button"
          className={styles.mobileProfileButton}
          onClick={(event) => {
            event.stopPropagation();
            openProfile(student);
          }}
        >
          View profile <ArrowUpRight size={14} />
        </button>
      </article>
    );
  }

  if (!loaded) {
    return (
      <main className={styles.page}>
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>STUDENT DIRECTORY</p>
            <h1>Students</h1>
            <p className={styles.subtitle}>
              Explore student profiles, academic performance and individual
              progress.
            </p>
          </div>
        </header>
        <div className={styles.loadingPanel} role="status">
          <span className={styles.spinner} />
          <span>Loading active student records…</span>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>STUDENT DIRECTORY</p>
          <h1>Students</h1>
          <p className={styles.subtitle}>
            Explore student profiles, academic performance and individual
            progress.
          </p>
        </div>
        <div className={styles.studentCount}>
          <span>{filteredStudents.length}</span>
          <small>{filteredStudents.length === 1 ? "student" : "students"}</small>
        </div>
      </header>

      <section className={styles.filterPanel} aria-label="Student filters">
        <div className={styles.searchField}>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder="Search name, admission no. or roll no."
            aria-label="Search by student name, admission number or roll number"
          />
          {searchValue && (
            <button
              type="button"
              className={styles.clearSearch}
              onClick={() => setSearchValue("")}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>

        <div className={styles.filterControl}>
          <label htmlFor="students-class">Class</label>
          <select
            id="students-class"
            value={selectedClass}
            onChange={(event) => {
              setSelectedClass(event.target.value);
              setSelectedSection("");
            }}
          >
            <option value="">
              {classesLoading ? "Loading classes…" : "All classes"}
            </option>
            {classOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterControl}>
          <label htmlFor="students-section">Section</label>
          <select
            id="students-section"
            value={selectedSection}
            disabled={sectionOptions.length === 0}
            onChange={(event) => setSelectedSection(event.target.value)}
          >
            <option value="">All sections</option>
            {sectionOptions.map((section) => (
              <option key={section} value={section}>
                {section}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className={styles.clearFilters}
          onClick={clearFilters}
          disabled={!hasActiveFilters}
        >
          <RefreshCw size={15} />
          Clear filters
        </button>
      </section>

      {(classesError || analyticsErrors.length > 0) && (
        <div className={styles.notice} role="status">
          <AlertCircle size={17} />
          <span>
            {classesError
              ? "Class options could not be loaded. Available student records remain visible."
              : "Some profile class comparisons are unavailable. Student records remain visible."}
          </span>
          {analyticsErrors.length > 0 && (
            <button
              type="button"
              onClick={() => setAnalyticsRetry((value) => value + 1)}
            >
              <RefreshCw size={14} /> Retry
            </button>
          )}
        </div>
      )}

      <section className={styles.tablePanel} aria-label="Students list">
        <div className={styles.tableHeading}>
          <div>
            <div className={styles.sectionTitle}>
              <SlidersHorizontal size={17} />
              <h2>Student directory</h2>
            </div>
            <p>
              {filteredStudents.length} of {activeStudents.length} active
              students
            </p>
          </div>
        </div>

        <div className={styles.desktopTable}>
          <div className={styles.tableScroller}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Admission no.</th>
                  <th>Student name</th>
                  <th>Roll no.</th>
                  <th>Class</th>
                  <th>Section</th>
                  <th>Parent / guardian</th>
                  <th>Parent phone</th>
                  <th><span className={styles.srOnly}>Profile action</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map(renderStudentRow)}
                {filteredStudents.length === 0 && (
                  <tr>
                    <td colSpan={8}>
                      <div className={styles.emptyState}>
                        <div className={styles.emptyIcon}>
                          <UserRound size={20} />
                        </div>
                        <strong>
                          {activeStudents.length === 0
                            ? "No active students found"
                            : "No students match these filters"}
                        </strong>
                        <span>
                          {hasActiveFilters
                            ? "Try adjusting your search or clearing the filters."
                            : "Active student records will appear here when available."}
                        </span>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className={styles.mobileCards}>
          {filteredStudents.map(renderStudentCard)}
          {filteredStudents.length === 0 && (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon}>
                <UserRound size={20} />
              </div>
              <strong>
                {activeStudents.length === 0
                  ? "No active students found"
                  : "No students match these filters"}
              </strong>
              <span>
                {hasActiveFilters
                  ? "Try adjusting your search or clearing the filters."
                  : "Active student records will appear here when available."}
              </span>
            </div>
          )}
        </div>
      </section>

      {selectedStudent && (
        <StudentProfileDrawer
          student={selectedStudent}
          classAnalytics={currentClassAnalytics[String(selectedStudent.class_id)]}
          onClose={() => setSelectedStudent(null)}
        />
      )}
    </main>
  );
}
