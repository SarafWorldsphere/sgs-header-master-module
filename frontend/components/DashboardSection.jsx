"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Bell, BookOpen, GraduationCap, Info, Percent, Users } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "@/services/api";
import styles from "./DashboardSection.module.css";

const PIE_COLORS = { Pass: "#34d399", Fail: "#fb7185" };
const ASSESSMENT_TYPES = ["All", "Exam", "Test", "Quiz"];

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatMetric(value, percentage = false) {
  if (value === null || value === undefined) return " - ";
  const text = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  return percentage ? `${text}%` : text;
}

function EmptyState({ icon: Icon = Info, children }) {
  return (
    <div className={styles.emptyState} role="status">
      <Icon size={19} aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  if (payload[0]?.payload?.has_data === false) {
    return (
      <div className={styles.tooltip}>
        <strong>{label}</strong>
        <p>No Assessment Data</p>
      </div>
    );
  }
  return (
    <div className={styles.tooltip}>
      {label !== undefined && label !== null && <strong>{label}</strong>}
      {payload.map((item) => (
        <p key={item.dataKey}>
          <span style={{ backgroundColor: item.color }} />
          {item.name}: {formatMetric(number(item.value), true)}
        </p>
      ))}
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, percentage, loading, activeCount, inactiveCount }) {
  const numeric = number(value);
  return (
    <article className={styles.metricCard}>
      <div className={styles.metricIcon}><Icon size={19} /></div>
      <div className={styles.metricContent}>
        <p>{label}</p>
        <strong>{loading ? "Loading" : formatMetric(numeric, percentage)}</strong>
        {activeCount !== undefined && (
          <div className={styles.metricStatus}>
            <span className={styles.activeCount}>Active: {activeCount}</span>
            <span className={styles.inactiveCount}>Inactive: {inactiveCount}</span>
          </div>
        )}
      </div>
    </article>
  );
}

export default function DashboardSection({
  dashboardSummary = {},
  pieData = [],
  dashboardOptions = { classes: [], sections: [], subjects: [] },
  loading = false,
  error = "",
  unreadCount = null,
}) {
  const [trendPeriod, setTrendPeriod] = useState("monthly");
  const [trendType, setTrendType] = useState("All");
  const [trendData, setTrendData] = useState([]);
  const [trendLoading, setTrendLoading] = useState(true);
  const [trendError, setTrendError] = useState(false);

  const [classType, setClassType] = useState("All");
  const [classData, setClassData] = useState([]);
  const [classLoading, setClassLoading] = useState(true);
  const [classError, setClassError] = useState(false);
  const [expandedClass, setExpandedClass] = useState(null);
  const [classSearch, setClassSearch] = useState("");
  const [selectedClassIdsState, setSelectedClassIdsState] = useState(null);

  const [subjectClassId, setSubjectClassId] = useState("");
  const [subjectSection, setSubjectSection] = useState("");
  const [subjectType, setSubjectType] = useState("All");
  const [subjectData, setSubjectData] = useState([]);
  const [subjectLoading, setSubjectLoading] = useState(true);
  const [subjectError, setSubjectError] = useState(false);
  const options = dashboardOptions || { classes: [], sections: [], subjects: [] };
  const activeClasses = useMemo(() => {
    const classesById = new Map();
    (Array.isArray(options.classes) ? options.classes : []).forEach((item) => {
      if (item?.class_id === null || item?.class_id === undefined) return;
      const className = String(item.class_name || "").trim();
      if (!className) return;
      classesById.set(String(item.class_id), {
        class_id: item.class_id,
        class_name: className,
      });
    });
    return [...classesById.values()];
  }, [options.classes]);
  const initialSelectedClassIds = activeClasses.slice(0, 5).map((item) => String(item.class_id));
  const selectedClassIds = selectedClassIdsState ?? initialSelectedClassIds;
  const classResultsById = useMemo(
    () => new Map(classData.map((item) => [String(item.class_id), item])),
    [classData],
  );
  const filteredClassOptions = activeClasses.filter((item) =>
    item.class_name.toLowerCase().includes(classSearch.trim().toLowerCase()),
  );
  const selectedClassData = selectedClassIds.map((classId) => {
    const masterClass = activeClasses.find((item) => String(item.class_id) === classId);
    const result = classResultsById.get(classId);
    return result || {
      ...masterClass,
      pass_percentage: null,
      fail_percentage: null,
      has_data: false,
      sections: [],
    };
  }).filter((item) => item.class_id !== null && item.class_id !== undefined);
  const expandedClassData = selectedClassData.find(
    (item) => String(item.class_id) === String(expandedClass),
  );

  const [supportClassId, setSupportClassId] = useState("");
  const [supportSection, setSupportSection] = useState("");
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMinPercentage, setSupportMinPercentage] = useState("0");
  const [supportMaxPercentage, setSupportMaxPercentage] = useState("40");
  const [supportApplied, setSupportApplied] = useState(false);
  const [supportData, setSupportData] = useState({ items: [], page: 1, page_size: 10, total: 0, pages: 0 });
  const [supportLoading, setSupportLoading] = useState(false);
  const [supportError, setSupportError] = useState(false);

  useEffect(() => {
    let active = true;
    api.get("/dashboard/trend", { params: { period: trendPeriod, assessment_type: trendType } })
      .then((response) => {
        if (!active) return;
        if (!Array.isArray(response.data)) {
          setTrendError(true);
          return;
        }
        setTrendData(response.data);
        setTrendError(false);
      })
      .catch(() => { if (active) setTrendError(true); })
      .finally(() => { if (active) setTrendLoading(false); });
    return () => { active = false; };
  }, [trendPeriod, trendType]);

  useEffect(() => {
    let active = true;
    api.get("/dashboard/class-comparison", { params: { assessment_type: classType } })
      .then((response) => {
        if (!active) return;
        if (!Array.isArray(response.data)) {
          setClassError(true);
          return;
        }
        setClassData(response.data);
        setClassError(false);
      })
      .catch(() => { if (active) setClassError(true); })
      .finally(() => { if (active) setClassLoading(false); });
    return () => { active = false; };
  }, [classType]);

  useEffect(() => {
    let active = true;
    api.get("/dashboard/subject-comparison", {
      params: {
        class_id: subjectClassId || undefined,
        section: subjectSection || undefined,
        assessment_type: subjectType,
      },
    })
      .then((response) => {
        if (!active) return;
        if (!Array.isArray(response.data)) {
          setSubjectError(true);
          return;
        }
        setSubjectData(response.data);
        setSubjectError(false);
      })
      .catch(() => { if (active) setSubjectError(true); })
      .finally(() => { if (active) setSubjectLoading(false); });
    return () => { active = false; };
  }, [subjectClassId, subjectSection, subjectType]);

  const validPieData = (pieData || [])
    .map((item) => ({ name: item?.name, value: number(item?.value) }))
    .filter((item) => item.name && item.value !== null);
  const hasPieData = validPieData.some((item) => item.value > 0);

  const classSections = options.sections
    .filter((row) => String(row.class_id) === String(subjectClassId))
    .flatMap((row) => String(row.section_name || "").split(",")
      .map((name) => ({ ...row, section_name: name.trim() }))
      .filter((item) => item.section_name));
  const supportSections = options.sections
    .filter((row) => String(row.class_id) === String(supportClassId))
    .flatMap((row) => String(row.section_name || "").split(",")
      .map((name) => ({ ...row, section_name: name.trim() }))
      .filter((item) => item.section_name));
  const supportSubjects = options.subjects.filter((row) => !supportClassId || String(row.class_id) === String(supportClassId));
  const unread = unreadCount === null || unreadCount === undefined || unreadCount === ""
    ? null
    : number(unreadCount);

  function fetchSupport(page = 1) {
    setSupportLoading(true);
    setSupportError(false);
    api.get("/dashboard/support", {
      params: {
        class_id: supportClassId || undefined,
        section: supportSection || undefined,
        subject: supportSubject || undefined,
        min_percentage: supportMinPercentage,
        max_percentage: supportMaxPercentage,
        page,
        page_size: 10,
      },
    })
      .then((response) => {
        if (!Array.isArray(response.data?.items)) {
          setSupportError(true);
          return;
        }
        setSupportData(response.data);
      })
      .catch(() => setSupportError(true))
      .finally(() => setSupportLoading(false));
  }

  function applySupport() {
    const min = Number(supportMinPercentage);
    const max = Number(supportMaxPercentage);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max > 100 || min > max) return;
    if (!supportClassId && !supportSection && !supportSubject) return;
    setSupportApplied(true);
    fetchSupport(1);
  }

  function clearSupport() {
    setSupportClassId("");
    setSupportSection("");
    setSupportSubject("");
    setSupportMinPercentage("0");
    setSupportMaxPercentage("40");
    setSupportApplied(false);
    setSupportError(false);
    setSupportData({ items: [], page: 1, page_size: 10, total: 0, pages: 0 });
  }

  const summary = dashboardSummary || {};

  return (
    <main className={styles.dashboard}>
      <div className={styles.pageHeading}>
        <p className={styles.eyebrow}>HEADMASTER PORTAL</p>
        <h2>School dashboard</h2>
        <p className={styles.description}>A clear overview of school performance and priorities.</p>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>Dashboard data could not be loaded: {error}</span>
        </div>
      )}

      <section className={styles.metrics} aria-label="School key performance indicators">
        <MetricCard icon={Users} label="Total Students" value={summary.total_students} activeCount={summary.active_students} inactiveCount={summary.inactive_students} loading={loading} />
        <MetricCard icon={GraduationCap} label="Total Teachers" value={summary.total_teachers} activeCount={summary.active_teachers} inactiveCount={summary.inactive_teachers} loading={loading} />
        <MetricCard icon={Percent} label="Overall Pass Percentage" value={summary.pass_percentage} percentage loading={loading} />
        <MetricCard icon={BookOpen} label="Total Classes" value={summary.total_classes} loading={loading} />
      </section>

      <div className={styles.overviewGrid}>
        <section className={styles.panel} aria-labelledby="pass-fail-title">
          <div className={styles.panelHeader}>
            <div><p className={styles.panelEyebrow}>ASSESSMENT OUTCOME</p><h3 id="pass-fail-title">Overall Pass vs Fail</h3></div>
          </div>
          {loading ? <EmptyState>Loading pass and fail percentages...</EmptyState> : !hasPieData ? (
            <EmptyState>No pass/fail results are available yet.</EmptyState>
          ) : (
            <div className={styles.donutLayout}>
              <div className={styles.donutChart}>
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                  minWidth={0}
                  initialDimension={{ width: 160, height: 190 }}
                >
                  <PieChart>
                    <Pie data={validPieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={3} stroke="none">
                      {validPieData.map((item) => <Cell key={item.name} fill={PIE_COLORS[item.name]} />)}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className={styles.donutLegend}>
                {validPieData.map((item) => (
                  <div className={styles.legendItem} key={item.name}>
                    <span className={styles.legendDot} style={{ backgroundColor: PIE_COLORS[item.name] }} />
                    <span>{item.name}</span>
                    <strong>{formatMetric(item.value, true)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="class-title">
          <div className={styles.panelHeader}>
            <div><p className={styles.panelEyebrow}>CLASS COMPARISON</p><h3 id="class-title">Class Comparison</h3></div>
            <div className={styles.filters}>
              <details className={styles.classSelect}>
                <summary>
                  <span>Select Classes</span>
                  <strong>{selectedClassIds.length} selected</strong>
                </summary>
                <div className={styles.classSelectMenu}>
                  <label className={styles.classSearch}>
                    <span className={styles.srOnly}>Search classes</span>
                    <input
                      type="search"
                      value={classSearch}
                      onChange={(event) => setClassSearch(event.target.value)}
                      placeholder="Search active classes"
                    />
                  </label>
                  <div className={styles.classSelectActions}>
                    <button
                      type="button"
                      onClick={() => setSelectedClassIdsState(activeClasses.map((item) => String(item.class_id)))}
                    >
                      Select All
                    </button>
                    <button type="button" onClick={() => setSelectedClassIdsState([])}>
                      Clear
                    </button>
                  </div>
                  <div className={styles.classOptionList}>
                    {filteredClassOptions.map((item) => {
                      const classId = String(item.class_id);
                      const result = classResultsById.get(classId);
                      const hasNoData = !classLoading && !classError && (!result || result.has_data === false);
                      return (
                        <label className={styles.classOption} key={classId}>
                          <input
                            type="checkbox"
                            checked={selectedClassIds.includes(classId)}
                            onChange={() => {
                              setSelectedClassIdsState((current) => {
                                const selected = current ?? initialSelectedClassIds;
                                return selected.includes(classId)
                                  ? selected.filter((selectedId) => selectedId !== classId)
                                  : [...selected, classId];
                              });
                            }}
                          />
                          <span>{item.class_name}</span>
                          {hasNoData && <small>No Assessment Data</small>}
                        </label>
                      );
                    })}
                    {filteredClassOptions.length === 0 && (
                      <p className={styles.classSelectEmpty}>
                        {activeClasses.length === 0 ? "No active classes available." : "No matching classes."}
                      </p>
                    )}
                  </div>
                </div>
              </details>
              <label className={styles.filter}>
                <span>Assessment Type</span>
                <select value={classType} onChange={(event) => { setClassType(event.target.value); setClassLoading(true); setClassError(false); }}>
                  {ASSESSMENT_TYPES.map((type) => <option key={type}>{type}</option>)}
                </select>
              </label>
            </div>
          </div>
          {classLoading ? <EmptyState>Loading class performance...</EmptyState> : classError ? (
            <div className={styles.errorBanner} role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>Class comparison could not be loaded. Change the assessment type to retry.</span>
            </div>
          ) : selectedClassIds.length === 0 ? (
            <EmptyState>Select one or more classes to compare performance.</EmptyState>
          ) : classData.length === 0 ? (
            <EmptyState>No class performance results are available.</EmptyState>
          ) : (
            <>
              <div className={styles.classChartScroll}>
                <div className={styles.classChart} style={{ height: Math.max(230, selectedClassData.length * 52) }}>
                  <ResponsiveContainer
                    width="100%"
                    height="100%"
                    minWidth={0}
                    initialDimension={{ width: 300, height: 230 }}
                  >
                    <BarChart
                      data={selectedClassData}
                      layout="vertical"
                      barSize={10}
                      barGap={4}
                      margin={{ top: 4, right: 16, bottom: 4, left: 4 }}
                      onClick={(event) => {
                        const clickedClass = selectedClassData.find(
                          (item) => item.class_name === event?.activeLabel,
                        );
                        if (clickedClass) {
                          setExpandedClass((current) =>
                            current === clickedClass.class_id ? null : clickedClass.class_id,
                          );
                        }
                      }}
                    >
                      <CartesianGrid horizontal={false} stroke="rgba(148,163,184,.13)" strokeDasharray="4 5" />
                      <XAxis type="number" domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: "#8794b1", fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="class_name" tick={{ fill: "#cbd5e1", fontSize: 11 }} axisLine={false} tickLine={false} width={120} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="pass_percentage" name="Pass" fill="#34d399" radius={[0, 5, 5, 0]} />
                      <Bar dataKey="fail_percentage" name="Fail" fill="#fb7185" radius={[0, 5, 5, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <p className={styles.chartNote}>Select a class bar to view its section results.</p>
              {expandedClassData && (
                <div className={styles.sectionList}>
                  {(expandedClassData.sections || []).map((section) => (
                    <div className={styles.sectionRow} key={section.section}>
                      <strong>{section.section}</strong>
                      {section.has_data === false ? (
                        <span>No assessment data</span>
                      ) : (
                        <>
                          <span>Pass {formatMetric(section.pass_percentage, true)}</span>
                          <span>Fail {formatMetric(section.fail_percentage, true)}</span>
                        </>
                      )}
                    </div>
                  ))}
                  {(!expandedClassData.sections || expandedClassData.sections.length === 0) && (
                    <div className={styles.sectionRow}>No section data available.</div>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <section className={`${styles.panel} ${styles.fullWidth}`} aria-labelledby="trend-title">
          <div className={styles.panelHeader}>
            <div><p className={styles.panelEyebrow}>PERFORMANCE TREND</p><h3 id="trend-title">School-Wide Trend</h3></div>
            <div className={styles.filters}>
              <label className={styles.filter}><span>Period</span><select value={trendPeriod} onChange={(event) => { setTrendPeriod(event.target.value); setTrendLoading(true); setTrendError(false); }}><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
              <label className={styles.filter}><span>Assessment Type</span><select value={trendType} onChange={(event) => { setTrendType(event.target.value); setTrendLoading(true); setTrendError(false); }}>{ASSESSMENT_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
            </div>
          </div>
          {trendLoading ? <EmptyState>Loading trend...</EmptyState> : trendError ? (
            <div className={styles.errorBanner} role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>Performance trend could not be loaded. Change a filter to retry.</span>
            </div>
          ) : trendData.length === 0 ? <EmptyState>No assessments contain valid trend data.</EmptyState> : (
            <div className={styles.trendChart}>
              <ResponsiveContainer
                width="100%"
                height="100%"
                minWidth={0}
                initialDimension={{ width: 640, height: 270 }}
              >
                <LineChart
                  data={trendData.map((item) => ({ ...item, label: trendPeriod === "weekly" ? item.period?.slice(0, 10) : item.period?.slice(0, 7) }))}
                  margin={{ top: 8, right: 16, bottom: 4, left: 4 }}
                >
                  <CartesianGrid vertical={false} stroke="rgba(148,163,184,.12)" strokeDasharray="3 5" />
                  <XAxis dataKey="label" tick={{ fill: "#aab6d0", fontSize: 10 }} axisLine={false} tickLine={false} tickMargin={8} minTickGap={18} />
                  <YAxis width={48} domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: "#8794b1", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    height={30}
                    iconType="circle"
                    wrapperStyle={{ color: "#cbd5e1", fontSize: 11, paddingBottom: 8 }}
                  />
                  <Line type="monotone" dataKey="pass_percentage" name="Pass Percentage" stroke="#34d399" strokeWidth={2.5} dot={{ r: 2, strokeWidth: 0 }} activeDot={{ r: 4, strokeWidth: 0 }} />
                  <Line type="monotone" dataKey="fail_percentage" name="Fail Percentage" stroke="#fb7185" strokeWidth={2.5} dot={{ r: 2, strokeWidth: 0 }} activeDot={{ r: 4, strokeWidth: 0 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className={`${styles.panel} ${styles.fullWidth}`} aria-labelledby="subject-title">
          <div className={styles.panelHeader}>
            <div><p className={styles.panelEyebrow}>SUBJECT COMPARISON</p><h3 id="subject-title">Subject Comparison</h3></div>
            <div className={styles.filters}>
              <label className={styles.filter}><span>Class</span><select value={subjectClassId} onChange={(event) => { setSubjectClassId(event.target.value); setSubjectSection(""); setSubjectLoading(true); setSubjectError(false); }}><option value="">All Classes</option>{options.classes.map((item) => <option key={item.class_id} value={item.class_id}>{item.class_name}</option>)}</select></label>
              <label className={styles.filter}><span>Section</span><select value={subjectSection} onChange={(event) => { setSubjectSection(event.target.value); setSubjectLoading(true); setSubjectError(false); }}><option value="">All Sections</option>{classSections.map((item) => <option key={`${item.class_id}-${item.section_name}`} value={item.section_name}>{item.section_name}</option>)}</select></label>
              <label className={styles.filter}><span>Assessment Type</span><select value={subjectType} onChange={(event) => { setSubjectType(event.target.value); setSubjectLoading(true); setSubjectError(false); }}>{ASSESSMENT_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
            </div>
          </div>
          {subjectLoading ? <EmptyState>Loading subject performance...</EmptyState> : subjectError ? (
            <div className={styles.errorBanner} role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>Subject comparison could not be loaded. Change a filter to retry.</span>
            </div>
          ) : subjectData.length === 0 ? <EmptyState>No subjects have valid assessment results for the selected filters.</EmptyState> : (
            <div className={styles.subjectChart}>
              <ResponsiveContainer
                width="100%"
                height="100%"
                minWidth={0}
                initialDimension={{ width: 640, height: 270 }}
              >
                <BarChart data={subjectData} barSize={18} barGap={5} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                  <CartesianGrid vertical={false} stroke="rgba(148,163,184,.13)" strokeDasharray="4 5" />
                  <XAxis dataKey="subject" tick={{ fill: "#cbd5e1", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: "#8794b1", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="pass_percentage" name="Pass" fill="#34d399" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="fail_percentage" name="Fail" fill="#fb7185" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className={`${styles.panel} ${styles.fullWidth}`} aria-labelledby="attention-title">
          <div className={styles.panelHeader}>
            <div><p className={styles.panelEyebrow}>STUDENT SUPPORT</p><h3 id="attention-title">Students Requiring Attention</h3><p className={styles.tagline}>Find students by subject-wise academic performance using your selected percentage range.</p></div>
          </div>
          <div className={styles.supportFilters}>
            <label className={styles.filter}><span>Class</span><select value={supportClassId} onChange={(event) => { setSupportClassId(event.target.value); setSupportSection(""); setSupportSubject(""); }}><option value="">Select class</option>{options.classes.map((item) => <option key={item.class_id} value={item.class_id}>{item.class_name}</option>)}</select></label>
            <label className={styles.filter}><span>Section</span><select value={supportSection} onChange={(event) => setSupportSection(event.target.value)}><option value="">All Sections</option>{supportSections.map((item) => <option key={`${item.class_id}-${item.section_name}`} value={item.section_name}>{item.section_name}</option>)}</select></label>
            <label className={styles.filter}><span>Subject</span><select value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)}><option value="">All Subjects</option>{supportSubjects.map((item) => <option key={`${item.class_id}-${item.normalized_name}`} value={item.subject_name}>{item.subject_name}</option>)}</select></label>
            <label className={`${styles.filter} ${styles.rangeFilter}`}><span>Min %</span><input type="number" min="0" max="100" step="0.01" value={supportMinPercentage} onChange={(event) => setSupportMinPercentage(event.target.value)} aria-label="Minimum academic percentage" /></label>
            <label className={`${styles.filter} ${styles.rangeFilter}`}><span>Max %</span><input type="number" min="0" max="100" step="0.01" value={supportMaxPercentage} onChange={(event) => setSupportMaxPercentage(event.target.value)} aria-label="Maximum academic percentage" /></label>
            <button type="button" className={styles.applyButton} disabled={(!supportClassId && !supportSection && !supportSubject) || !supportMinPercentage || !supportMaxPercentage || Number(supportMinPercentage) > Number(supportMaxPercentage) || Number(supportMinPercentage) < 0 || Number(supportMaxPercentage) > 100} onClick={applySupport}>Apply Filters</button>
            <button type="button" className={styles.clearButton} onClick={clearSupport}>Clear Filters</button>
          </div>

          {!supportApplied ? <EmptyState>Apply filters to view students requiring attention.</EmptyState> : supportLoading ? <EmptyState>Loading students...</EmptyState> : supportError ? (
            <div className={styles.errorBanner} role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>Student support data could not be loaded. Reapply the filters to retry.</span>
            </div>
          ) : supportData.items.length === 0 ? <EmptyState>No students match the selected filters.</EmptyState> : (
            <>
              <div className={styles.tableWrap}>
                <table className={styles.supportTable}>
                  <thead><tr><th>Student Name</th><th>Admission No.</th><th>Roll No.</th><th>Section</th><th>Subject</th><th>Academic %</th></tr></thead>
                  <tbody>{supportData.items.map((student) => <tr key={`${student.student_id}-${student.subject}`}><td>{student.student_name}</td><td>{student.admission_no || " - "}</td><td>{student.roll_no || " - "}</td><td>{student.section || " - "}</td><td>{student.subject || " - "}</td><td>{formatMetric(number(student.academic_percentage), true)}</td></tr>)}</tbody>
                </table>
              </div>
              <div className={styles.pagination}>
                <button type="button" disabled={supportData.page <= 1} onClick={() => fetchSupport(supportData.page - 1)}>Previous</button>
                <span>Page {supportData.page} of {Math.max(supportData.pages, 1)}</span>
                <button type="button" disabled={supportData.page >= supportData.pages} onClick={() => fetchSupport(supportData.page + 1)}>Next</button>
              </div>
            </>
          )}
        </section>

        {/* <section className={`${styles.panel} ${styles.fullWidth}`} aria-labelledby="alerts-title">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>SCHOOL-WIDE UPDATES</p>
              <h3 id="alerts-title">School alerts and insights</h3>
            </div>
          </div>
          {loading ? (
            <EmptyState>Loading notification summary...</EmptyState>
          ) : unread === null ? (
            <EmptyState>Notification summary is not available.</EmptyState>
          ) : unread > 0 ? (
            <div className={styles.alertItem}>
              <div className={styles.alertIcon}>
                <Bell size={18} aria-hidden="true" />
              </div>
              <div className={styles.alertText}>
                <strong>{formatMetric(unread)} unread notifications</strong>
                <p>Review the latest school updates and notices.</p>
              </div>
              <Link className={styles.alertLink} href="/notifications">
                View notifications
              </Link>
            </div>
          ) : (
            <EmptyState icon={Bell}>There are no unread notification alerts.</EmptyState>
          )}
        </section> */}
      </div>
    </main>
  );
}


