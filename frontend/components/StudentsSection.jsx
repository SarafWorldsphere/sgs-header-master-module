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
import { getCached } from "@/services/api";
import StudentProfileDrawer from "@/components/StudentProfileDrawer";
import styles from "./StudentsSection.module.css";

function getErrorMessage(error) {
  const detail = error?.response?.data?.detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => item?.msg).filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && typeof detail.msg === "string") return detail.msg;
  return error?.message || "Academic data could not be loaded.";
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

export default function StudentsSection({
  students = [],
  searchText = "",
  loaded = false,
  error = "",
  onStatusChange,
  total = 0,
  page = 1,
  pageSize = 20,
  onPageChange,
  onFiltersChange,
}) {
  const [classMaster, setClassMaster] = useState([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesError, setClassesError] = useState("");
  const [classesRetry, setClassesRetry] = useState(0);
  const [searchValue, setSearchValue] = useState(searchText);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");

  const statusStudents = students;

  useEffect(() => {
    let cancelled = false;

    async function loadClasses() {
      setClassesLoading(true);
      setClassesError("");

      try {
        const response = await getCached("/students/classes");
        if (!cancelled) {
          setClassMaster(Array.isArray(response.data) ? response.data : []);
        }
      } catch (requestError) {
        if (!cancelled) {
          setClassesError(getErrorMessage(requestError));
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
  }, [classesRetry]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(searchValue.trim().toLowerCase()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [searchValue]);

  useEffect(() => {
    onFiltersChange?.({
      status: statusFilter,
      search: debouncedSearch,
      class_id: selectedClass || "",
      section: selectedSection || "",
    });
  }, [debouncedSearch, onFiltersChange]);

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

      const id = String(item.class_id);
      if (!byId.has(id)) {
        byId.set(id, {
          id,
          name: String(item.class_name).trim(),
        });
      }
    });

    return [...byId.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }) ||
        a.id.localeCompare(b.id, undefined, { numeric: true }),
    );
  }, [classMaster]);

  const sectionOptions = useMemo(
    () =>
      [
        ...new Set(
          classMaster
            .filter(
              (item) =>
                !selectedClass || String(item.class_id) === selectedClass,
            )
            .flatMap((item) =>
              String(item.section_name || "")
                .split(",")
                .map((section) => section.trim())
                .filter(Boolean)
            )
            .filter(Boolean),
        ),
      ].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true }),
      ),
    [classMaster, selectedClass],
  );

  const filteredStudents = students;

  const hasActiveFilters =
    Boolean(searchValue.trim()) ||
    Boolean(selectedClass) ||
    Boolean(selectedSection) ||
    statusFilter !== "all";

  function clearFilters() {
    setSearchValue("");
    setDebouncedSearch("");
    setSelectedClass("");
    setSelectedSection("");
    setStatusFilter("all");
    onFiltersChange?.({ status: "all", search: "", class_id: "", section: "" });
  }

  function openProfile(student) {
    setSelectedStudent(student);
  }

  function renderStudentRow(student) {
    const name = String(student.full_name || "").trim() || "Unnamed student";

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
            <span className={styles.avatar}>
              {getInitials(name) || <UserRound size={17} />}
            </span>
            <span className={styles.studentName}>{name}</span>
          </button>
        </td>
        <td>{student.roll_no || "—"}</td>
        <td>{student.class_name || "—"}</td>
        <td>{student.section_name || "—"}</td>
        <td>{student.student_phone || "—"}</td>
        <td>{student.email_id || "—"}</td>
        <td>
          <button
            type="button"
            className={`${styles.statusButton} ${String(student.status || student.record_status).toLowerCase() === "active" ? styles.statusActive : styles.statusInactive}`}
            onClick={(event) => {
              event.stopPropagation();
              onStatusChange?.(student);
            }}
          >
            {student.status || student.record_status || "Inactive"}
          </button>
        </td>
      </tr>
    );
  }

  function renderStudentCard(student) {
    const name = String(student.full_name || "").trim() || "Unnamed student";

    return (
      <article className={styles.studentCard} key={student.student_id}>
        <div className={styles.cardIdentity}>
          <span className={styles.avatar}>
            {getInitials(name) || <UserRound size={17} />}
          </span>
          <div className={styles.cardNameBlock}>
            <h3>{name}</h3>
            <span>Admission {student.admission_no || "—"}</span>
          </div>
          <ArrowUpRight className={styles.cardArrow} size={16} />
        </div>
        <div className={styles.cardDetails}>
          <span>
            <small>Class</small>
            {student.class_name || "—"}
          </span>
          <span>
            <small>Section</small>
            {student.section_name || "—"}
          </span>
          <span>
            <small>Roll number</small>
            {student.roll_no || "—"}
          </span>
          <span>
            <small>Student phone</small>
            {student.student_phone || "—"}
          </span>
          <span>
            <small>Student email</small>
            {student.email_id || "—"}
          </span>
          <span>
            <small>Status</small>
            <button type="button" className={`${styles.statusButton} ${String(student.status || student.record_status).toLowerCase() === "active" ? styles.statusActive : styles.statusInactive}`} onClick={() => onStatusChange?.(student)}>
              {student.status || student.record_status || "Inactive"}
            </button>
          </span>
        </div>
        <button
          type="button"
          className={styles.mobileProfileButton}
          onClick={() => openProfile(student)}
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
              Explore student profiles and their class information.
            </p>
          </div>
        </header>
        <div className={styles.loadingPanel} role="status">
          <span className={styles.spinner} />
          <span>Loading student records…</span>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className={styles.page}>
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>STUDENT DIRECTORY</p>
            <h1>Students</h1>
            <p className={styles.subtitle}>
              Explore student profiles and their class information.
            </p>
          </div>
        </header>
        <div className={styles.errorPanel} role="alert">
          <AlertCircle size={19} />
          <div>
            <strong>Student records could not be loaded.</strong>
            <span>{error}</span>
          </div>
        </div>
      </main>
    );
  }

  const emptyMessage =
    statusStudents.length === 0
      ? `No ${statusFilter === "all" ? "" : `${statusFilter} `}students found`
      : "No students match these filters";

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>STUDENT DIRECTORY</p>
          <h1>Students</h1>
          <p className={styles.subtitle}>
            Explore student profiles and their class information.
          </p>
        </div>
        <div className={styles.studentCount}>
          <span>{total}</span>
          <small>
            {total === 1 ? "student" : "students"}
          </small>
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
            aria-label="Search student records"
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
              onFiltersChange?.({ status: statusFilter, search: debouncedSearch, class_id: event.target.value, section: "" });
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
            onChange={(event) => {
              setSelectedSection(event.target.value);
              onFiltersChange?.({ status: statusFilter, search: debouncedSearch, class_id: selectedClass || "", section: event.target.value });
            }}
          >
            <option value="">All sections</option>
            {sectionOptions.map((section) => (
              <option key={section} value={section}>
                {section}
              </option>
            ))}
          </select>
        </div>

        <div className={`${styles.filterControl} ${styles.statusFilter}`}>
          <label htmlFor="students-status">Status</label>
          <select id="students-status" value={statusFilter} onChange={(event) => {
            const nextStatus = event.target.value;
            setStatusFilter(nextStatus);
            onFiltersChange?.({ status: nextStatus, search: debouncedSearch, class_id: selectedClass || "", section: selectedSection || "" });
          }}>
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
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

      {classesError && (
        <div className={styles.notice} role="status">
          <AlertCircle size={17} />
          <span>
            Class options could not be loaded. Student records remain visible.
          </span>
          <button
            type="button"
            onClick={() => setClassesRetry((value) => value + 1)}
          >
            <RefreshCw size={14} /> Retry
          </button>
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
              Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} students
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
                  <th>Student phone</th>
                  <th>Student email</th>
                  <th>Status</th>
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
                        <strong>{emptyMessage}</strong>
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
              <strong>{emptyMessage}</strong>
              <span>
                {hasActiveFilters
                  ? "Try adjusting your search or clearing the filters."
                  : "Active student records will appear here when available."}
              </span>
            </div>
          )}
        </div>

        <div className={styles.pagination} aria-label="Student pagination">
          <span>Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
          <div className={styles.paginationControls}>
            <button type="button" onClick={() => onPageChange?.(page - 1)} disabled={page <= 1}>Previous</button>
            <strong>Page {page} of {Math.max(1, Math.ceil(total / pageSize))}</strong>
            <button type="button" onClick={() => onPageChange?.(page + 1)} disabled={page >= Math.max(1, Math.ceil(total / pageSize))}>Next</button>
          </div>
        </div>
      </section>

      {selectedStudent && (
        <StudentProfileDrawer
          student={selectedStudent}
          onClose={() => setSelectedStudent(null)}
        />
      )}
    </main>
  );
}
