"use client";

import StudentsSection from "@/components/StudentsSection";
import { useDashboard } from "@/components/DashboardContext";

export default function StudentsPage() {
  const {
    students,
    searchText,
    loaded,
    setActiveSection,
    dashboardSummary,
  } = useDashboard();
  return (
    <StudentsSection
      students={students}
      totalCount={dashboardSummary.total_students}
      searchText={searchText}
      loaded={loaded.students}
      onSectionChange={setActiveSection}
    />
  );
}
