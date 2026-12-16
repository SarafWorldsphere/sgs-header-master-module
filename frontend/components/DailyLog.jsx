"use client";

/**
 * What a teacher actually submitted in Daily Marking, period by period.
 *
 * Coverage and Subject Completion show totals ("6 periods used", "4 of 7
 * sub-topics"). This is the record behind those numbers: the chapter's
 * sub-topics with the day each was ticked, and every period marked with its
 * status. Read-only. Styled for the dashboard's dark theme.
 */

import { useEffect, useState } from "react";

const STATUS = {
  taught:    { label: "Completed", color: "#34D399", bg: "rgba(16,185,129,0.15)" },
  partly:    { label: "In progress", color: "#FBBF24", bg: "rgba(245,158,11,0.15)" },
  not_taken: { label: "Not taken", color: "#F87171", bg: "rgba(239,68,68,0.15)" },
};

const C = {
  text: "#E2E8F0",
  muted: "#94A3B8",
  line: "rgba(148,163,184,0.18)",
  card: "rgba(30,27,75,0.55)",
  accent: "#818CF8",
};

const fmtDate = (d) => {
  if (!d) return "";
  const dt = new Date(`${d}T00:00:00`);
  return Number.isNaN(dt.getTime())
    ? d
    : dt.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
};

