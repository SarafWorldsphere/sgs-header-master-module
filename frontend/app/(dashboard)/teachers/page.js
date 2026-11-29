"use client";

import TeachersSection from "@/components/TeachersSection";
import { useDashboard } from "@/components/DashboardContext";

export default function TeachersPage() {
  const {
    teachers,
    searchText,
    dashboardSummary,
    fetchTeachersForFilter,
    fetchTeacherSubjects,
    searchItems,
  } = useDashboard();
  return (
    <TeachersSection
      teachers={searchItems(teachers, [
        "full_name",
        "subject_name",
        "teacher_id",
        "role",
        "email_id",
        "phone",
      ])}
      totalCount={dashboardSummary.total_teachers}
      isSearchActive={Boolean(searchText.trim())}
      fetchTeachers={fetchTeachersForFilter}
      fetchSubjects={fetchTeacherSubjects}
    />
  );
}
