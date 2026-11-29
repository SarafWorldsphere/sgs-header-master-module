"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  BookOpen,
  GraduationCap,
  Info,
  Percent,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import styles from "./DashboardSection.module.css";

const PIE_COLORS = {
  Pass: "#34d399",
  Fail: "#fb7185",
};

function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function useCountUp(value) {
  const [displayValue, setDisplayValue] = useState(null);

  useEffect(() => {
    if (value === null) return undefined;

    const startTime = window.performance.now();
    let frameId;
    const animate = (time) => {
      const progress = Math.min((time - startTime) / 650, 1);
      setDisplayValue(value * progress);
      if (progress < 1) frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frameId);
  }, [value]);

  return value === null ? null : displayValue ?? 0;
}

function formatMetric(value, percentage = false) {
  if (value === null) return "—";
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: percentage ? 2 : 0,
  }).format(value);
  return percentage ? `${formatted}%` : formatted;
}

function EmptyState({ icon: Icon = Info, children }) {
  return (
    <div className={styles.emptyState} role="status">
      <Icon size={20} aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, percentage, loading }) {
  const numericValue = toNumber(value);
  const animatedValue = useCountUp(numericValue);

  return (
    <article className={styles.metricCard}>
      <div className={styles.metricIcon} aria-hidden="true">
        <Icon size={19} />
      </div>
      <div className={styles.metricContent}>
        <p>{label}</p>
        <strong aria-live="polite">
          {loading
            ? "Loading"
            : formatMetric(animatedValue === null ? numericValue : animatedValue, percentage)}
        </strong>
      </div>
    </article>
  );
}

function ChartTooltip({ active, payload, label, formatter }) {
  if (!active || !payload?.length) return null;

  return (
    <div className={styles.tooltip}>
      {label && <strong>{label}</strong>}
      {payload.map((item) => (
        <p key={item.dataKey}>
          <span style={{ backgroundColor: item.color }} />
          {formatter(item.value, item.dataKey, item.name)}
        </p>
      ))}
    </div>
  );
}

