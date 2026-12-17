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

const DEFAULT_ROLES = [{ value: "all", label: "All roles" }];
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
  const [roleOptions, setRoleOptions] = useState(DEFAULT_ROLES);
  const [selectedUser, setSelectedUser] = useState(null);
  const [userHistory, setUserHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [recentPage, setRecentPage] = useState(1);
  const PAGE_SIZE = 20;
  const RECENT_PAGE_SIZE = 20;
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
      const selectedRoles = role === "all" ? roleOptions.filter(x => x.value !== "all") : roleOptions.filter(x => x.value === role);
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
  }, [role, status, days, roleOptions]);

  const loadRoles = useCallback(async () => {
    try {
      const response = await api.get("/headmaster/platform-activity/roles");
      const list = rows(response.data, "roles").map(x => ({ value: x.role_name, label: x.role_name }));
      setRoleOptions([{ value: "all", label: "All roles" }, ...list]);
    } catch (e) { console.error("Unable to load tenant roles", e); }
  }, []);
  const openHistory = async (u) => {
    setSelectedUser(u); setUserHistory([]); setHistoryLoading(true);
    try {
      const response = await api.get(`/headmaster/platform-activity/users/${encodeURIComponent(u.user_id)}/history?role=${encodeURIComponent(u.role_name || u._role || role)}&days=3650&identifier=${encodeURIComponent(u.login_identifier || "")}&user_name=${encodeURIComponent(nameOf(u))}`);
      setUserHistory(rows(response.data, "history"));
    } catch (e) { setError(e?.response?.data?.detail || "Unable to load user history"); }
    finally { setHistoryLoading(false); }
  };
  useEffect(() => { load(); loadRoles(); }, [load, loadRoles]);
  useEffect(() => { if (tab === "users") loadUsers(); }, [tab, loadUsers]);
  useEffect(() => { setPage(1); }, [role, status, days, search]);
  useEffect(() => { setRecentPage(1); }, [days]);

  const totalUsers = counts.reduce((n, x) => n + Number(x.total || 0), 0);
  const activeUsers = counts.reduce((n, x) => n + Number(x.active || 0), 0);
  const inactiveUsers = Math.max(0, totalUsers - activeUsers);
  const visibleUsers = useMemo(() => users.filter(u => [nameOf(u), u.user_id, u.role_name, u.class_name, u.section, u.login_identifier].some(v => String(v || "").toLowerCase().includes(search.toLowerCase()))), [users, search]);
  const totalPages = Math.max(1, Math.ceil(visibleUsers.length / PAGE_SIZE));
  const pageUsers = visibleUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const recentTotalPages = Math.max(1, Math.ceil(events.length / RECENT_PAGE_SIZE));
  const pageEvents = events.slice((recentPage - 1) * RECENT_PAGE_SIZE, recentPage * RECENT_PAGE_SIZE);
  const selectedRole = role === "all" ? "all" : role.toLowerCase().replaceAll("_", " ");
  const userHeaders = selectedRole === "student"
    ? ["Student Name", "Student ID", "Class", "Section", "Last Login", "Login Count"]
    : selectedRole === "parent"
      ? ["Parent Name", "Parent ID", "Child Class", "Child Section", "Phone", "Last Login", "Login Count"]
      : ["User Name", selectedRole === "all" ? "Role" : selectedRole.includes("faculty") || selectedRole.includes("teacher") ? "Teacher ID" : selectedRole.includes("headmaster") ? "Headmaster ID" : "Admin ID", ...(selectedRole === "all" ? ["Role Details"] : ["Email / Phone"]), "Last Login", "Login Count"];
  const userRows = pageUsers.map(u => {
    const clickableName = <button type="button" className={styles.userNameCell} onClick={() => openHistory(u)}><span>{nameOf(u)}</span></button>;
    if (selectedRole === "student") return [clickableName, u.user_id || "-", u.class_name || "-", u.section || "-", dateFmt(u.last_login), fmt(u.logins_in_period)];
    if (selectedRole === "parent") return [clickableName, u.user_id || "-", u.class_name || "-", u.section || "-", u.login_identifier || "-", dateFmt(u.last_login), fmt(u.logins_in_period)];
    if (selectedRole === "all") return [clickableName, u.role_name || "-", u.class_name ? `${u.class_name}${u.section ? ` / ${u.section}` : ""}` : (u.login_identifier || "-"), dateFmt(u.last_login), fmt(u.logins_in_period)];
    return [clickableName, u.user_id || "-", u.login_identifier || "-", dateFmt(u.last_login), fmt(u.logins_in_period)];
  });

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
        <DailyTrendChart data={trend}/>
      </section>
    </>}

    {tab === "users" && <section className={styles.panel}>
      <div className={styles.panelHeading}><div><h2><Users size={19}/> User Activity</h2><p>Active means at least one login in the selected period.</p></div><span className={styles.subtleBadge}>{visibleUsers.length} users</span></div>
      <div className={styles.filters}>
        <div className={styles.filterField}><label>Status</label><div className={styles.selectWrap}><select value={status} onChange={e => setStatus(e.target.value)}><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div></div>
        <div className={styles.filterField}><label>Role</label><div className={styles.selectWrap}><select value={role} onChange={e => setRole(e.target.value)}>{roleOptions.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</select></div></div>
        <div className={styles.searchField}><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, ID, role..."/></div>
      </div>
      <DataTable loading={loading} headers={userHeaders} rows={userRows} empty="No users found for the selected filters."/>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",padding:"14px 4px"}}>
        <span style={{fontSize:13,color:"#64748b"}}>Showing {visibleUsers.length ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, visibleUsers.length)} of {visibleUsers.length} users</span>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <button type="button" className={styles.refreshButton} disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</button>
          <span style={{fontSize:13,color:"#475569"}}>Page {page} of {totalPages}</span>
          <button type="button" className={styles.refreshButton} disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next</button>
        </div>
      </div>
      {selectedUser && <><div onClick={() => setSelectedUser(null)} style={{position:"fixed",inset:0,background:"rgba(15,23,42,.38)",zIndex:1000}}/><aside role="dialog" aria-modal="true" aria-label="User activity history" style={{position:"fixed",top:0,right:0,height:"100vh",width:"min(760px,94vw)",background:"#0b172a",color:"#e5edf9",zIndex:1001,boxShadow:"-12px 0 36px rgba(0,0,0,.42)",padding:24,overflowY:"auto",borderLeft:"1px solid #263750"}}><div className={styles.panelHeading}><div><h2>{nameOf(selectedUser)} — Activity History</h2><p>{selectedUser.role_name || role} · ID: {selectedUser.user_id}</p></div><button className={styles.refreshButton} onClick={() => setSelectedUser(null)}><X size={16}/> Close</button></div>{historyLoading ? <div className={styles.empty}>Loading login history...</div> : <DataTable headers={["Login Method","Date & Time"]} rows={userHistory.map(h => [h.login_method || "-",dateFmt(h.created_at)])} empty="No login history found for this user in this tenant."/>}</aside></>}
    </section>}

    {tab === "recent" && <section className={styles.panel}>
      <div className={styles.panelHeading}><div><h2><Clock size={19}/> Recent Activity</h2><p>Latest recorded logins and activity events.</p></div><span className={styles.subtleBadge}>{events.length} events loaded</span></div>
      <DataTable loading={loading} headers={["User Name", "Role", "Activity", "Login Method", "Page", "Date & Time"]} rows={pageEvents.map(e => [e.user_name || e.user_id || "Unknown user", e.role_name || "-", String(e.activity_type || "event").replaceAll("_", " "), e.login_method || "-", e.page_path || "-", dateFmt(e.created_at)])} empty="No recent activity recorded for this period."/>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",padding:"14px 4px"}}>
        <span style={{fontSize:13,color:"#64748b"}}>Showing {events.length ? (recentPage - 1) * RECENT_PAGE_SIZE + 1 : 0}–{Math.min(recentPage * RECENT_PAGE_SIZE, events.length)} of {events.length} records</span>
        <div style={{display:"flex",alignItems:"center",gap:8}}><button type="button" className={styles.refreshButton} disabled={recentPage <= 1} onClick={() => setRecentPage(p => Math.max(1,p-1))}>Previous</button><span style={{fontSize:13,color:"#475569"}}>Page {recentPage} of {recentTotalPages}</span><button type="button" className={styles.refreshButton} disabled={recentPage >= recentTotalPages} onClick={() => setRecentPage(p => Math.min(recentTotalPages,p+1))}>Next</button></div>
      </div>
    </section>}
    <footer className={styles.footer}><span><School size={15}/> Headmaster Dashboard</span><span>Platform Activity · Live API data</span></footer>
  </main>;
}

