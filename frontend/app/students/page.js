
"use client";

import { useCallback, useEffect, useState } from "react";
import StudentsSection from "@/components/StudentsSection";
import api, { getCached, invalidateApiCache } from "@/services/api";

const PAGE_SIZE = 20;

function buildStudentParams(filters, page) {
  const params = {
    status: filters.status || "all",
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };
  const search = filters.search?.trim();
  const section = filters.section?.trim();

  if (search) params.search = search;
  if (filters.class_id !== "" && filters.class_id !== null && filters.class_id !== undefined) {
    params.class_id = filters.class_id;
  }
  if (section) params.section = section;

  return params;
}

function getReadableError(error) {
  const detail = error?.response?.data?.detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => item?.msg).filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && typeof detail.msg === "string") return detail.msg;
  return error?.message || "Unable to load students.";
}

export default function StudentsPage() {
  const [students, setStudents] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ status: "all", search: "", class_id: "", section: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const loadStudents = async () => {
      try {
        setError("");

        const response = await getCached("/user-management/students", { params: buildStudentParams(filters, page) });

        if (!active) return;

        const payload = response.data || {};
        setStudents(Array.isArray(payload.items) ? payload.items : []);
        setTotal(Number(payload.total) || 0);
      } catch (err) {
        console.error("Students API Error:", err);

        if (!active) return;

        setError(getReadableError(err));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadStudents();

    return () => {
      active = false;
    };
  }, [filters, page]);

  const updateStudentStatus = async (student) => {
    const nextStatus = String(student.status || student.record_status).toLowerCase() === "active"
      ? "Inactive"
      : "Active";
    await api.patch(`/user-management/students/${student.student_id}/status`, { status: nextStatus });
    invalidateApiCache("/user-management/students");
    const response = await getCached("/user-management/students", { params: buildStudentParams(filters, page) }, { force: true });
    const payload = response.data || {};
    setStudents(Array.isArray(payload.items) ? payload.items : []);
    setTotal(Number(payload.total) || 0);
  };

  const handleFiltersChange = useCallback((nextFilters) => {
    setFilters(nextFilters);
    setPage(1);
  }, []);

  return (
    <StudentsSection
      students={students}
      total={total}
      page={page}
      pageSize={20}
      onPageChange={setPage}
      onFiltersChange={handleFiltersChange}
      loaded={!loading}
      error={error}
      onStatusChange={updateStudentStatus}
    />
  );
}