export default function DashboardSection({
  dashboardSummary = {},
  performanceData = [],
  pieData = [],
  loading = false,
  error = "",
  unreadCount = null,
}) {
  const [period, setPeriod] = useState("monthly");
  const summary = dashboardSummary || {};
  const validPieData = pieData
    .map((item) => ({
      name: item?.name,
      value: toNumber(item?.value),
    }))
    .filter((item) => item.name && item.value !== null && item.value > 0);
  const hasPieData = validPieData.length > 0;

  const classRows = performanceData
    .filter((item) => item && item.class_name)
    .map((item) => ({
      ...item,
      classLabel: item.section_name
        ? `${item.class_name} - ${item.section_name}`
        : item.class_name,
      passValue: toNumber(item.pass_percentage),
      failValue: toNumber(item.fail_percentage),
      averageValue: toNumber(item.percentage),
    }));
  const hasClassPassFail =
    classRows.length > 0 &&
    classRows.every((item) => item.passValue !== null && item.failValue !== null);
  const classChartData = classRows
    .filter((item) =>
      hasClassPassFail
        ? item.passValue !== null && item.failValue !== null
        : item.averageValue !== null
    )
    .map((item) => ({
      classLabel: item.classLabel,
      pass_percentage: item.passValue,
      fail_percentage: item.failValue,
      average_score: item.averageValue,
    }));
  const unread = toNumber(unreadCount);

  return (
    <main className={styles.dashboard}>
      <div className={styles.pageHeading}>
        <p className={styles.eyebrow}>HEADMASTER PORTAL</p>
        <h2>School dashboard</h2>
        <p className={styles.description}>
          A clear overview of school performance and priorities.
        </p>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>Dashboard data could not be loaded: {error}</span>
        </div>
      )}

      <section className={styles.metrics} aria-label="School key performance indicators">
        <MetricCard
          icon={Users}
          label="Total students"
          value={summary.total_students}
          loading={loading}
        />
        <MetricCard
          icon={GraduationCap}
          label="Total teachers"
          value={summary.total_teachers}
          loading={loading}
        />
        <MetricCard
          icon={Percent}
          label="Overall pass percentage"
          value={summary.pass_percentage}
          percentage
          loading={loading}
        />
        <MetricCard
          icon={BookOpen}
          label="Total classes"
          value={summary.total_classes}
          loading={loading}
        />
      </section>

      <div className={styles.analysisStack}>
        <section className={styles.panel} aria-labelledby="pass-fail-title">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>ASSESSMENT OUTCOME</p>
              <h3 id="pass-fail-title">Overall school pass vs fail</h3>
            </div>
          </div>
          {loading ? (
            <EmptyState>Loading pass and fail totals...</EmptyState>
          ) : !hasPieData ? (
            <EmptyState>No pass/fail results are available yet.</EmptyState>
          ) : (
            <div className={styles.donutLayout}>
              <div className={styles.donutChart}>
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                  initialDimension={{ width: 300, height: 230 }}
                >
                  <PieChart>
                    <Pie
                      data={validPieData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={68}
                      outerRadius={104}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {validPieData.map((item, index) => (
                        <Cell
                          key={`${item.name}-${index}`}
                          fill={PIE_COLORS[item.name] || "#818cf8"}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <ChartTooltip
                          formatter={(value, key, name) =>
                            `${name || key}: ${formatMetric(toNumber(value))}`
                          }
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className={styles.donutLegend} aria-label="Pass and fail totals">
                {validPieData.map((item, index) => (
                  <div className={styles.legendItem} key={`${item.name}-legend-${index}`}>
                    <span
                      className={styles.legendDot}
                      style={{ backgroundColor: PIE_COLORS[item.name] || "#818cf8" }}
                    />
                    <span>{item.name}</span>
                    <strong>{formatMetric(item.value)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="trend-title">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>SCHOOL-WIDE TREND</p>
              <h3 id="trend-title">Monthly school performance trend</h3>
            </div>
            <div className={styles.filters}>
              <label className={styles.filter}>
                <span>Period</span>
                <select
                  value={period}
                  onChange={(event) => setPeriod(event.target.value)}
                  aria-label="Performance trend period"
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </label>
              <label className={`${styles.filter} ${styles.disabledFilter}`}>
                <span>Assessment type</span>
                <select value="" disabled aria-label="Assessment type unavailable">
                  <option value="">Not available</option>
                </select>
              </label>
            </div>
          </div>
          <div className={styles.emptyChart}>
            <EmptyState>
              Historical {period} trend data is not included in the current dashboard response.
            </EmptyState>
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="class-title">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>CLASS COMPARISON</p>
              <h3 id="class-title">Class-wise performance</h3>
            </div>
          </div>
          {loading ? (
            <div className={styles.emptyChart}>
              <EmptyState>Loading class performance...</EmptyState>
            </div>
          ) : classChartData.length === 0 ? (
            <div className={styles.emptyChart}>
              <EmptyState>No class performance results are available yet.</EmptyState>
            </div>
          ) : (
            <>
              <div className={styles.classChart}>
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                  initialDimension={{ width: 700, height: 305 }}
                >
                  <BarChart
                    data={classChartData}
                    margin={{ top: 10, right: 12, bottom: 42, left: 0 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="rgba(148, 163, 184, 0.13)"
                      strokeDasharray="4 5"
                    />
                    <XAxis
                      dataKey="classLabel"
                      tick={{ fill: "#aab6d0", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      angle={-22}
                      textAnchor="end"
                      interval={0}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: "#8794b1", fontSize: 11 }}
                      tickFormatter={(value) => `${value}%`}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      content={
                        <ChartTooltip
                          formatter={(value, key) => {
                            const label = {
                              pass_percentage: "Pass",
                              fail_percentage: "Fail",
                              average_score: "Average score",
                            }[key] || key;
                            return `${label}: ${formatMetric(toNumber(value), true)}`;
                          }}
                        />
                      }
                    />
                    {hasClassPassFail ? (
                      <>
                        <Bar
                          dataKey="pass_percentage"
                          name="Pass"
                          fill="#34d399"
                          radius={[5, 5, 0, 0]}
                        />
                        <Bar
                          dataKey="fail_percentage"
                          name="Fail"
                          fill="#fb7185"
                          radius={[5, 5, 0, 0]}
                        />
                      </>
                    ) : (
                      <Bar
                        dataKey="average_score"
                        name="Average score"
                        fill="#818cf8"
                        radius={[5, 5, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className={styles.chartNote}>
                {hasClassPassFail
                  ? "Pass and fail percentages use a 35% marks threshold."
                  : "Showing the available average score until class pass/fail values are returned."}
              </div>
              <div className={styles.chartLegend}>
                {hasClassPassFail ? (
                  <>
                    <span><i className={styles.passDot} />Pass percentage</span>
                    <span><i className={styles.failDot} />Fail percentage</span>
                  </>
                ) : (
                  <span><i className={styles.averageDot} />Average score</span>
                )}
              </div>
            </>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="subject-title">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>SUBJECT COMPARISON</p>
              <h3 id="subject-title">Subject-wise performance</h3>
            </div>
          </div>
          <div className={styles.emptyChart}>
            <EmptyState>
              Subject-level pass and fail results are not included in the current dashboard response.
            </EmptyState>
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="attention-title">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>STUDENT SUPPORT</p>
              <h3 id="attention-title">Students requiring attention</h3>
            </div>
          </div>
          <EmptyState icon={Info}>
            Student risk and support indicators are not available in the current dashboard response.
          </EmptyState>
        </section>

        <section className={styles.panel} aria-labelledby="alerts-title">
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
        </section>
      </div>
    </main>
  );
}
