"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Search,
  SlidersHorizontal,
  RefreshCw,
  GraduationCap,
  UserRound,
} from "lucide-react";
import api from "@/services/api";
import styles from "./TeachersSection.module.css";

function normalizeSearchValue(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function getAssignmentGroups(assignments) {
  const groups = new Map();

  (Array.isArray(assignments) ? assignments : []).forEach((assignment) => {
    const className = String(assignment?.class_name || "").trim();
    if (!className) return;

    const classId = assignment.class_id ?? className;
    const section = String(assignment.section || "").trim();
    const key = [
      String(classId),
      normalizeSearchValue(className),
      normalizeSearchValue(section),
    ].join("::");

    if (!groups.has(key)) {
      groups.set(key, {
        classId,
        className,
        section,
        subjects: new Map(),
        isClassTeacher: false,
      });
    }

    const group = groups.get(key);
    const subject = String(assignment.subject_name || "").trim();

    if (subject) {
      const subjectKey = normalizeSearchValue(subject);
      if (!group.subjects.has(subjectKey)) {
        group.subjects.set(subjectKey, subject);
      }
    }

    group.isClassTeacher ||= assignment.is_class_teacher === true;
  });

  return [...groups.values()].map((group) => ({
    ...group,
    subjects: [...group.subjects.values()],
  }));
}

function matchesTeacherSearch(teacher, query) {
  if (!query) return true;

  const assignmentFields = (
    Array.isArray(teacher.assignments) ? teacher.assignments : []
  ).flatMap((assignment) => [
    assignment?.class_name,
    assignment?.section,
    assignment?.subject_name,
  ]);

  return [
    teacher.full_name,
    teacher.teacher_id,
    teacher.role,
    teacher.phone,
    teacher.email_id,
    teacher.subject_name,
    teacher.section_1,
    teacher.section_2,
    ...assignmentFields,
  ].some((value) => normalizeSearchValue(value).includes(query));
}

function TeacherAssignments({ assignments }) {
  const groups = getAssignmentGroups(assignments);

  if (groups.length === 0) {
    return <span className={styles.noAssignments}>No assignments</span>;
  }

  return (
    <div className={styles.assignmentList}>
      {groups.map((group) => {
        const section = group.section
          ? (/^section\b/i.test(group.section)
              ? group.section
              : `Section ${group.section}`)
          : "";

        return (
          <div
            className={styles.assignment}
            key={`${group.classId}-${group.section}`}
          >
            <strong>{group.className}</strong>
            {section && <span> - {section}</span>}
            {group.subjects.length > 0 && (
              <span> : {group.subjects.join(", ")}</span>
            )}
            {group.isClassTeacher && (
              <span className={styles.classTeacher}> (Class Teacher)</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function TeachersSection({
  teachers = [],
  fetchTeachers,
}) {
  const [teacherType, setTeacherType] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [updatingTeacherId, setUpdatingTeacherId] = useState(null);
  const [searchValue, setSearchValue] = useState("");
  const [filteredTeachers, setFilteredTeachers] = useState(teachers);
  const [filterLoading, setFilterLoading] = useState(false);
  const [filterError, setFilterError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const pageSize = 20;

  useEffect(() => {
    let cancelled = false;

    async function loadTeachers() {
      setFilterLoading(true);
      setFilterError("");

      try {
        const data = await fetchTeachers(teacherType);
        if (!cancelled) {
          setFilteredTeachers(Array.isArray(data) ? data : []);
        }
      } catch (error) {
        console.error("Filtered Teachers API Error:", error);
        if (!cancelled) {
          setFilterError("Unable to load teachers. Please try again.");
        }
      } finally {
        if (!cancelled) setFilterLoading(false);
      }
    }

    loadTeachers();

    return () => {
      cancelled = true;
    };
  }, [teacherType, fetchTeachers]);

  const normalizedSearch = normalizeSearchValue(searchValue);

  const displayedTeachers = useMemo(() => {
    const visibleIds = new Set(
      teachers.map((teacher) => String(teacher.teacher_id))
    );

    return filteredTeachers.filter((teacher) => {
      const active = teacher.is_active === true;

      return (
        visibleIds.has(String(teacher.teacher_id)) &&
        matchesTeacherSearch(teacher, normalizedSearch) &&
        (
          statusFilter === "all" ||
          (statusFilter === "active" ? active : !active)
        )
      );
    });
  }, [filteredTeachers, normalizedSearch, teachers, statusFilter]);

  const teacherCount = displayedTeachers.length;
  const totalPages = Math.max(1, Math.ceil(teacherCount / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedTeachers = displayedTeachers.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const rangeStart = teacherCount === 0
    ? 0
    : (safePage - 1) * pageSize + 1;

  const rangeEnd = Math.min(safePage * pageSize, teacherCount);

  useEffect(() => {
    setCurrentPage(1);
  }, [teacherType, statusFilter, searchValue]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const hasActiveFilters =
    Boolean(searchValue) ||
    teacherType !== "all" ||
    statusFilter !== "all";

  function clearFilters() {
    setSearchValue("");
    setTeacherType("all");
    setStatusFilter("all");
    setCurrentPage(1);
  }

  async function toggleTeacherStatus(teacher) {
    const nextActive = teacher.is_active !== true;
    setUpdatingTeacherId(teacher.teacher_id);

    try {
      await api.patch(
        `/teachers/${teacher.teacher_id}/status`,
        { is_active: nextActive }
      );
      window.location.reload();
    } catch (error) {
      window.alert(
        error?.response?.data?.detail ||
        "Unable to update teacher status."
      );
      setUpdatingTeacherId(null);
    }
  }

  function renderStatusButton(teacher) {
    const active = teacher.is_active === true;

    return (
      <button
        type="button"
        className={`${styles.statusToggle} ${
          active ? styles.isActive : styles.isInactive
        }`}
        disabled={updatingTeacherId === teacher.teacher_id}
        onClick={() => toggleTeacherStatus(teacher)}
      >
        {updatingTeacherId === teacher.teacher_id
          ? "Saving..."
          : active
            ? "Active"
            : "Inactive"}
      </button>
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>TEACHER DIRECTORY</p>
          <h1>Teachers</h1>
          <p className={styles.subtitle}>
            Explore teacher profiles, assigned classes, subjects and status.
          </p>
        </div>

        <div className={styles.teacherCount}>
          <span>{filterLoading ? "..." : teacherCount}</span>
          <small>
            {statusFilter === "all"
              ? "teachers"
              : `${statusFilter} teachers`}
          </small>
        </div>
      </header>

      <section className={styles.filterPanel} aria-label="Teacher filters">
        <div className={styles.searchField}>
          <Search size={18} aria-hidden="true" />
          <input
            id="teacher-search"
            type="search"
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder="Search name, ID, class, section or subject..."
            aria-label="Search teachers"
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
          <label htmlFor="teacher-type-filter">Teacher Type</label>
          <select
            id="teacher-type-filter"
            value={teacherType}
            onChange={(event) => setTeacherType(event.target.value)}
          >
            <option value="all">All Teachers</option>
            <option value="class">Class Teachers</option>
            <option value="subject">Subject Teachers</option>
          </select>
        </div>

        <div className={styles.filterControl}>
          <label htmlFor="teacher-status-filter">Status</label>
          <select
            id="teacher-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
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

      {filterError && (
        <div className={styles.errorNotice} role="alert">
          {filterError}
        </div>
      )}

      <section className={styles.tablePanel} aria-label="Teachers list">
        <div className={styles.tableHeading}>
          <div>
            <div className={styles.sectionTitle}>
              <SlidersHorizontal size={17} />
              <h2>Teacher directory</h2>
            </div>
            <p>
              Showing {rangeStart}–{rangeEnd} of {teacherCount} teachers
            </p>
          </div>
        </div>

        <div className={styles.desktopTable}>
          <table className={styles.table}>
            <colgroup>
              <col className={styles.idColumn} />
              <col className={styles.nameColumn} />
              <col className={styles.roleColumn} />
              <col className={styles.assignmentColumn} />
              <col className={styles.phoneColumn} />
              <col className={styles.statusColumn} />
            </colgroup>
            <thead>
              <tr>
              <th>Teacher ID</th>
              <th>Teacher Name</th>
              <th>Role</th>
              <th>Assigned Classes &amp; Subjects</th>
              <th>Phone Number</th>
              <th>Status</th>
            </tr>
            </thead>
            <tbody>
              {filterLoading ? (
                <tr>
                  <td colSpan={6}>
                    <div className={styles.emptyState}>Loading teachers...</div>
                  </td>
                </tr>
              ) : paginatedTeachers.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className={styles.emptyState}>
                      <UserRound size={22} />
                      <strong>No teachers found</strong>
                      <span>Try adjusting your search or filters.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTeachers.map((teacher) => (
                  <tr key={teacher.teacher_id}>
                    <td>{teacher.teacher_id}</td>
                  <td>
                      <div className={styles.teacherIdentity}>
                        <span className={styles.avatar}>
                          {String(teacher.full_name || "T")
                            .trim()
                            .charAt(0)
                            .toUpperCase()}
                        </span>
                        <div className={styles.teacherNameBlock}>
                          <strong>{teacher.full_name || "-"}</strong>
                          
                        </div>
                      </div>
                    </td>
                    <td>{teacher.role || "-"}</td>
                    <td>
                      <TeacherAssignments
                        assignments={teacher.assignments}
                      />
                    </td>
                    <td>{teacher.phone || "—"}</td>
                    <td>{renderStatusButton(teacher)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className={styles.mobileCards}>
          {filterLoading ? (
            <div className={styles.emptyState}>Loading teachers...</div>
          ) : paginatedTeachers.length === 0 ? (
            <div className={styles.emptyState}>
              <UserRound size={22} />
              <strong>No teachers found</strong>
              <span>Try adjusting your search or filters.</span>
            </div>
          ) : (
            paginatedTeachers.map((teacher) => (
              <article
                className={styles.teacherCard}
                key={teacher.teacher_id}
              >
                <div className={styles.cardIdentity}>
                  <span className={styles.avatar}>
                    {String(teacher.full_name || "T")
                      .trim()
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                  <div className={styles.teacherNameBlock}>
                    <strong>{teacher.full_name || "-"}</strong>
                    <small>ID: {teacher.teacher_id}</small>
                  </div>
                </div>

                <div className={styles.cardDetails}>
                  <div>
                    <small>Role</small>
                    <span>{teacher.role || "—"}</span>
                  </div>
                  <div>
                    <small>Phone number</small>
                    <span>{teacher.phone || "—"}</span>
                  </div>
                  <div className={styles.mobileStatus}>
                    <small>Status</small>
                    {renderStatusButton(teacher)}
                  </div>
                </div>

                <div className={styles.mobileAssignments}>
                  <small>Assigned classes &amp; subjects</small>
                  <TeacherAssignments
                    assignments={teacher.assignments}
                  />
                </div>
              </article>
            ))
          )}
        </div>

        {teacherCount > 0 && (
          <nav className={styles.pagination} aria-label="Teacher pagination">
            <span>
              Showing {rangeStart}–{rangeEnd} of {teacherCount} teachers
            </span>
            <div className={styles.paginationControls}>
              <button
                type="button"
                onClick={() => setCurrentPage(1)}
                disabled={safePage === 1}
              >
                First
              </button>
              <button
                type="button"
                onClick={() =>
                  setCurrentPage((page) => Math.max(1, page - 1))
                }
                disabled={safePage === 1}
              >
                Previous
              </button>
              <strong>Page {safePage} of {totalPages}</strong>
              <button
                type="button"
                onClick={() =>
                  setCurrentPage((page) => Math.min(totalPages, page + 1))
                }
                disabled={safePage === totalPages}
              >
                Next
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={safePage === totalPages}
              >
                Last
              </button>
            </div>
          </nav>
        )}
      </section>
    </main>
  );
}




