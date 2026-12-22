"use client";

import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import {
  Activity, Users, LogIn,
  Clock, RefreshCw, Search, ChevronDown, AlertCircle,
  School, X
} from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import styles from "./page.module.css";


const platformActivityRequestQueue = (() => {
  const pending = [];
  let active = 0;
  const maxConcurrent = 2;

  const drain = () => {
    while (active < maxConcurrent && pending.length > 0) {
      const { task, resolve, reject } = pending.shift();
      active += 1;

      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          drain();
        });
    }
  };

  return (task) =>
    new Promise((resolve, reject) => {
      pending.push({ task, resolve, reject });
      drain();
    });
})();

const api = axios.create({
  adapter: (config) =>
    platformActivityRequestQueue(() =>
      axios.getAdapter("xhr")(config)
    ),
  baseURL: process.env.NEXT_PUBLIC_API_BASE_URL,
  timeout: 30000,
});

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("token");

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);




const errorMessage = (e) =>
  e?.response?.data?.detail || e?.message || "Unable to load data";

const formatNumber = (value) =>
  Number(value || 0).toLocaleString("en-IN");

const formatDate = (value) => {
  if (!value) return "No matching login";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatTrendDate = (value) => {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value || "");
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};

function UniqueLoginTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className={styles.uniqueLoginTooltip}>
      <strong>{formatTrendDate(label)}</strong>
      <span>{Number(payload[0].value || 0).toLocaleString("en-IN")} unique users</span>
    </div>
  );
}

const getRows = (data, key) =>
  Array.isArray(data?.[key]) ? data[key] : [];

const dashboardNameForRole = (role) => {
  const normalized = String(role || "").toLowerCase();
  if (normalized === "headmaster") return "Headmaster Dashboard";
  if (["faculty", "teacher"].includes(normalized)) return "Faculty Dashboard";
  if (normalized === "student") return "Student Dashboard";
  if (normalized === "parent") return "Parent Dashboard";
  return "Dashboard";
};

