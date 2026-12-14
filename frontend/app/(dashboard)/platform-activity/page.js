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

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (tab === "users") loadUsers(); }, [tab, loadUsers]);

  const totalUsers = counts.reduce((n, x) => n + Number(x.total || 0), 0);
  const activeUsers = counts.reduce((n, x) => n + Number(x.active || 0), 0);
  const inactiveUsers = Math.max(0, totalUsers - activeUsers);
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
          {trend.length ? trend.map((d) => <div className={styles.dailyBarItem} key={d.activity_date}><div className={styles.dailyBarValue}>{fmt(d.login_count)}</div><div className={styles.dailyBarTrack}><div className={styles.dailyBar} style={{width:`${Math.max(2, Number(d.login_count || 0) / Math.max(1, ...trend.map(x => Number(x.login_count || 0))) * 100)}%`}}/></div><span>{new Date(d.activity_date).toLocaleDateString("en-IN", {day:"2-digit", month:"short"})}</span></div>) : <div className={styles.empty}>No login data for this period.</div>}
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
      <DataTable loading={loading} headers={["User", "Role", "Class", "Section", "Last login", "Logins"]} rows={visibleUsers.map(u => [<div className={styles.userNameCell}><span>{nameOf(u)}</span><small>ID: {u.user_id}</small></div>, u.role_name || "-", u.class_name || "-", u.section || "-", dateFmt(u.last_login), fmt(u.logins_in_period)])} empty="No users found for the selected filters."/>
    </section>}

    {tab === "recent" && <section className={styles.panel}>
      <div className={styles.panelHeading}><div><h2><Clock size={19}/> Recent Activity</h2><p>Latest recorded logins and activity events.</p></div><span className={styles.subtleBadge}>{events.length} events</span></div>
      <DataTable loading={loading} headers={["User Name", "Role", "Activity", "Login Method", "Page", "Date & Time"]} rows={events.map(e => [e.user_name || e.user_id || "Unknown user", e.role_name || "-", String(e.activity_type || "event").replaceAll("_", " "), e.login_method || "-", e.page_path || "-", dateFmt(e.created_at)])} empty="No recent activity recorded for this period."/>
    </section>}
    <footer className={styles.footer}><span><School size={15}/> SGS Headmaster Dashboard</span><span>Platform Activity · Live API data</span></footer>
  </main>;
}

function Kpi({icon,label,value}) { return <div className={styles.kpiCard}><span className={`${styles.kpiIcon} ${styles.blue}`}>{icon}</span><div><span className={styles.kpiLabel}>{label}</span><strong className={styles.kpiValue}>{fmt(value)}</strong><span className={styles.kpiHint}>Selected period: login activity</span></div></div>; }
function DataTable({headers,rows,loading,empty}) { return <div className={styles.tableScroll}><table className={styles.table}><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{loading ? <tr><td colSpan={headers.length} className={styles.tableMessage}>Loading data...</td></tr> : rows.length ? rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>) : <tr><td colSpan={headers.length} className={styles.tableMessage}>{empty}</td></tr>}</tbody></table></div>; }
