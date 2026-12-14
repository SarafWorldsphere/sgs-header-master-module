"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AcademicAnalytics from "@/components/AcademicAnalytics";
import StudentResultsTab from "@/components/performance/StudentResultsTab";
import {
  BarChart3,
  Users,
  GraduationCap,
  BookOpen,
  Award,
  CalendarDays,
  AlertCircle,
} from "lucide-react";

import api from "@/services/api";
import useAuthGuard from "@/hooks/useAuthGuard";
import styles from "./page.module.css";

export default function PerformancePage() {
  useAuthGuard();

  
  const [activeTab, setActiveTab] = useState("teacher");

 
  // Class state
  const [classMaster, setClassMaster] = useState([]);
  const [classesLoading, setClassesLoading] = useState(false);
  const [classesError, setClassesError] = useState("");

  const [teacherClassId, setTeacherClassId] = useState("");
 

  // Teacher state
  const [teacherMaster, setTeacherMaster] = useState([]);
  const [teachersLoading, setTeachersLoading] = useState(false);
  const [teachersError, setTeachersError] = useState("");
  const [selectedTeacher, setSelectedTeacher] = useState("");

  // Date helper
  const getLocalDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  };

  // Teacher Activity state
  const today = new Date();

  const [startDate, setStartDate] = useState(
    getLocalDate(
      new Date(today.getFullYear(), today.getMonth(), 1)
    )
  );

  const [endDate, setEndDate] = useState(getLocalDate(today));
  const [dateRange, setDateRange] = useState("this_month");

  const [activityData, setActivityData] = useState(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");



  // Fetch classes
  const fetchClasses = useCallback(async () => {
    try {
      setClassesLoading(true);
      setClassesError("");

      const response = await api.get("/students/classes");

      setClassMaster(
        Array.isArray(response.data) ? response.data : []
      );
    } catch (error) {
      console.error("Classes error:", error);

      setClassesError(
        error.response?.data?.detail ||
          "Unable to load classes."
      );

      setClassMaster([]);
    } finally {
      setClassesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchClasses();
  }, [fetchClasses]);

  // Fetch teachers
  const fetchTeachers = useCallback(async () => {
    try {
      setTeachersLoading(true);
      setTeachersError("");

      const response = await api.get("/teachers/", {
        params: { teacher_type: "all" },
      });

      setTeacherMaster(
        Array.isArray(response.data) ? response.data : []
      );
    } catch (error) {
      console.error("Teachers error:", error);

      setTeachersError(
        error.response?.data?.detail ||
          "Unable to load teachers."
      );

      setTeacherMaster([]);
    } finally {
      setTeachersLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTeachers();
  }, [fetchTeachers]);

  // Class dropdown options
  const classOptions = useMemo(() => {
    return classMaster.map((item) => ({
      id: String(item.class_id),
      label: [item.class_name, item.section_name]
        .filter(Boolean)
        .join(" - "),
    }));
  }, [classMaster]);

  // Filter teachers based on selected class
  const filteredTeachers = useMemo(() => {
    if (!teacherClassId) return [];

    return teacherMaster.filter((teacher) => {
      const assignments = Array.isArray(teacher.assignments)
        ? teacher.assignments
        : [];

      return assignments.some(
        (assignment) =>
          String(assignment.class_id) ===
            String(teacherClassId) &&
          assignment.is_active === true
      );
    });
  }, [teacherMaster, teacherClassId]);

  
const handleDateRangeChange = (range) => {
  const currentDate = new Date();
  const todayString = getLocalDate(currentDate);

  let nextStart = todayString;
  let nextEnd = todayString;

  switch (range) {
    case "today":
      break;

    case "this_week": {
      const day = currentDate.getDay();
      const mondayOffset = day === 0 ? 6 : day - 1;

      const monday = new Date(currentDate);
      monday.setDate(currentDate.getDate() - mondayOffset);

      nextStart = getLocalDate(monday);
      break;
    }

    case "this_month":
      nextStart = getLocalDate(
        new Date(
          currentDate.getFullYear(),
          currentDate.getMonth(),
          1
        )
      );
      break;

    case "last_month": {
      const previousMonthStart = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() - 1,
        1
      );

      const previousMonthEnd = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth(),
        0
      );

      nextStart = getLocalDate(previousMonthStart);
      nextEnd = getLocalDate(previousMonthEnd);
      break;
    }



    case "all_time":
      setDateRange("all_time");
      setStartDate("");
      setEndDate(todayString);
      setActivityData(null);
      setActivityError("");
      return;

    case "custom":
      setDateRange("custom");
      setActivityData(null);
      setActivityError("");
      return;

    default:
      return;
  }

  setDateRange(range);
  setStartDate(nextStart);
  setEndDate(nextEnd);
  setActivityData(null);
  setActivityError("");
};

  // Fetch Teacher Activity Report
 
const handleGenerateReport = async () => {
  if (!endDate) {
    setActivityError("Please select an end date.");
    return;
  }

  if (dateRange !== "all_time" && !startDate) {
    setActivityError("Please select a start date.");
    return;
  }

  if (
    dateRange !== "all_time" &&
    startDate > endDate
  ) {
    setActivityError(
      "Start date cannot be after end date."
    );
    return;
  }

  try {
    setActivityLoading(true);
    setActivityError("");
    setActivityData(null);

    const params = {
      end_date: endDate,
    };

    if (dateRange === "all_time") {
      params.all_time = true;
    } else {
      params.start_date = startDate;
    }

    if (teacherClassId) {
      params.class_id = Number(teacherClassId);
    }

    if (selectedTeacher) {
      params.teacher_id = selectedTeacher;
    }

    const response = await api.get(
      "/headmaster/teacher-performance/activity",
      { params }
    );

    setActivityData(response.data);
  } catch (error) {
    console.error("Teacher Activity API error:", error);

    setActivityError(
      error.response?.data?.detail ||
        "Unable to load teacher activity."
    );

    setActivityData(null);
  } finally {
    setActivityLoading(false);
  }
};


  // Summary values
  const activitySummary = useMemo(() => {
    return {
      total: Number(
        activityData?.summary?.total_periods || 0
      ),
      taught: Number(
        activityData?.summary?.taught_periods || 0
      ),
    };
  }, [activityData]);

  // Monthly graph maximum value
  const monthlyMax = useMemo(() => {
    const rows = activityData?.monthly_trend || [];

    return Math.max(
      1,
      ...rows.map((item) =>
        Number(item.total_periods || 0)
      )
    );
  }, [activityData]);

  

  const handleTabChange = (tab) => {
    setActiveTab(tab);
  };

  return (
  <main className={styles.container}>
          {/* Page heading */}
          <section className={styles.hero}>
            <div className={styles.heroIcon}>
              <BarChart3 size={43} />
            </div>

            <div>
              <h1>Performance</h1>
              <p>
                Track and analyze teaching and academic performance
              </p>
            </div>
          </section>

          {/* Tabs */}
          <div className={styles.tabs}>
            <button
              type="button"
              className={
                activeTab === "teacher" ? styles.activeTab : ""
              }
              onClick={() => handleTabChange("teacher")}
            >
              <Users size={21} />
              Teacher Performance
            </button>

            <button
              type="button"
              className={
                activeTab === "academic" ? styles.activeTab : ""
              }
              onClick={() => handleTabChange("academic")}
            >
              <GraduationCap size={23} />
              Academic Analytics
            </button>

            <button
              type="button"
              className={
                activeTab === "studentResults" ? styles.activeTab : ""
              }
              onClick={() => handleTabChange("studentResults")}
            >
              <BookOpen size={23} />
              Student Results
            </button>
          </div>

          {/* TEACHER PERFORMANCE */}
          {activeTab === "teacher" && (
            <>
              {/* Filters */}
              <section className={styles.filterCard}>
                <div className={styles.filterHeading}>
                  <Award size={35} />

                  <div>
                    <h2>Teacher Performance</h2>
                    <p>
                      View teacher teaching activity and performance trends.
                    </p>
                  </div>
                </div>

                <div className={styles.filterGrid}>
                  {/* Class */}
                  <div className={styles.field}>
                    <label>
                      <GraduationCap size={18} />
                      Class
                    </label>

                    <select
                      value={teacherClassId}
                      onChange={(e) => {
                        setTeacherClassId(e.target.value);
                        setSelectedTeacher("");
                        setActivityData(null);
                        setActivityError("");
                      }}
                      disabled={classesLoading}
                    >
                      <option value="">
                        {classesLoading
                          ? "Loading classes..."
                          : "All Classes"}
                      </option>

                      {classOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Teacher */}
                  <div className={styles.field}>
                    <label>
                      <Users size={18} />
                      Teacher
                    </label>

                    <select
                      value={selectedTeacher}
                      onChange={(e) => {
                        setSelectedTeacher(e.target.value);
                        setActivityData(null);
                        setActivityError("");
                      }}
                      disabled={!teacherClassId || teachersLoading}
                    >
                      <option value="">
                        {!teacherClassId
                          ? "Select Class First"
                          : teachersLoading
                          ? "Loading teachers..."
                          : "All Teachers"}
                      </option>

                      {filteredTeachers.map((teacher) => (
                        <option
                          key={teacher.teacher_id}
                          value={teacher.teacher_id}
                        >
                          {teacher.full_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Date Range */}
                  <div className={styles.field}>
                    <label>
                      <CalendarDays size={18} />
                      Date Range
                    </label>

                 <select
  value={dateRange}
  onChange={(e) =>
    handleDateRangeChange(e.target.value)
  }
>
  <option value="today">Today</option>
  <option value="this_week">This Week</option>
  <option value="this_month">This Month</option>
  <option value="last_month">Last Month</option>
  <option value="all_time">Till Date</option>
  <option value="custom">Custom Range</option>
</select>
                  </div>

                  {/* Custom Start Date */}
                  {dateRange === "custom" && (
                    <>
                      <div className={styles.field}>
                        <label>
                          <CalendarDays size={18} />
                          Start Date
                        </label>

                        <input
                          type="date"
                          value={startDate}
                          max={endDate || getLocalDate(new Date())}
                          onChange={(e) => {
                            setStartDate(e.target.value);
                            setActivityData(null);
                            setActivityError("");
                          }}
                        />
                      </div>

                      {/* Custom End Date */}
                      <div className={styles.field}>
                        <label>
                          <CalendarDays size={18} />
                          End Date
                        </label>

                        <input
                          type="date"
                          value={endDate}
                          min={startDate}
                          max={getLocalDate(new Date())}
                          onChange={(e) => {
                            setEndDate(e.target.value);
                            setActivityData(null);
                            setActivityError("");
                          }}
                        />
                      </div>
                    </>
                  )}

                  {/* Generate Report */}
                  <button
                    className={styles.generateButton}
                    onClick={handleGenerateReport}
                    disabled={activityLoading}
                    type="button"
                  >
                    <BarChart3 size={19} />
                    {activityLoading
                      ? "Loading..."
                      : "Generate Report"}
                  </button>
                </div>

                {classesError && (
                  <p className={styles.error}>{classesError}</p>
                )}

                {teachersError && (
                  <p className={styles.error}>{teachersError}</p>
                )}

                {teacherClassId &&
                  !teachersLoading &&
                  !teachersError &&
                  filteredTeachers.length === 0 && (
                    <p className={styles.emptyMessage}>
                      No teachers assigned to this class.
                    </p>
                  )}
              </section>

              {/* ACTIVITY REPORT */}
              <section className={styles.card}>
                <div className={styles.cardTitle}>
                  <BarChart3 size={22} />
                  <h3>Teacher Activity Report</h3>
                </div>

                {activityLoading && (
                  <div className={styles.noData}>
                    Loading activity report...
                  </div>
                )}

                {activityError && (
                  <p className={styles.error}>{activityError}</p>
                )}

                {!activityLoading &&
                  !activityError &&
                  !activityData && (
                    <div className={styles.noData}>
                      <BarChart3 size={36} />
                      <h3>Teacher Activity</h3>
                      <p>
                        Select filters and click Generate Report.
                      </p>
                    </div>
                  )}

                {!activityLoading &&
                  !activityError &&
                  activityData && (
                    <>
                      {/* SUMMARY CARDS */}
                      <div className={styles.analyticsGrid}>
                        <div className={styles.card}>
                          <div className={styles.cardTitle}>
                            <BookOpen size={20} />
                            <h3>Total Periods</h3>
                          </div>
                          <h2>{activitySummary.total}</h2>
                        </div>

                        <div className={styles.card}>
                          <div className={styles.cardTitle}>
                            <Award size={20} />
                            <h3>Taught Periods</h3>
                          </div>
                          <h2>{activitySummary.taught}</h2>
                        </div>
                      </div>

                      {/* MONTHLY GRAPH */}
                      <div style={{ marginTop: 30 }}>
                        <div className={styles.cardTitle}>
                          <BarChart3 size={20} />
                          <h3>Monthly Teaching Trend</h3>
                        </div>

                        {activityData.monthly_trend?.length > 0 ? (
                          <>
                            <div
                              style={{
                                display: "flex",
                                gap: 20,
                                marginBottom: 20,
                                flexWrap: "wrap",
                              }}
                            >
                              <span>
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: 12,
                                    height: 12,
                                    background: "#3b82f6",
                                    marginRight: 6,
                                    borderRadius: 3,
                                  }}
                                />
                                Total Periods
                              </span>

                              <span>
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: 12,
                                    height: 12,
                                    background: "#16a34a",
                                    marginRight: 6,
                                    borderRadius: 3,
                                  }}
                                />
                                Taught Periods
                              </span>
                            </div>

                            {activityData.monthly_trend.map((item) => {
                              const total = Number(
                                item.total_periods || 0
                              );

                              const taught = Number(
                                item.taught_periods || 0
                              );

                              return (
                                <div
                                  key={item.month}
                                  style={{ marginBottom: 22 }}
                                >
                                  <strong>{item.month}</strong>

                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 10,
                                      marginTop: 8,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 65,
                                        fontSize: 13,
                                      }}
                                    >
                                      Total
                                    </span>

                                    <div
                                      style={{
                                        flex: 1,
                                        background: "#e5e7eb",
                                        height: 16,
                                        borderRadius: 8,
                                        overflow: "hidden",
                                      }}
                                    >
                                      <div
                                        style={{
                                          width: `${
                                            (total / monthlyMax) * 100
                                          }%`,
                                          background: "#3b82f6",
                                          height: "100%",
                                          borderRadius: 8,
                                        }}
                                      />
                                    </div>

                                    <strong>{total}</strong>
                                  </div>

                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 10,
                                      marginTop: 7,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 65,
                                        fontSize: 13,
                                      }}
                                    >
                                      Taught
                                    </span>

                                    <div
                                      style={{
                                        flex: 1,
                                        background: "#e5e7eb",
                                        height: 16,
                                        borderRadius: 8,
                                        overflow: "hidden",
                                      }}
                                    >
                                      <div
                                        style={{
                                          width: `${
                                            (taught / monthlyMax) * 100
                                          }%`,
                                          background: "#16a34a",
                                          height: "100%",
                                          borderRadius: 8,
                                        }}
                                      />
                                    </div>

                                    <strong>{taught}</strong>
                                  </div>
                                </div>
                              );
                            })}
                          </>
                        ) : (
                          <div className={styles.noData}>
                            No monthly activity data available.
                          </div>
                        )}
                      </div>

                      {/* STATUS BREAKDOWN */}
                      <div style={{ marginTop: 32 }}>
                        <div className={styles.cardTitle}>
                          <BookOpen size={20} />
                          <h3>Teaching Status Summary</h3>
                        </div>

                        {activityData.status_breakdown?.length > 0 ? (
                          <div className={styles.tableWrapper}>
                            <table className={styles.table}>
                              <thead>
                                <tr>
                                  <th>Status</th>
                                  <th>Number of Periods</th>
                                </tr>
                              </thead>

                              <tbody>
                                {activityData.status_breakdown.map(
                                  (item, index) => (
                                    <tr
                                      key={`${item.status}-${index}`}
                                    >
                                      <td>
                                        {item.status || "Unknown"}
                                      </td>
                                      <td>{item.period_count}</td>
                                    </tr>
                                  )
                                )}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className={styles.noData}>
                            No status records available.
                          </div>
                        )}
                      </div>

                      {/* DAILY ACTIVITY */}
                      <div style={{ marginTop: 32 }}>
                        <div className={styles.cardTitle}>
                          <CalendarDays size={22} />
                          <h3>Daily Teacher Activity Details</h3>
                        </div>

                        {activityData.daily_activity?.length > 0 ? (
                          <div className={styles.tableWrapper}>
                            <table className={styles.table}>
                              <thead>
                                <tr>
                                  <th>Date</th>
                                  <th>Teacher</th>
                                  <th>Class</th>
                                  <th>Subject</th>
                                  <th>Period</th>
                                  <th>Status</th>
                                  <th>Syllabus</th>
                                  <th>Remarks</th>
                                </tr>
                              </thead>

                              <tbody>
                                {activityData.daily_activity.map(
                                  (item) => (
                                    <tr key={item.log_id}>
                                      <td>
                                        {item.log_date
                                          ? String(
                                              item.log_date
                                            ).slice(0, 10)
                                          : "-"}
                                      </td>

                                      <td>
                                        {item.teacher_name || "-"}
                                      </td>

                                      <td>
                                        {item.class_name || "-"}
                                      </td>

                                      <td>
                                        {item.subject_name || "-"}
                                      </td>

                                      <td>
                                        {item.period_no ?? "-"}
                                      </td>

                                      <td>
                                        {item.status || "-"}
                                      </td>

                                      {/*
                                        How much of the subject's syllabus was
                                        covered as at this date. A dash means
                                        the class has no lesson plan sub-topics
                                        to count yet, which is not the same as
                                        nothing covered - so it must not read
                                        as 0%.
                                      */}
                                      <td>
                                        {item.syllabus_percent === null ||
                                        item.syllabus_percent === undefined
                                          ? "-"
                                          : `${item.syllabus_percent}%`}
                                      </td>

                                      <td>
                                        {item.remarks || "-"}
                                      </td>
                                    </tr>
                                  )
                                )}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className={styles.noData}>
                            <BookOpen size={32} />
                            <h3>No Teaching Records Found</h3>
                            <p>
                              No teaching records found for the selected period.
                            </p>
                          </div>
                        )}
                      </div>
                    </>
                  )}
              </section>
            </>
          )}

       {activeTab === "studentResults" && (
            <StudentResultsTab teacherMaster={teacherMaster} />
          )}

          {/* ACADEMIC ANALYTICS */}
{activeTab === "academic" && (
  <AcademicAnalytics
    classMaster={classMaster}
    classesLoading={classesLoading}
  />
)}
        </main>
     
  );
}
