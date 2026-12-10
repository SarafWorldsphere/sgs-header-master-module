"use client";

import { useCallback, useEffect, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import api, { invalidateApiCache } from "@/services/api";
import styles from "./OtherUsersSection.module.css";

const tabs = [
  { id: "admin", label: "Admin Roles" },
  { id: "headmaster", label: "Headmaster Roles" },
];
const PAGE_SIZE = 20;

export default function OtherUsersSection() {
  const [activeTab, setActiveTab] = useState("admin");
  const [status, setStatus] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [pages, setPages] = useState({ admin: 1, headmaster: 1 });
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const page = pages[activeTab];

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/user-management/other-users", {
        params: { role_group: activeTab, status, search: searchText.trim(), limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
      });
      const payload = response.data || {};
      setUsers(Array.isArray(payload.items) ? payload.items : []);
      setTotal(Number(payload.total) || 0);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || requestError.message || "Unable to load users.");
    } finally {
      setLoading(false);
    }
  }, [activeTab, status, searchText, page]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const toggleStatus = async (user) => {
    const nextStatus = String(user.status).toLowerCase() === "active" ? "Inactive" : "Active";
    await api.patch(`/user-management/other-users/${user.user_id}/status`, { status: nextStatus });
    invalidateApiCache("/user-management/other-users");
    await loadUsers();
  };

  const setCurrentPage = (nextPage) => {
    setPages((current) => ({ ...current, [activeTab]: nextPage }));
  };

  const handleSearchChange = (value) => {
    setSearchText(value);
    setPages((current) => ({ ...current, [activeTab]: 1 }));
  };

  const handleStatusChange = (value) => {
    setStatus(value);
    setPages((current) => ({ ...current, [activeTab]: 1 }));
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>USER MANAGEMENT</p>
          <h1>Other Users</h1>
          <p className={styles.subtitle}>Manage administrator and headmaster accounts using the existing role mappings.</p>
        </div>
        <div className={styles.count} aria-label="Other users count">
          <strong>{error && users.length === 0 ? "—" : total}</strong>
          <small>{error && users.length === 0 ? "unavailable" : "users"}</small>
        </div>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Other user roles">
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} className={activeTab === tab.id ? styles.tabActive : styles.tab} onClick={() => setActiveTab(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>

      <section className={styles.filterPanel} aria-label="Other user filters">
        <div className={styles.toolbar}>
          <div className={styles.searchGroup}>
            <label htmlFor="other-user-search">Search</label>
            <div className={styles.searchField}>
              <Search size={17} aria-hidden="true" />
              <input
                id="other-user-search"
                type="search"
                value={searchText}
              onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Search name, user ID or role..."
                aria-label="Search other users"
              />
            </div>
          </div>
          <div className={styles.statusFilter}>
            <label htmlFor="other-user-status">Status</label>
            <select id="other-user-status" value={status} onChange={(event) => handleStatusChange(event.target.value)}>
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>
      </section>

      <section className={styles.tablePanel} aria-label="Other users list">
        <div className={styles.tableHeading}>
          <div>
            <div className={styles.sectionTitle}>
              <SlidersHorizontal size={17} aria-hidden="true" />
              <h2>{activeTab === "admin" ? "Admin roles" : "Headmaster roles"}</h2>
            </div>
            <p>Showing {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total} users</p>
          </div>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {error ? null : loading ? <p className={styles.message}>Loading users...</p> : users.length === 0 ? <p className={styles.message}>No users match the current search and status.</p> : (
          <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone Number</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.user_id}>
                    <td>
                      <div className={styles.identity}>
                        <strong>{user.full_name || "Unnamed user"}</strong>
                        <small>ID: {user.user_id}</small>
                      </div>
                    </td>
                    <td>{user.email_id || "-"}</td>
                    <td>{user.mobile_number || "-"}</td>
                    <td>
                      <button type="button" className={`${styles.status} ${String(user.status).toLowerCase() === "active" ? styles.active : styles.inactive}`} onClick={() => toggleStatus(user)}>{user.status}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.mobileCards}>
            {users.map((user) => (
              <article className={styles.userCard} key={user.user_id}>
                <div className={styles.userCardHeader}>
                  <div>
                    <strong>{user.full_name || "Unnamed user"}</strong>
                    <small>ID: {user.user_id}</small>
                  </div>
                  <button
                    type="button"
                    className={`${styles.status} ${String(user.status).toLowerCase() === "active" ? styles.active : styles.inactive}`}
                    onClick={() => toggleStatus(user)}
                  >
                    {user.status || "Inactive"}
                  </button>
                </div>
                <div className={styles.userCardDetails}>
                  <div>
                    <small>Email</small>
                    <span>{user.email_id || "-"}</span>
                  </div>
                  <div>
                    <small>Phone Number</small>
                    <span>{user.mobile_number || "-"}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
          </>
        )}
        {!error && !loading && (
          <div className={styles.pagination} aria-label="Other users pagination">
            <span>Showing {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
            <div className={styles.paginationControls}>
              <button type="button" onClick={() => setCurrentPage(page - 1)} disabled={page <= 1}>Previous</button>
              <strong>Page {page} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}</strong>
              <button type="button" onClick={() => setCurrentPage(page + 1)} disabled={page >= Math.max(1, Math.ceil(total / PAGE_SIZE))}>Next</button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
