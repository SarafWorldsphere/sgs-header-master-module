"use client";

import FunctionsSection from "@/components/FunctionsSection";
import { useDashboard } from "@/components/DashboardContext";

export default function FunctionsPage() {
  const { functionsData, searchItems } = useDashboard();
  return (
    <FunctionsSection
      functionsData={searchItems(functionsData, ["function_name", "description"])}
    />
  );
}
