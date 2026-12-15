"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { API_BASE_URL } from "@/services/api";
import { Activity, Users, UserCheck, UserX, RefreshCw, Search, X, Clock, ChevronRight, School } from "lucide-react";
import styles from "./page.module.css";

const api = axios.create({ baseURL: API_BASE_URL, timeout: 30000 });
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const ROLES = [
  { value: "all", label: "All roles" },
  { value: "student", label: "Students" },
  { value: "parent", label: "Parents" },
  { value: "faculty", label: "Teachers" },
  { value: "headmaster", label: "Headmaster" },
];
const rows = (data, key) => Array.isArray(data?.[key]) ? data[key] : [];
const fmt = (v) => Number(v || 0).toLocaleString("en-IN");
const dateFmt = (v) => v ? new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "No login recorded";
const nameOf = (u) => u.user_name || u.full_name || "Unknown user";

export default function PlatformActivityPage() {
  const [tab, setTab] = useState("recent");
  const [days, setDays] = useState("7");
  const [summary, setSummary] = useState({});
  const [counts, setCounts] = useState([]);
  const [trend, setTrend] = useState([]);
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState([]);
  const [status, setStatus] = useState("all");
  const [role, setRole] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const [userHistory, setUserHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [overviewRes, countsRes, eventsRes] = await Promise.all([
        api.get(`/headmaster/platform-activity?days=${days}&include_test_data=false`),
        api.get(`/headmaster/platform-activity/user-counts?days=${days}`),
        api.get(`/headmaster/platform-activity/recent-events?limit=100&days=${days}&include_test_data=false`),
      ]);
      const o = overviewRes.data || {};
      setSummary(o.summary || {});
      setTrend(rows(o, "daily_login_trend"));
      setCounts(rows(countsRes.data, "counts"));
      setEvents(rows(eventsRes.data, "events"));
    } catch (e) { setError(e?.response?.data?.detail || e.message || "Unable to load platform activity"); }
    finally { setLoading(false); }
  }, [days]);

  const loadUsers = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const selectedRoles = role === "all" ? ROLES.filter(x => x.value !== "all") : ROLES.filter(x => x.value === role);
      const results = await Promise.all(selectedRoles.map(async r => {
        const endpoint = status === "inactive" ? "inactive-users" : "users";
        const url = `/headmaster/platform-activity/${endpoint}?role=${r.value}&days=${days}`;
        const response = await api.get(url);
        return rows(response.data, "users").map(u => ({ ...u, role_name: u.role_name || r.label, _role: r.value }));
      }));
      const merged = results.flat();
      setUsers(status === "active" ? merged.filter(u => Number(u.logins_in_period || 0) > 0) : merged);
    } catch (e) { setError(e?.response?.data?.detail || e.message || "Unable to load users"); setUsers([]); }
    finally { setLoading(false); }
  }, [role, status, days]);

  const openUserHistory = useCallback(async (user) => {
    setSelectedUser(user);
    setUserHistory([]);
    setHistoryError("");
    setHistoryLoading(true);

    try {
      const userRole = user._role || String(user.role_name || "").toLowerCase();
      const activityUserId = user.activity_user_id || user.user_id;
      const response = await api.get(
        `/headmaster/platform-activity/users/${encodeURIComponent(activityUserId)}/history?role=${encodeURIComponent(userRole)}&days=90`
      );
      setUserHistory(rows(response.data, "history"));
    } catch (e) {
      setHistoryError(e?.response?.data?.detail || e.message || "Unable to load user history");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const closeUserHistory = () => {
    setSelectedUser(null);
    setUserHistory([]);
    setHistoryError("");
  };

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (tab === "users") loadUsers(); }, [tab, loadUsers]);

  const totalUsers = counts.reduce((n, x) => n + Number(x.total || 0), 0);
  const activeUsers = counts.reduce((n, x) => n + Number(x.active || 0), 0);
  const inactiveUsers = Math.max(0, totalUsers - activeUsers);

  const chartData = useMemo(() => {
    const sorted = [...trend].sort(
      (a, b) => new Date(a.activity_date) - new Date(b.activity_date)
    );
    const max = Math.max(1, ...sorted.map(d => Number(d.login_count || 0)));

    return sorted.map((d, i) => ({
      ...d,
      count: Number(d.login_count || 0),
      x: sorted.length === 1 ? 450 : 65 + (i / (sorted.length - 1)) * 790,
      y: 225 - (Number(d.login_count || 0) / max) * 180,
      label: new Date(d.activity_date).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short"
      })
    }));
  }, [trend]);

  const chartMax = Math.max(1, ...chartData.map(d => d.count));
  const chartPath = chartData
    .map((point, i) => `${i === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");

  const visibleUsers = useMemo(() => users.filter(u => [nameOf(u), u.user_id, u.role_name, u.class_name, u.section].some(v => String(v || "").toLowerCase().includes(search.toLowerCase()))), [users, search]);

  return <main className={styles.page}>
    <header className={styles.header}>
      <div className={styles.heading}><div className={styles.eyebrow}><Activity size={15}/> PLATFORM ANALYTICS</div><h1>Platform Activity</h1><p>Monitor user logins and platform activity.</p></div>
      <button className={styles.refreshButton} onClick={load} disabled={loading}><RefreshCw size={16}/> Refresh</button>
    </header>
    <nav className={styles.sectionTabs}>
      {[ ["recent", "Recent Activity"], ["overview", "Overview"], ["users", "User Activity"] ].map(([id, label]) => <button key={id} className={`${styles.sectionTab} ${tab === id ? styles.sectionTabActive : ""}`} onClick={() => setTab(id)}>{label}</button>)}
    </nav>
    <div className={styles.filters}>
      <div className={styles.filterField}><label>Period</label><div className={styles.selectWrap}><select value={days} onChange={e => setDays(e.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></div></div>
    </div>
    {error && <div className={styles.errorBanner}>{error}</div>}

    {tab === "overview" && <>
      <section className={styles.kpiGrid}>
        <Kpi icon={<Users/>} label="Total Users" value={totalUsers}/>
        <Kpi icon={<UserCheck/>} label="Active Users" value={activeUsers}/>
        <Kpi icon={<UserX/>} label="Inactive Users" value={inactiveUsers}/>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHeading}><div><h2><Activity size={19}/> Daily Unique Login Users</h2><p>Distinct users who logged in each day.</p></div></div>
        <div className={styles.dailyChart}>
      {chartData.length ? (
        <div className={styles.lineChartWrap}>
          <svg className={styles.lineChartSvg} viewBox="0 0 900 285" role="img" aria-label="Daily unique login users line chart">
            {[45, 135, 225].map((y, i) => (
              <g key={y}>
                <line x1="58" y1={y} x2="865" y2={y} className={styles.chartGridLine} />
                <text x="45" y={y + 4} textAnchor="end" className={styles.chartAxisText}>
                  {i === 0 ? chartMax : i === 1 ? Math.round(chartMax / 2) : 0}
                </text>
              </g>
            ))}
            <path d={chartPath} className={styles.chartLine} />
            {chartData.map((point, i) => (
              <g key={point.activity_date || i}>
                <circle cx={point.x} cy={point.y} r="5" className={styles.chartPoint}>
                  <title>{`${point.label}: ${point.count} users`}</title>
                </circle>
                <text x={point.x} y="253" textAnchor="middle" className={styles.chartAxisText}>
                  {point.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      ) : (
        <div className={styles.empty}>No login data for this period.</div>
      )}
    </div>
  </section>
    </>}

    {tab === "users" && <section className={styles.panel}>
      <div className={styles.panelHeading}><div><h2><Users size={19}/> User Activity</h2><p>Active means at least one login in the selected period.</p></div><span className={styles.subtleBadge}>{visibleUsers.length} users</span></div>
      <div className={styles.filters}>
        <div className={styles.filterField}><label>Status</label><div className={styles.selectWrap}><select value={status} onChange={e => setStatus(e.target.value)}><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div></div>
        <div className={styles.filterField}><label>Role</label><div className={styles.selectWrap}><select value={role} onChange={e => setRole(e.target.value)}>{ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</select></div></div>
        <div className={styles.searchField}><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, ID, role..."/></div>
      </div>
      <DataTable loading={loading} headers={["ID", "User", "Role", "Class", "Section", "Last login", "Logins"]} rows={visibleUsers.map(u => [u.user_id, <div className={styles.userNameCell}><button type="button" className={styles.userHistoryLink} onClick={() => openUserHistory(u)}>{nameOf(u)}</button></div>, u.role_name || "-", u.class_name || "-", u.section || "-", dateFmt(u.last_login), fmt(u.logins_in_period)])} empty="No users found for the selected filters."/>
    </section>}

    {tab === "recent" && <section className={styles.panel}>
      <div className={styles.panelHeading}><div><h2><Clock size={19}/> Recent Activity</h2><p>Latest recorded logins and activity events.</p></div><span className={styles.subtleBadge}>{events.length} events</span></div>
      <DataTable loading={loading} headers={["User Name", "Role", "Activity", "Login Method", "Page", "Date & Time"]} rows={events.map(e => [e.user_name || e.user_id || "Unknown user", e.role_name || "-", String(e.activity_type || "event").replaceAll("_", " "), e.login_method || "-", e.page_path || "-", dateFmt(e.created_at)])} empty="No recent activity recorded for this period."/>
    </section>}
    {selectedUser && <div className={styles.drawerBackdrop} onClick={closeUserHistory}>
      <aside className={styles.historyDrawer} onClick={e => e.stopPropagation()}>
        <div className={styles.drawerHeader}>
          <div>
            <span className={styles.drawerEyebrow}>USER ACTIVITY HISTORY</span>
            <h2>{nameOf(selectedUser)}</h2>
            <p>ID: {selectedUser.user_id} · {selectedUser.role_name || selectedUser._role}</p>
          </div>
          <button type="button" className={styles.drawerClose} onClick={closeUserHistory} aria-label="Close history">
            <X size={20}/>
          </button>
        </div>

        <div className={styles.drawerBody}>
          {historyLoading ? (
            <div className={styles.drawerEmpty}>Loading activity history...</div>
          ) : historyError ? (
            <div className={styles.drawerError}>{historyError}</div>
          ) : userHistory.length === 0 ? (
            <div className={styles.drawerEmpty}>No activity history found for this user in the last 90 days.</div>
          ) : (
            <div className={styles.historyTimeline}>
              {userHistory.map((item, index) => (
                <div className={styles.historyItem} key={item.id || item.activity_id || index}>
                  <span className={styles.historyDot}/>
                  <div className={styles.historyContent}>
                    <strong>{String(item.activity_type || "Activity").replaceAll("_", " ")}</strong>
                    <span>{item.login_method || "—"}</span>
                    {item.page_path && <span>Page: {item.page_path}</span>}
                    <time>{dateFmt(item.created_at)}</time>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>}

    <footer className={styles.footer}><span><School size={15}/> SGS Headmaster Dashboard</span><span>Platform Activity Â· Live API data</span></footer>
  </main>;
}

function Kpi({icon,label,value}) { return <div className={styles.kpiCard}><span className={`${styles.kpiIcon} ${styles.blue}`}>{icon}</span><div><span className={styles.kpiLabel}>{label}</span><strong className={styles.kpiValue}>{fmt(value)}</strong><span className={styles.kpiHint}>Selected period: login activity</span></div></div>; }
function DataTable({headers,rows,loading,empty}) { return <div className={styles.tableScroll}><table className={styles.table}><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{loading ? <tr><td colSpan={headers.length} className={styles.tableMessage}>Loading data...</td></tr> : rows.length ? rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>) : <tr><td colSpan={headers.length} className={styles.tableMessage}>{empty}</td></tr>}</tbody></table></div>; }


