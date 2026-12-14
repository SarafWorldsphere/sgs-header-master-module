 "use client";

import { useCallback, useEffect, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import api from "@/services/api";
import styles from "./OtherUsersSection.module.css";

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
  const [updatingId, setUpdatingId] = useState(null);

  const page = pages[activeTab];

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/headmaster/other-users", {
        params: {
          role_group: activeTab,
          status,
          search: searchText.trim(),
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
      });
      const payload = response.data || {};
      setUsers(Array.isArray(payload.items) ? payload.items : []);
      setTotal(Number(payload.total) || 0);
    } catch (err) {
      setError(err.response?.data?.detail || err.message || "Unable to load users.");
      setUsers([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [activeTab, status, searchText, page]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const toggleStatus = async (user) => {
    const nextStatus = String(user.status).toLowerCase() === "active" ? "Inactive" : "Active";
    setUpdatingId(user.user_id);
    setError("");
    try {
      await api.patch(`/headmaster/other-users/${user.user_id}/status`, {
        status: nextStatus,
      });
      await loadUsers();
    } catch (err) {
      setError(err.response?.data?.detail || err.message || "Unable to update status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const changeTab = (tab) => {
    setActiveTab(tab);
  };

  const changeSearch = (value) => {
    setSearchText(value);
    setPages((current) => ({ ...current, [activeTab]: 1 }));
  };

  const changeStatus = (value) => {
    setStatus(value);
    setPages((current) => ({ ...current, [activeTab]: 1 }));
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>USER MANAGEMENT</p>
          <h1>Other Users</h1>
          <p className={styles.subtitle}>
            Manage administrator and headmaster accounts.
          </p>
        </div>
        <div className={styles.count}>
          <strong>{loading ? "?" : total}</strong>
          <small>users</small>
        </div>
      </header>

      <div className={styles.tabs} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "admin"}
          className={activeTab === "admin" ? styles.tabActive : styles.tab}
          onClick={() => changeTab("admin")}
        >
          Admin Roles
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "headmaster"}
          className={activeTab === "headmaster" ? styles.tabActive : styles.tab}
          onClick={() => changeTab("headmaster")}
        >
          Headmaster Roles
        </button>
      </div>

      <section className={styles.filterPanel}>
        <div className={styles.toolbar}>
          <div className={styles.searchGroup}>
            <label htmlFor="other-user-search">Search</label>
            <div className={styles.searchField}>
              <Search size={17} />
              <input
                id="other-user-search"
                type="search"
                value={searchText}
                onChange={(event) => changeSearch(event.target.value)}
                placeholder="Search name, user ID, role, email or phone..."
              />
            </div>
          </div>
          <div className={styles.statusFilter}>
            <label htmlFor="other-user-status">Status</label>
            <select
              id="other-user-status"
              value={status}
              onChange={(event) => changeStatus(event.target.value)}
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>
      </section>

      <section className={styles.tablePanel}>
        <div className={styles.tableHeading}>
          <div>
            <div className={styles.sectionTitle}>
              <SlidersHorizontal size={17} />
              <h2>{activeTab === "admin" ? "Admin Roles" : "Headmaster Roles"}</h2>
            </div>
            <p>
              Showing {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}?
              {Math.min(page * PAGE_SIZE, total)} of {total} users
            </p>
          </div>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}

        {loading ? (
          <p className={styles.message}>Loading users...</p>
        ) : !error && users.length === 0 ? (
          <p className={styles.message}>No users match the current filters.</p>
        ) : !error ? (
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
                      </div>
                    </td>
                    <td>{user.email_id || "-"}</td>
                    <td>{user.mobile_number || user.mobile_no || "-"}</td>
                    <td>
                      <button
                        type="button"
                        disabled={updatingId === user.user_id}
                        className={`${styles.status} ${
                          String(user.status).toLowerCase() === "active"
                            ? styles.active
                            : styles.inactive
                        }`}
                        onClick={() => toggleStatus(user)}
                      >
                        {updatingId === user.user_id ? "Updating..." : user.status}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {!loading && !error && (
          <div className={styles.pagination}>
            <span>
              Showing {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}?
              {Math.min(page * PAGE_SIZE, total)} of {total}
            </span>
            <div className={styles.paginationControls}>
              <button
                type="button"
                onClick={() => setPages((current) => ({ ...current, [activeTab]: page - 1 }))}
                disabled={page <= 1}
              >
                Previous
              </button>
              <strong>Page {page} of {totalPages}</strong>
              <button
                type="button"
                onClick={() => setPages((current) => ({ ...current, [activeTab]: page + 1 }))}
                disabled={page >= totalPages}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