function Kpi({icon,label,value}) { return <div className={styles.kpiCard}><span className={`${styles.kpiIcon} ${styles.blue}`}>{icon}</span><div><span className={styles.kpiLabel}>{label}</span><strong className={styles.kpiValue}>{fmt(value)}</strong><span className={styles.kpiHint}>Selected period: login activity</span></div></div>; }
function DataTable({headers,rows,loading,empty}) { return <div className={styles.tableScroll}><table className={styles.table}><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{loading ? <tr><td colSpan={headers.length} className={styles.tableMessage}>Loading data...</td></tr> : rows.length ? rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>) : <tr><td colSpan={headers.length} className={styles.tableMessage}>{empty}</td></tr>}</tbody></table></div>; }


function DailyTrendChart({ data }) {
  if (!data?.length) return <div className={styles.empty}>No login data for this period.</div>;
  const max = Math.max(1, ...data.map(d => Number(d.login_count || 0)));
  const points = data.map((d, i) => {
    const x = data.length === 1 ? 467 : 64 + (i * 806) / (data.length - 1);
    const y = 205 - (Number(d.login_count || 0) / max) * 160;
    return { ...d, x, y };
  });
  const polyline = points.map(p => `${p.x},${p.y}`).join(" ");
  return <div style={{width:"100%",padding:"12px 8px 4px"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8,color:"#64748b",fontSize:12}}><span>Unique login users</span><span>Daily trend</span></div>
    <svg viewBox="0 0 900 315" role="img" aria-label="Daily unique login users trend; dates on horizontal axis and unique users on vertical axis" style={{width:"100%",height:"auto",display:"block",overflow:"visible"}}>
      {[45,85,125,165,205].map((y,i) => {
        const value = Math.round(((205-y)/160)*max);
        return <g key={y}><line x1="64" x2="870" y1={y} y2={y} stroke="#26364d" strokeWidth="1" strokeDasharray="4 6"/><text x="52" y={y+4} textAnchor="end" fontSize="11" fill="#94a3b8">{value}</text></g>;
      })}
      <line x1="64" y1="35" x2="64" y2="205" stroke="#64748b" strokeWidth="1.2"/>
      <line x1="64" y1="205" x2="870" y2="205" stroke="#64748b" strokeWidth="1.2"/>
      <polyline points={points.map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#4f8df7" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
      {points.map((p,i) => <g key={p.activity_date || i}><circle cx={p.x} cy={p.y} r="6" fill="#0b172a" stroke="#70a7ff" strokeWidth="3"/><text x={p.x} y={Math.max(22,p.y-13)} textAnchor="middle" fontSize="12" fill="#d8e5f8">{fmt(p.login_count)}</text></g>)}
      <text x="467" y="304" textAnchor="middle" fontSize="12" fill="#cbd5e1">Date</text>
      <text x="14" y="125" textAnchor="middle" fontSize="12" fill="#cbd5e1" transform="rotate(-90 14 125)">Unique Users Count</text>
      {points.map((p,i)=><text key={`${p.activity_date}-${i}`} x={p.x} y="222" textAnchor="end" fontSize={data.length > 30 ? "8" : "10"} fill="#94a3b8" transform={`rotate(-45 ${p.x} 222)`}>{new Date(`${p.activity_date}T00:00:00`).toLocaleDateString("en-IN",{day:"2-digit",month:"short"})}</text>)}
    </svg>
  </div>;
}
