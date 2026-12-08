
"use client";

import { useCallback, useEffect, useState } from "react";
import TeachersSection from "@/components/TeachersSection";
import api, { getCached, invalidateApiCache } from "@/services/api";

export default function TeachersPage() {
  const [teachers, setTeachers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ teacher_type: "all", subject: "", status: "all", search: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // ==========================================
  // LOAD ALL ACTIVE TEACHERS
  // ==========================================

  useEffect(() => {
    let active = true;

    const loadTeachers = async () => {
      try {
        setError("");

        const res = await getCached("/user-management/teachers", { params: { ...filters, limit: 20, offset: (page - 1) * 20 } });

        if (!active) return;

        const payload = res.data || {};
        setTeachers(Array.isArray(payload.items) ? payload.items : []);
        setTotal(Number(payload.total) || 0);
      } catch (err) {
        if (!active) return;

        console.error("Teachers API Error:", {
          url: err.config?.url,
          code: err.code,
          status: err.response?.status,
          message: err.message,
          response: err.response?.data,
        });

        setError(
          err.response?.data?.detail ||
            err.message ||
            "Unable to load teachers."
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadTeachers();

    return () => {
      active = false;
    };
  }, [filters, page]);

  const updateTeacherStatus = async (teacher) => {
    const nextStatus = String(teacher.status || "inactive").toLowerCase() === "active"
      ? "Inactive"
      : "Active";
    await api.patch(`/user-management/teachers/${teacher.teacher_id}/status`, { status: nextStatus });
    invalidateApiCache("/user-management/teachers");
    const response = await getCached("/user-management/teachers", { params: { ...filters, limit: 20, offset: (page - 1) * 20 } }, { force: true });
    const payload = response.data || {};
    setTeachers(Array.isArray(payload.items) ? payload.items : []);
    setTotal(Number(payload.total) || 0);
  };

  const handleFiltersChange = useCallback((nextFilters) => {
    setFilters(nextFilters);
    setPage(1);
  }, []);

  // ==========================================
  // FETCH TEACHERS BASED ON FILTERS
  // ==========================================

  const fetchTeachers = useCallback(
    async () => {
      const res = await getCached("/user-management/teachers", {
        params: { ...filters, limit: 20, offset: (page - 1) * 20 },
      });
      return res.data || { items: [], total: 0 };
    },
    []
  );

  // ==========================================
  // FETCH ACTIVE SUBJECTS
  // ==========================================

  const fetchSubjects = useCallback(async () => {
    const res = await getCached("/teachers/subjects");

    return Array.isArray(res.data) ? res.data : [];
  }, []);

  // ==========================================
  // FETCH TEACHER FILTER OPTIONS
  // ==========================================

  const fetchTeacherFilters = useCallback(async () => {
    const res = await getCached("/teachers/filters");

    return Array.isArray(res.data) ? res.data : [];
  }, []);

  // ==========================================
  // RENDER
  // ==========================================

  return (
    <TeachersSection
      teachers={teachers}
      total={total}
      page={page}
      pageSize={20}
      onPageChange={setPage}
      onFiltersChange={handleFiltersChange}
      loaded={!loading}
      loading={loading}
      error={error}
      fetchTeachers={fetchTeachers}
      fetchSubjects={fetchSubjects}
      fetchTeacherFilters={fetchTeacherFilters}
      onStatusChange={updateTeacherStatus}
    />
  );
}