export default function PlatformActivityPage() {
  const [activeSection, setActiveSection] = useState("recent");
  const [kpiFilter, setKpiFilter] = useState("all");
  const [userPage, setUserPage] = useState(1);
  const [recentPage, setRecentPage] = useState(1);
  const [userTotals, setUserTotals] = useState({ active: 0, inactive: 0 });
  const [globalTotals, setGlobalTotals] = useState({ total: 0, active: 0, inactive: 0 });
  const [recentTotal, setRecentTotal] = useState(0);
  const pageSize = 20;
  const [classes, setClasses] = useState([]);
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [inactiveUsers, setInactiveUsers] = useState([]);
  const [events, setEvents] = useState([]);
  const [dailyTrend, setDailyTrend] = useState([]);

  const [userRole, setUserRole] = useState("all");
  const [className, setClassName] = useState("");
  const [section, setSection] = useState("");
  const [activityDays, setActivityDays] = useState("7");
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [usersLoading, setUsersLoading] = useState(false);
  const [inactiveLoading, setInactiveLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [historyUser, setHistoryUser] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    api.get("/headmaster/platform-activity/classes")
      .then((response) => setClasses(getRows(response.data, "classes")))
      .catch((e) => setError("Class options: " + errorMessage(e)));
  }, []);
  useEffect(() => {
    api.get("/headmaster/platform-activity/roles")
      .then((response) => {
        setRoles(getRows(response.data, "roles"));
      })
      .catch((e) => {
        setError("Role options: " + errorMessage(e));
      });
  }, []);

  const fetchAllUserPages = useCallback(async (endpoint) => {
    const allRows = [];
    let offset = 0;

    while (true) {
      const params = new URLSearchParams({
        role: userRole,
        days: activityDays,
        limit: "100",
        offset: String(offset),
        search,
      });

      if (className) params.set("class_name", className);
      if (section) params.set("section", section);

      const response = await api.get(
        `/headmaster/platform-activity/${endpoint}?${params.toString()}`
      );
      const rows = getRows(response.data, "users");
      if (!rows.length) break;

      allRows.push(...rows);
      offset += 100;

      // Safety guard against an unexpectedly non-paginating API.
      if (offset > 20000) {
        throw new Error("User list pagination exceeded the safety limit.");
      }
    }

    return allRows;
  }, [userRole, activityDays, search, className, section]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const rows = await fetchAllUserPages("users");
      setUsers(rows);
    } catch (e) {
      setError("Users: " + errorMessage(e));
      setUsers([]);
    } finally {
      setUsersLoading(false);
    }
  }, [fetchAllUserPages]);

  const loadInactive = useCallback(async () => {
    setInactiveLoading(true);
    try {
      const rows = await fetchAllUserPages("inactive-users");
      setInactiveUsers(rows);
    } catch (e) {
      setError("Inactive users: " + errorMessage(e));
      setInactiveUsers([]);
    } finally {
      setInactiveLoading(false);
    }
  }, [fetchAllUserPages]);

    const loadGlobalUserCounts = useCallback(async () => {
    try {
      const response = await api.get(
        `/headmaster/platform-activity/user-counts?days=${activityDays}`
      );

      const counts = getRows(response.data, "counts");

      const totals = counts.reduce(
        (result, item) => ({
          total: result.total + Number(item.total || 0),
          active: result.active + Number(item.active || 0),
          inactive: result.inactive + Number(item.inactive || 0),
        }),
        { total: 0, active: 0, inactive: 0 }
      );

      setGlobalTotals(totals);
    } catch (e) {
      setError("Global user counts: " + errorMessage(e));
    }
  }, [activityDays]);

  const loadDashboardSequence = useCallback(async () => {
    setError("");
    // 1. Recent Activity first
    try {
      const response = await api.get(
        `/headmaster/platform-activity/recent-events?limit=${pageSize}&offset=${(recentPage - 1) * pageSize}&days=${activityDays}&include_test_data=false`
      );

      setEvents(getRows(response.data, "events"));
      setRecentTotal(Number(response.data?.total_count || 0));
    } catch (e) {
      setError("Recent events: " + errorMessage(e));
    }

    try {
      const response = await api.get(`/headmaster/platform-activity?days=${activityDays}&include_test_data=false`);
      setDailyTrend(getRows(response.data, "daily_login_trend"));
    } catch (e) {
      setError("Login trend: " + errorMessage(e));
    }


  // 2. Remaining dashboard APIs
    await loadUsers();
    await loadInactive();
  }, [
    loadUsers,
    loadInactive,
    activityDays,
    userPage,
    recentPage,
  ]);
   useEffect(() => {
    loadGlobalUserCounts();
  }, [loadGlobalUserCounts]);

  useEffect(() => {
    let alive = true;
    setLoading(true);

    loadDashboardSequence().finally(() => {
      if (alive) setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [loadDashboardSequence]);

  useEffect(() => {
    setUserPage(1);
    setRecentPage(1);
  }, [userRole, className, section, activityDays, search, kpiFilter]);

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadDashboardSequence(),
        loadGlobalUserCounts(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };
  const classOptions = classes.map((item) => item.class_name).filter(Boolean);
  const selectedClass = classes.find((item) => item.class_name === className);
  const sectionOptions = selectedClass?.sections || [];

  // Determine status from login count and deduplicate across both API results.
  const baseUsers = Array.from(new Map(
    [...inactiveUsers, ...users].map((user) => [
      `${String(user.role_name || userRole).toLowerCase()}:${user.user_id}`,
      {
        ...user,
        status: Number(user.logins_in_period || 0) > 0 ? "Active" : "Inactive",
      },
    ])
  ).values());
  const searchedUsers = baseUsers.filter((user) =>
    [user.full_name, user.user_id, user.role_name, user.class_name, user.section, user.linked_students, user.assigned_classes, user.assigned_sections]
      .some((value) => String(value || "").toLowerCase().includes(search.toLowerCase()))
  );
  const filteredUsers = searchedUsers
    .filter((user) => kpiFilter === "all" || user.status.toLowerCase() === kpiFilter)
    .filter((user) =>
      [user.full_name, user.user_id, user.role_name].some((value) =>
        String(value || "").toLowerCase().includes(search.toLowerCase())
      )
    );

  const displayedUsers = filteredUsers.slice(
    (userPage - 1) * pageSize,
    userPage * pageSize
  );

  const activityListTotal = filteredUsers.length;

  const openHistory = async (user) => {
    const historyRole = String(user.role_name || userRole).toLowerCase() === "faculty"
      ? "faculty"
      : String(user.role_name || userRole).toLowerCase();
    setSelectedUser(user);
    setHistoryUser(null);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const response = await api.get(
        `/headmaster/platform-activity/users/${encodeURIComponent(user.user_id)}/history?role=${encodeURIComponent(historyRole)}&days=${activityDays}`
      );
      setHistoryUser(response.data?.user || user);
      setHistory(getRows(response.data, "events"));
    } catch (e) {
      setHistoryUser(user);
      setError("User history: " + errorMessage(e));
    } finally {
      setHistoryLoading(false);
    }
  };

  const closeHistory = () => {
    setSelectedUser(null);
    setHistoryUser(null);
    setHistory([]);
  };

  const userCell = (user) => (
    <button className={styles.userButton} onClick={() => openHistory(user)}>
      <span className={styles.avatar}>{String(user.full_name || "?").trim().charAt(0).toUpperCase()}</span>
      <span><strong>{user.full_name || "Unknown user"}</strong><small>ID: {user.user_id}</small></span>
    </button>
  );
  const loginCell = (user) => <span className={user.last_login ? "" : styles.muted}>{formatDate(user.last_login)}</span>;

  const totals = globalTotals;

  const roleTable = {
    student: {
      headers: ["User", "Class", "Section", "Last Login", "Logins"],
      cells: (user) => [userCell(user), user.class_name || "-", user.section || "-", loginCell(user), user.logins_in_period ?? 0],
    },
    parent: {
      headers: ["Parent", "Linked Student(s)", "Last Login", "Logins"],
      cells: (user) => [userCell(user), user.linked_students || "-", loginCell(user), user.logins_in_period ?? 0],
    },
    faculty: {
      headers: ["Teacher", "Assigned Classes", "Assigned Sections", "Last Login", "Logins"],
      cells: (user) => [userCell(user), user.assigned_classes || "-", user.assigned_sections || "-", loginCell(user), user.logins_in_period ?? 0],
    },
    headmaster: {
      headers: ["User", "Last Login", "Logins"],
      cells: (user) => [userCell(user), loginCell(user), user.logins_in_period ?? 0],
    },
    admin: {
      headers: ["User", "Last Login", "Logins"],
      cells: (user) => [userCell(user), loginCell(user), user.logins_in_period ?? 0],
    },
    all: {
      headers: ["User", "Role", "Status", "Last Login", "Logins"],
      cells: (user) => [userCell(user), user.role_name || "-", user.status, loginCell(user), user.logins_in_period ?? 0],
    },
  };
  const normalizedRoleKey = String(userRole || "student").toLowerCase();
  const currentTable = roleTable[
    normalizedRoleKey === "teacher" ? "faculty" : normalizedRoleKey
  ] || roleTable.student;
  const uniqueLoginData = dailyTrend.map((item) => ({
    ...item,
    unique_users: Number(item.login_count || 0),
  }));

 return (
  <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <div className={styles.eyebrow}><Activity size={15} /> PLATFORM ANALYTICS</div>
          <h1>Platform Activity</h1>
          <p>Review recorded users, login status and recent activity.</p>
        </div>
        <button className={styles.refreshButton} onClick={refreshAll} disabled={refreshing}>
          <RefreshCw size={16} className={refreshing ? styles.spin : ""} />
          {refreshing ? "Refreshing..." : "Refresh data"}
        </button>
      </header>

      {error && (
        <div className={styles.errorBanner}>
          <AlertCircle size={18} />
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss error">ï¿½</button>
        </div>
      )}

      {loading && <div className={styles.loadingBar}>Loading platform analytics...</div>}

      <nav className={styles.sectionTabs} aria-label="Platform activity sections">
        {[['recent', 'Recent Activity'], ['overview', 'Overview'], ['users', 'User Activity']].map(([id, label]) => (
          <button key={id} type="button" className={`${styles.sectionTab} ${activeSection === id ? styles.sectionTabActive : ""}`} onClick={() => setActiveSection(id)}>
            {label}
          </button>
        ))}
      </nav>
        
      <div className={styles.periodControl}>
        <label htmlFor="activityDays">Activity period</label>
        <select id="activityDays" value={activityDays} onChange={(e) => setActivityDays(e.target.value)}>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
      </div>  
      {activeSection === "recent" && <section className={styles.panel}>
        
        <div className={styles.panelHeading}>
          <div>
            <h2><Activity size={19} /> Recent Activity</h2>
            <p>Latest recorded login and logout events.</p>
          </div>
          <span className={styles.subtleBadge}>Last {activityDays} days - {events.length} events</span>
        </div>
        <DataTable
          headers={["User", "Role", "Event", "Login Method", "Date & Time"]}
          rows={events.map((event) => [
            <strong key="name">{event.full_name || "Unknown user"}</strong>,
            <span className={styles.pill} key="role">{event.role_name || "-"}</span>,
            <span className={styles.eventType} key="type">{String(event.activity_type || "event").replaceAll("_", " ")}</span>,
            event.login_method || "-",
            formatDate(event.created_at),
          ])}
          empty="No recent events recorded."
        />
        <Pagination page={recentPage} total={recentTotal} pageSize={pageSize} onPageChange={setRecentPage} />
      </section>}

      
      
      {activeSection === "overview" && <>
      <section className={styles.kpiGrid}>
        <Kpi icon={<Users />} label="Total Users" value={totals.total} tone="blue" active={kpiFilter === "all"} onClick={() => { setKpiFilter("all"); setActiveSection("users"); }} />
        <Kpi icon={<LogIn />} label="Active Users" value={totals.active} tone="violet" active={kpiFilter === "active"} onClick={() => { setKpiFilter("active"); setActiveSection("users"); }} />
        <Kpi icon={<Clock />} label="Inactive Users" value={totals.inactive} tone="amber" active={kpiFilter === "inactive"} onClick={() => { setKpiFilter("inactive"); setActiveSection("users"); }} />
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHeading}><div><h2><Activity size={19} /> Daily Unique Login Users</h2><p>Number of distinct users who successfully logged in each day</p></div></div>
        {uniqueLoginData.length ? (
          <div className={styles.uniqueLoginChart}>
            <ResponsiveContainer width="100%" height={285}>
              <ComposedChart data={uniqueLoginData} margin={{ top: 12, right: 12, bottom: 8, left: 8 }}>
                <defs>
                  <linearGradient id="uniqueLoginArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f8df7" stopOpacity={0.34} />
                    <stop offset="100%" stopColor="#4f8df7" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#2a4168" strokeDasharray="3 5" />
                <XAxis dataKey="activity_date" tickFormatter={formatTrendDate} tick={{ fill: "#a9bddb", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "#35517b" }} minTickGap={18} />
                <YAxis allowDecimals={false} tick={{ fill: "#a9bddb", fontSize: 11 }} tickLine={false} axisLine={false} width={34} label={{ value: "Unique users", angle: -90, position: "insideLeft", fill: "#a9bddb", fontSize: 11 }} />
                <Tooltip content={<UniqueLoginTooltip />} cursor={{ stroke: "#6d9fe8", strokeDasharray: "4 4" }} />
                <Area type="monotone" dataKey="unique_users" stroke="none" fill="url(#uniqueLoginArea)" connectNulls />
                <Line type="monotone" dataKey="unique_users" stroke="#3d73d4" strokeWidth={3} dot={{ r: 4, fill: "#3d73d4", stroke: "#ffffff", strokeWidth: 2 }} activeDot={{ r: 6, fill: "#245cb8", stroke: "#ffffff", strokeWidth: 2 }} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : <div className={styles.uniqueLoginEmpty}>No login trend data for this period.</div>}
      </section>
      </>}
      {activeSection === "users" && <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <div>
            <h2><Users size={19} /> User Activity</h2>
            <p>Review users and their most recent recorded login.</p>
          </div>
          <span style={{ marginLeft: "auto", fontWeight: 700, whiteSpace: "nowrap" }}>
            Total Users: {filteredUsers.length}
          </span>
        </div>

        <div className={styles.filters}>
          <div className={styles.filterField}>
            <label htmlFor="statusFilter">Status</label>
            <div className={styles.selectWrap}>
              <select id="statusFilter" value={kpiFilter} onChange={(e) => setKpiFilter(e.target.value)}>
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
              <ChevronDown size={16} />
            </div>
          </div>
          <div className={styles.filterField}>
            <label htmlFor="userRole">Role</label>
            <div className={styles.selectWrap}>
              <select
                id="userRole"
                value={userRole}
                onChange={(e) => setUserRole(e.target.value)}
              >
                <option value="all">All Roles</option>

                {roles.map((role) => (
                  <option key={role.role_id} value={role.role_name}>
                    {role.role_name.charAt(0).toUpperCase() + role.role_name.slice(1)}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} />
            </div>
          </div>

          {userRole === "student" && (
            <>
              <div className={styles.filterField}>
                <label htmlFor="classFilter">Class</label>
                <div className={styles.selectWrap}>
                  <select id="classFilter" value={className} onChange={(e) => {
                    setClassName(e.target.value);
                    setSection("");
                  }}>
                    <option value="">All classes</option>
                    {classOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <ChevronDown size={16} />
                </div>
              </div>
              <div className={styles.filterField}>
                <label htmlFor="sectionFilter">Section</label>
                <div className={styles.selectWrap}>
                  <select id="sectionFilter" value={section} onChange={(e) => setSection(e.target.value)}>
                    <option value="">All sections</option>
                    {sectionOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <ChevronDown size={16} />
                </div>
              </div>
            </>
          )}

          <div className={styles.searchField}>
            <Search size={17} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or user ID..." />
          </div>
        </div>

        <DataTable
          loading={usersLoading || inactiveLoading}
          headers={currentTable.headers}
          rows={displayedUsers.map((user) => currentTable.cells(user))}
          empty="No users match the selected filters."
        />
        <Pagination page={userPage} total={activityListTotal} pageSize={pageSize} onPageChange={setUserPage} />
      </section>
      }

      {selectedUser && (
        <aside className={styles.drawerBackdrop} onClick={closeHistory}>
          <section className={styles.drawer} onClick={(event) => event.stopPropagation()} aria-label="User activity history">
            <div className={styles.drawerHeader}>
              <div>
                <h2>{historyUser?.full_name || selectedUser.full_name || "User history"}</h2>
                <p>{historyUser?.role_name || selectedUser.role_name || "-"} · ID: {historyUser?.user_id || selectedUser.user_id}</p>
                <p>Dashboard: {history.find((event) => event.dashboard_name)?.dashboard_name || dashboardNameForRole(historyUser?.role_name || selectedUser.role_name || userRole)}</p>
                {String(selectedUser.role_name || userRole).toLowerCase() === "student" && <p>Class: {historyUser?.class_name || selectedUser.class_name || "-"} · Section: {historyUser?.section || selectedUser.section || "-"}</p>}
                {String(selectedUser.role_name || userRole).toLowerCase() === "parent" && <p>Linked students: {historyUser?.linked_students || selectedUser.linked_students || "-"}</p>}
                {["faculty", "teacher"].includes(String(selectedUser.role_name || userRole).toLowerCase()) && <p>Assigned classes: {historyUser?.assigned_classes || selectedUser.assigned_classes || "-"} · Sections: {historyUser?.assigned_sections || selectedUser.assigned_sections || "-"}</p>}
              </div>
              <button onClick={closeHistory} aria-label="Close user history"><X size={20} /></button>
            </div>
            {historyLoading ? <div className={styles.tableMessage}>Loading user history...</div> : history.length ? (
              <DataTable
                headers={["Event", "Login method", "Page", "Date & time"]}
                rows={history.map((event) => [
                  String(event.activity_type || "event").replaceAll("_", " "),
                  event.login_method || "-",
                  event.page_path || "-",
                  formatDate(event.created_at),
                ])}
                empty="No recorded history."
              />
            ) : <div className={styles.empty}><Activity size={22} /><span>No recorded activity history for this period.</span></div>}
            {!historyLoading && history.length > 0 && !history.some((event) => String(event.activity_type).toLowerCase() === "page_view") && (
              <p className={styles.historyNote}>No page-view events are recorded for this period.</p>
            )}
            {!historyLoading && history.length > 0 && !history.some((event) => String(event.activity_type).toLowerCase() === "logout") && (
              <p className={styles.historyNote}>No logout events are recorded for this period.</p>
            )}
          </section>
        </aside>
      )}

      <footer className={styles.footer}>
        <span><School size={15} /> SGS Headmaster Dashboard</span>
        <span>Platform Activity - Live API data</span>
      </footer>
        </main>
  );
}

function Kpi({ icon, label, value, tone, active, onClick }) {
  return (
    <button type="button" className={`${styles.kpiCard} ${active ? styles.kpiCardActive : ""}`} onClick={onClick}>
      <span className={`${styles.kpiIcon} ${styles[tone]}`}>{icon}</span>
      <div><span className={styles.kpiLabel}>{label}</span><strong className={styles.kpiValue}>{formatNumber(value)}</strong><span className={styles.kpiHint}>Recorded activity</span></div>
    </button>
  );
}

function Empty({ text }) {
  return <div className={styles.empty}><Activity size={22} /><span>{text}</span></div>;
}

function DataTable({ headers, rows, loading, empty }) {
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={headers.length} className={styles.tableMessage}>Loading data...</td></tr>
          ) : rows.length ? rows.map((row, index) => (
            <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex} data-label={headers[cellIndex]}>{cell}</td>)}</tr>
          )) : (
            <tr><td colSpan={headers.length} className={styles.tableMessage}>{empty}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Pagination({ page, total, pageSize, onPageChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className={styles.pagination}>
      <button type="button" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>Previous</button>
      <span>Page {page} of {totalPages} · {formatNumber(total)} records</span>
      <button type="button" onClick={() => onPageChange(page + 1)} disabled={page >= totalPages}>Next</button>
    </div>
  );
}
