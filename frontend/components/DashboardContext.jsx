"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import useAuthGuard from "@/hooks/useAuthGuard";
import { translateActiveTab } from "@/app/utils/translateActiveTab";
import api from "@/services/api";

const DashboardContext = createContext(null);

function getAuthenticatedProfile() {
  const token = window.localStorage.getItem("token");
  const tokenPayload = token?.split(".")[1];
  if (!tokenPayload) return null;

  try {
    const base64 = tokenPayload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = window.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes));
    const firstString = (...values) =>
      values.find((value) => typeof value === "string" && value.trim())?.trim() || "";
    const name =
      firstString(claims.name, claims.full_name, claims.userName, claims.username) ||
      [firstString(claims.given_name), firstString(claims.family_name)]
        .filter(Boolean)
        .join(" ");

    return {
      name,
      role: firstString(claims.role, claims.role_name),
      email: firstString(claims.email, claims.email_id),
    };
  } catch (error) {
    console.error("Unable to read profile claims from the authentication token:", error);
    return null;
  }
}

export function DashboardProvider({ children }) {
  useAuthGuard();
  const pathname = usePathname();
  const dashboardFetched = useRef(false);

  const [loading, setLoading] = useState(false);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState(null);
  const [openAI, setOpenAI] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [language, setLanguage] = useState("English");
  const [activeSection, setActiveSection] = useState("");

  const [students, setStudents] = useState([]);
  const [originalStudents, setOriginalStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [originalTeachers, setOriginalTeachers] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [originalNotifications, setOriginalNotifications] = useState([]);
  const [functionsData, setFunctionsData] = useState([]);
  const [originalFunctionsData, setOriginalFunctionsData] = useState([]);

  const [dashboardSummary, setDashboardSummary] = useState({});
  const [performanceData, setPerformanceData] = useState([]);
  const [pieData, setPieData] = useState([]);
  const [dashboardOptions, setDashboardOptions] = useState({ classes: [], sections: [], subjects: [] });
  const [headmaster, setHeadmaster] = useState(null);
  const [unreadCount, setUnreadCount] = useState(null);

  const [loaded, setLoaded] = useState({
    students: false,
    teachers: false,
    notifications: false,
    functions: false,
  });

  const activeTab = useMemo(() => {
    const segment = pathname?.split("/").filter(Boolean).pop();
    const map = {
      dashboard: "dashboard",
      students: "students",
      teachers: "teachers",
      reports: "reports",
      notifications: "notifications",
      functions: "functions",
      coverage: "coverage",
      "teacher-alerts": "teacherAlerts",
      "marking-corrections": "markingCorrections",
      "platform-activity": "platformActivity",
    };
    return map[segment] || "dashboard";
  }, [pathname]);

  useEffect(() => {
    if (dashboardFetched.current) return;
    dashboardFetched.current = true;

    (async () => {
      const authenticatedProfile = getAuthenticatedProfile();
      let sessionProfile = null;

      try {
        const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
        const profileResponse = await fetch(`${basePath}/api/headmaster-profile`, {
          credentials: "include",
          cache: "no-store",
        });
        if (profileResponse.ok) {
          sessionProfile = await profileResponse.json();
          setHeadmaster(sessionProfile);
        }
      } catch (profileError) {
        console.error("Headmaster profile fetch error:", profileError);
}

      try {
        setLoading(true);
        setDashboardLoading(true);
        const res = await api.get("/dashboard/");
        const data = res.data || {};
        console.log("JWT PROFILE:", authenticatedProfile);
console.log("DASHBOARD HEADMASTER:", JSON.stringify(data.headmaster, null, 2));

        setDashboardSummary(data.summary || {});
console.log("DASHBOARD SUMMARY:", data.summary);
        setPerformanceData(Array.isArray(data.performance) ? data.performance : []);
        setPieData(Array.isArray(data.pass_fail) ? data.pass_fail : []);
        setDashboardOptions(data.options || { classes: [], sections: [], subjects: [] });

        const apiProfile =
          data.headmaster && typeof data.headmaster === "object"
            ? data.headmaster
            : {};
        setHeadmaster({
          ...apiProfile,
          name: sessionProfile?.name || authenticatedProfile?.name || apiProfile.name || "",
          role: sessionProfile?.role || authenticatedProfile?.role || apiProfile.role || "",
          email: authenticatedProfile?.email || apiProfile.email || "",
        });

        const unread = Number(data.unread_count);
        setUnreadCount(
          data.unread_count !== null &&
            data.unread_count !== undefined &&
            Number.isFinite(unread)
            ? unread
            : null
        );
        setDashboardError(null);
      } catch (error) {
        console.error("Dashboard API Error:", error);
        setDashboardError(error);
      } finally {
        setDashboardLoading(false);
        setLoading(false);
      }
    })();
  }, []);

  const fetchTeachersForFilter = useCallback(async (teacherType, subject = "") => {
    const params = new URLSearchParams();
    params.set("teacher_type", teacherType);
    if (subject) params.set("subject", subject);
    const res = await api.get(`/teachers/?${params.toString()}`);
    return res.data || [];
  }, []);

  const fetchTeacherSubjects = useCallback(async () => {
    const res = await api.get("/teachers/subjects");
    return res.data || [];
  }, []);

  const ensureLoaded = useCallback(async (tab) => {
    if (loaded[tab]) return;
    const endpoints = {
      students: "/students/",
      teachers: "/teachers/",
      notifications: "/notifications/",
      functions: "/functions/",
    };
    if (!endpoints[tab]) return;

    try {
      setLoading(true);
      const res = await api.get(endpoints[tab]);
      const data = res.data || [];

      if (tab === "notifications") {
        setOriginalNotifications(data);
        setNotifications(data);
        try {
          await api.put("/notifications/mark-read");
          setUnreadCount(0);
        } catch (error) {
          console.error("Mark notifications read error:", error);
        }
      } else if (tab === "students") {
        setOriginalStudents(data);
        setStudents(data);
      } else if (tab === "teachers") {
        setOriginalTeachers(data);
        setTeachers(data);
      } else if (tab === "functions") {
        setOriginalFunctionsData(data);
        setFunctionsData(data);
      }

      setLoaded((previous) => ({ ...previous, [tab]: true }));
    } catch (error) {
      console.error("Tab API Error:", error);
    } finally {
      setLoading(false);
    }
  }, [loaded]);

  useEffect(() => {
    if (activeTab === "dashboard" || activeTab === "reports" || activeTab === "coverage" ||
        activeTab === "teacherAlerts" || activeTab === "platformActivity") return;
    ensureLoaded(activeTab);
  }, [activeTab, ensureLoaded]);

  useEffect(() => {
    if (openAI && !loaded.students) ensureLoaded("students");
  }, [openAI, loaded.students, ensureLoaded]);

  useEffect(() => {
    translateActiveTab({
      activeTab,
      language,
      bulkTranslate: async (items, field, targetLanguage) => {
        if (!items?.length) return items;
        try {
          const texts = items.map((item) => item[field]).filter(Boolean);
          const response = await api.post("/headmaster/translate", {
            text: texts,
            target_language: targetLanguage,
            user_info: {
              name: headmaster?.name || "Headmaster",
              email: headmaster?.email || "",
              role: "Headmaster",
            },
          });
          const translated = response.data?.translated || [];
          let index = 0;
          return items.map((item) =>
            item[field] ? { ...item, [field]: translated[index++] } : item
          );
        } catch (error) {
          console.error("Bulk translation error:", error);
          return items;
        }
      },
      originalTeachers,
      setTeachers,
      originalNotifications,
      setNotifications,
      originalFunctionsData,
      setFunctionsData,
    });
  }, [
    activeTab,
    language,
    headmaster,
    originalTeachers,
    originalNotifications,
    originalFunctionsData,
  ]);

  useEffect(() => {
    if (language === "English") {
      setStudents(originalStudents);
      return;
    }
    if (!activeSection || originalStudents.length === 0) return;

    (async () => {
      try {
        const sectionStudents = originalStudents.filter(
          (student) =>
            `${student.class_name} - Section ${student.section_name}` === activeSection
        );
        let translated = [...sectionStudents];
        for (const field of ["full_name", "parent_name"]) {
          const texts = translated.map((item) => item[field]).filter(Boolean);
          if (!texts.length) continue;
          const response = await api.post("/headmaster/translate", {
            text: texts,
            target_language: language,
            user_info: {
              name: headmaster?.name || "Headmaster",
              email: headmaster?.email || "",
              role: "Headmaster",
            },
          });
          const values = response.data?.translated || [];
          let index = 0;
          translated = translated.map((item) =>
            item[field] ? { ...item, [field]: values[index++] } : item
          );
        }
        const translatedIds = new Map(
          translated.map((item) => [item.student_id, item])
        );
        setStudents(
          originalStudents.map((item) => translatedIds.get(item.student_id) || item)
        );
      } catch (error) {
        console.error("Student translation error:", error);
        setStudents(originalStudents);
      }
    })();
  }, [language, activeSection, originalStudents, headmaster]);

  const searchItems = useCallback(
    (items, keys) => {
      if (!searchText.trim()) return items || [];
      const query = searchText.toLowerCase();
      return (items || []).filter((item) =>
        keys.some((key) =>
          String(item?.[key] || "").toLowerCase().includes(query)
        )
      );
    },
    [searchText]
  );

  const value = {
    activeTab,
    loading,
    dashboardLoading,
    dashboardError,
    openAI,
    setOpenAI,
    sidebarOpen,
    setSidebarOpen,
    searchText,
    setSearchText,
    language,
    setLanguage,
    activeSection,
    setActiveSection,
    students,
    originalStudents,
    teachers,
    notifications,
    functionsData,
    loaded,
    dashboardSummary,
    performanceData,
    pieData,
    dashboardOptions,
    headmaster,
    unreadCount,
    fetchTeachersForFilter,
    fetchTeacherSubjects,
    searchItems,
  };

  return (
    <DashboardContext.Provider value={value}>
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboard() {
  const context = useContext(DashboardContext);
  if (!context) throw new Error("useDashboard must be used within DashboardProvider");
  return context;
}


