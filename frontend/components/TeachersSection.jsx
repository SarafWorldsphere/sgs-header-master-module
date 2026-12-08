
"use client";

import { useEffect, useMemo, useState } from "react";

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
      if (!group.subjects.has(subjectKey)) group.subjects.set(subjectKey, subject);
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

  const assignmentFields = (Array.isArray(teacher.assignments) ? teacher.assignments : [])
    .flatMap((assignment) => [
      assignment?.class_name,
      assignment?.section,
      assignment?.subject_name,
    ]);
  const fields = [
    teacher.full_name,
    teacher.phone,
    teacher.subject_name,
    teacher.section_1,
    teacher.section_2,
    ...assignmentFields,
  ];

  return fields.some((value) => normalizeSearchValue(value).includes(query));
}

function TeacherAssignments({ assignments }) {
  const assignmentGroups = getAssignmentGroups(assignments);

  if (assignmentGroups.length === 0) {
    return <span className="teacher-no-assignments">No assignments</span>;
  }

  return (
    <div className="teacher-assignment-list">
      {assignmentGroups.map((group) => {
        const section = group.section
          ? (/^section\b/i.test(group.section)
            ? group.section
            : `Section ${group.section}`)
          : "";
        return (
          <div
            className="teacher-assignment"
            key={`${group.classId}-${group.section}`}
          >
            <span className="teacher-assignment-text">
              <strong>{group.className}</strong>
              {section && <span> - {section}</span>}
              {group.subjects.length > 0 && (
                <span> : {group.subjects.join(", ")}</span>
              )}
              {group.isClassTeacher && (
                <span className="teacher-class-teacher">
                  {" "}(Class Teacher)
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function TeachersSection({
  teachers = [],
  totalCount,
  isSearchActive = false,
  fetchTeachers,
}) {
  const [teacherType, setTeacherType] = useState("all");
  const [searchValue, setSearchValue] = useState("");
  const [filteredTeachers, setFilteredTeachers] = useState(teachers);
  const [filterLoading, setFilterLoading] = useState(false);
  const [filterError, setFilterError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadTeachers = async () => {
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
        if (!cancelled) {
          setFilterLoading(false);
        }
      }
    };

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

    return filteredTeachers.filter((teacher) =>
      visibleIds.has(String(teacher.teacher_id)) &&
      matchesTeacherSearch(teacher, normalizedSearch)
    );
  }, [filteredTeachers, normalizedSearch, teachers]);
  const teacherCount =
    teacherType === "all" &&
    !normalizedSearch &&
    !isSearchActive &&
    totalCount !== null &&
    totalCount !== undefined &&
    Number.isFinite(Number(totalCount))
      ? Number(totalCount)
      : displayedTeachers.length;

  const handleTeacherTypeChange = (event) => {
    setTeacherType(event.target.value);
  };

  return (
    <div className="page-card teachers-management-page">
      <div className="page-header">
        <h2>Teachers Management</h2>
      </div>

      <div className="teachers-toolbar">
        <div className="teacher-filter-group">
          <label htmlFor="teacher-type-filter">Teacher Type</label>
          <select
            id="teacher-type-filter"
            value={teacherType}
            onChange={handleTeacherTypeChange}
          >
            <option value="all">All Teachers</option>
            <option value="class">Class Teachers</option>
            <option value="subject">Subject Teachers</option>
          </select>
        </div>

        <label className="teacher-search-group" htmlFor="teacher-search">
          <span className="teacher-search-label">Search</span>
          <input
            id="teacher-search"
            type="search"
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder="Search name, class, section, subject, phone..."
          />
        </label>

        <div className="teachers-count">
          <strong>{filterLoading ? "..." : teacherCount}</strong>
          <span>Teachers</span>
        </div>
      </div>

      {filterError && <p role="alert">{filterError}</p>}

      <div className="table-scroll-wrapper">
        <table className="teachers-management-table">
          <thead>
            <tr>
              <th>Teacher ID</th>
              <th>Teacher Name</th>
              <th>Role</th>
              <th>Assigned Classes &amp; Subjects</th>
              <th>Phone Number</th>
            </tr>
          </thead>

          <tbody>
            {filterLoading ? (
              <tr>
                <td colSpan="5">Loading teachers...</td>
              </tr>
            ) : displayedTeachers.length === 0 ? (
              <tr>
                <td colSpan="5">No teachers found</td>
              </tr>
            ) : (
              displayedTeachers.map((teacher) => (
                <tr key={teacher.teacher_id}>
                  <td>{teacher.teacher_id}</td>
                  <td>{teacher.full_name || "-"}</td>
                  <td>{teacher.role || "-"}</td>
                  <td><TeacherAssignments assignments={teacher.assignments} /></td>
                  <td>{teacher.phone || "-"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="teachers-mobile-list" aria-label="Teachers">
        {filterLoading ? (
          <p className="teacher-mobile-state">Loading teachers...</p>
        ) : displayedTeachers.length === 0 ? (
          <p className="teacher-mobile-state">No teachers found</p>
        ) : (
          displayedTeachers.map((teacher) => (
            <article className="teacher-mobile-card" key={teacher.teacher_id}>
              <div className="teacher-mobile-card-heading">
                <div className="teacher-mobile-name">
                  <span className="teacher-mobile-label">Teacher Name</span>
                  <h3>{teacher.full_name || "-"}</h3>
                </div>
                <div className="teacher-mobile-id">
                  <span className="teacher-mobile-label">Teacher ID</span>
                  <strong>{teacher.teacher_id}</strong>
                </div>
              </div>

              <div className="teacher-mobile-details">
                <div>
                  <span className="teacher-mobile-label">Role</span>
                  <span>{teacher.role || "-"}</span>
                </div>
                <div>
                  <span className="teacher-mobile-label">Phone Number</span>
                  <span className="teacher-mobile-phone">{teacher.phone || "-"}</span>
                </div>
              </div>

              <div className="teacher-mobile-assignments">
                <span className="teacher-mobile-label">
                  Assigned Classes &amp; Subjects
                </span>
                <TeacherAssignments assignments={teacher.assignments} />
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