export function DailyLog({ classId, subjectId, teacherId, planId, showTopic = true, showTeacher = false }) {
  const params = new URLSearchParams({ class_id: String(classId), subject_id: String(subjectId) });
  if (teacherId != null && teacherId !== "") params.set("teacher_id", String(teacherId));
  if (planId != null) params.set("plan_id", String(planId));
  const query = params.toString();

  // Results are kept with the query they answer, so a new chapter shows
  // "Loading" instead of the previous chapter's log.
  const [result, setResult] = useState({ query: null, data: null, error: "" });

  useEffect(() => {
    if (classId == null || subjectId == null) return undefined;
    let live = true;
    fetch(`/headmaster/api-proxy/planner/coverage/log?${query}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || body.detail || "Unable to load the daily log.");
        return body;
      })
      .then((body) => {
        if (!live) return;
        const data = Array.isArray(body)
          ? { entries: body, subtopics: [], extras: [] }
          : { entries: body.entries || [], subtopics: body.subtopics || [], extras: body.extras || [] };
        setResult({ query, data, error: "" });
      })
      .catch((err) => { if (live) setResult({ query, data: null, error: err.message }); });
    return () => { live = false; };
  }, [classId, subjectId, query]);

  const current = result.query === query;
  const data = current ? result.data : null;
  const error = current ? result.error : "";

  if (error) return <p style={{ color: "#F87171", fontSize: 14 }}>{error}</p>;
  if (data === null) return <p style={{ color: C.muted, fontSize: 14 }}>Loading…</p>;

  const { entries, subtopics, extras = [] } = data;
  /* The words the teacher saw. With a checklist, taught means the chapter's
     last sub-topic was ticked; partly is in progress, or an extra period when
     only workbook/review… was ticked. Without one, the plain labels. */
  const label = (r) => {
    if (r.status === "partly" && !r.ticked?.length && r.extras_ticked?.length)
      return { label: "Extra period", color: "#2DD4BF", bg: "rgba(20,184,166,0.15)" };
    return STATUS[r.status] || { label: r.status, color: C.text, bg: C.line };
  };
  const done = subtopics.filter((s) => s.done_on).length;
  const cell = { padding: "10px 12px", fontSize: 14, color: C.text, borderTop: `1px solid ${C.line}`, verticalAlign: "top", textAlign: "left" };
  const head = { ...cell, borderTop: "none", color: C.muted, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" };
  const heading = { color: C.text, fontSize: 15, fontWeight: 700, margin: "0 0 10px" };

  return (
    <div style={{ display: "grid", gap: 22 }}>
      {planId != null && (
        <section>
          <h4 style={heading}>
            Sub-topics{" "}
            {subtopics.length > 0 && <span style={{ color: C.muted, fontWeight: 500 }}>· {done} of {subtopics.length} done</span>}
          </h4>
          {subtopics.length === 0 ? (
            <p style={{ color: C.muted, fontSize: 14, margin: 0 }}>
              No sub-topic checklist for this chapter — the teacher has not generated its lesson plan yet.
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
              {subtopics.map((s, k) => (
                <li key={k} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 12px", borderRadius: 10, background: C.card, border: `1px solid ${C.line}` }}>
                  <span style={{
                    flexShrink: 0, width: 22, height: 22, borderRadius: 999, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700,
                    background: s.done_on ? "rgba(16,185,129,0.2)" : "transparent",
                    color: s.done_on ? "#34D399" : C.muted,
                    border: s.done_on ? "none" : `1.5px solid ${C.muted}`,
                  }}>{s.done_on ? "✓" : ""}</span>
                  <span style={{ flex: 1, color: C.text, fontSize: 14, lineHeight: 1.45 }}>{s.item_text}</span>
                  <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 600, color: s.done_on ? "#34D399" : C.muted, whiteSpace: "nowrap" }}>
                    {s.done_on ? fmtDate(s.done_on) : "Pending"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {planId != null && extras.length > 0 && (
        <section>
          <h4 style={heading}>
            Extra periods{" "}
            <span style={{ color: C.muted, fontWeight: 500 }}>· {extras.filter((x) => x.done_on).length} of {extras.length} done</span>
          </h4>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {extras.map((x, k) => (
              <span key={k} style={{
                padding: "6px 12px", borderRadius: 10, fontSize: 13, border: `1px solid ${C.line}`,
                background: x.done_on ? "rgba(20,184,166,0.15)" : C.card, color: x.done_on ? "#2DD4BF" : C.muted,
              }}>
                {x.done_on ? "✓ " : ""}{x.item_text}{x.done_on ? ` · ${fmtDate(x.done_on)}` : " · pending"}
              </span>
            ))}
          </div>
        </section>
      )}

      <section>
        <h4 style={heading}>Periods marked <span style={{ color: C.muted, fontWeight: 500 }}>· {entries.length}</span></h4>
        {entries.length === 0 ? (
          <p style={{ color: C.muted, fontSize: 14, margin: 0 }}>Nothing marked in Daily Marking yet.</p>
        ) : (
          <div style={{ overflowX: "auto", borderRadius: 12, border: `1px solid ${C.line}`, background: C.card }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={head}>Date</th>
                  <th style={head}>Period</th>
                  {showTopic && <th style={head}>Chapter</th>}
                  {showTeacher && <th style={head}>Teacher</th>}
                  <th style={head}>Status</th>
                  <th style={head}>Ticked in this period</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((r) => {
                  const st = label(r);
                  return (
                    <tr key={r.log_id}>
                      <td style={{ ...cell, whiteSpace: "nowrap" }}>{fmtDate(r.log_date)}</td>
                      <td style={cell}>P{r.period_no}</td>
                      {showTopic && <td style={cell}>{r.topic_name || "—"}</td>}
                      {showTeacher && <td style={{ ...cell, whiteSpace: "nowrap" }}>{r.teacher_name || r.teacher_id}</td>}
                      <td style={cell}>
                        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, color: st.color, background: st.bg, whiteSpace: "nowrap" }}>
                          {st.label}
                        </span>
                        {r.remarks && (
                          <div style={{ fontSize: 12, color: r.status === "not_taken" ? "#FCA5A5" : C.muted, marginTop: 6, maxWidth: 260 }}>
                            {r.status === "not_taken" ? "Reason: " : "Note: "}{r.remarks}
                          </div>
                        )}
                      </td>
                      <td style={{ ...cell, color: r.ticked?.length || r.extras_ticked?.length ? C.text : C.muted }}>
                        {r.ticked?.length > 0 && (
                          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>{r.ticked.map((t, k) => <li key={k}>{t}</li>)}</ul>
                        )}
                        {r.extras_ticked?.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: r.ticked?.length ? 8 : 0 }}>
                            {r.extras_ticked.map((t, k) => (
                              <span key={k} style={{ padding: "2px 8px", borderRadius: 8, fontSize: 12, color: "#2DD4BF", background: "rgba(20,184,166,0.15)" }}>{t}</span>
                            ))}
                          </div>
                        )}
                        {!r.ticked?.length && !r.extras_ticked?.length && "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** The same log in a popup, for screens where there is no room inline. */
export function DailyLogModal({ title, subtitle, onClose, ...logProps }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return (
    <div onClick={onClose} role="presentation"
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(2,6,23,0.7)", backdropFilter: "blur(4px)", display: "grid", placeItems: "center", padding: 24 }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}
        style={{ width: "min(960px, 100%)", maxHeight: "88vh", display: "flex", flexDirection: "column", borderRadius: 18, background: "linear-gradient(180deg,#1E1B4B,#16133A)", border: `1px solid ${C.line}`, boxShadow: "0 30px 80px rgba(0,0,0,0.5)" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, padding: "20px 24px", borderBottom: `1px solid ${C.line}` }}>
          <div>
            <p style={{ margin: 0, color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" }}>Daily Marking log</p>
            <h3 style={{ margin: "4px 0 0", color: C.text, fontSize: 20, fontWeight: 700 }}>{title}</h3>
            {subtitle && <p style={{ margin: "4px 0 0", color: C.muted, fontSize: 13 }}>{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            style={{ background: "rgba(148,163,184,0.12)", border: "none", color: C.text, width: 36, height: 36, borderRadius: 10, fontSize: 18, cursor: "pointer" }}>✕</button>
        </header>
        <div style={{ padding: 24, overflowY: "auto" }}>
          <DailyLog {...logProps} />
        </div>
      </div>
    </div>
  );
}

export default DailyLog;
