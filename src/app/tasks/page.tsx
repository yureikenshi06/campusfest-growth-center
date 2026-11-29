"use client";
import { useState } from "react";
import { api, useApp, useData } from "@/components/AppContext";
import TaskForm, { type TaskDraft } from "@/components/TaskForm";

const STATUSES = ["todo", "in_progress", "blocked", "done"];

export default function Tasks() {
  const { meta, bump, snapshot } = useApp();
  const { data } = useData<any>("/api/tasks");
  const { data: owners } = useData<any>("/api/owners");
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [filter, setFilter] = useState({ status: "open", owner: "", campaign: "" });
  const [owner, setOwner] = useState({ name: "", role: "" });
  const [err, setErr] = useState<string | null>(null);
  const today = snapshot ?? meta?.bounds.max ?? "";
  const patch = async (id: number, p: any) => { await api(`/api/tasks/${id}`, { method: "PATCH", json: p }); bump(); };
  const tasks = (data?.tasks ?? []).filter((t: any) =>
    (filter.status === "all" || (filter.status === "open" ? t.status !== "done" : t.status === filter.status)) &&
    (!filter.owner || t.owner_id === filter.owner) && (!filter.campaign || t.campaign_id === filter.campaign));
  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div><h1>Tasks &amp; action items</h1><div className="muted small">Owners, deadlines and status. Tasks the analyst proposes appear here after you confirm them (tagged AI).</div></div>
        <button className="primary" onClick={() => setDraft({})}>+ New task</button>
      </div>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="open">Open</option><option value="all">All</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
          <select value={filter.owner} onChange={(e) => setFilter({ ...filter, owner: e.target.value })}><option value="">Any owner</option>{meta?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          <select value={filter.campaign} onChange={(e) => setFilter({ ...filter, campaign: e.target.value })}><option value="">Any campaign</option>{meta?.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <span className="tiny">Overdue is judged against the snapshot date {today}.</span>
        </div>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>Task</th><th>Owner</th><th>Campaign</th><th>Due</th><th>Priority</th><th>Status</th><th /></tr></thead>
          <tbody>
            {tasks.map((t: any) => {
              const overdue = t.due_date && t.status !== "done" && t.due_date < today;
              return (
                <tr key={t.id}>
                  <td><strong>{t.title}</strong> {t.created_by === "ai" && <span className="tag ai">AI</span>}{t.description && <div className="tiny">{t.description}</div>}</td>
                  <td><select value={t.owner_id ?? ""} onChange={(e) => patch(t.id, { owner_id: e.target.value })}><option value="">Unassigned</option>{meta?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></td>
                  <td>{t.campaign ?? "—"}</td>
                  <td><input type="date" value={t.due_date ?? ""} onChange={(e) => patch(t.id, { due_date: e.target.value })} />{overdue && <div className="err tiny">Overdue</div>}</td>
                  <td><select value={t.priority} onChange={(e) => patch(t.id, { priority: e.target.value })}>{["high", "medium", "low"].map((p) => <option key={p}>{p}</option>)}</select></td>
                  <td><select value={t.status} onChange={(e) => patch(t.id, { status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></td>
                  <td className="row"><button className="small" onClick={() => setDraft(t)}>Edit</button><button className="small danger" onClick={async () => { await api(`/api/tasks/${t.id}`, { method: "DELETE" }); bump(); }}>Delete</button></td>
                </tr>
              );
            })}
            {!tasks.length && <tr><td colSpan={7} className="muted">No tasks match.</td></tr>}
          </tbody>
        </table></div>
      </div>

      <div className="card section">
        <h2>Owners</h2>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>Name</th><th>Role</th><th className="num">Campaigns</th><th className="num">Open tasks</th><th /></tr></thead>
          <tbody>{owners?.owners.map((o: any) => (
            <tr key={o.id}><td>{o.name} <span className="tiny">{o.id}</span></td><td>{o.role}</td><td className="num">{o.campaigns}</td><td className="num">{o.open_tasks}</td>
              <td><button className="small danger" onClick={async () => { if (confirm(`Remove ${o.name}? Their campaigns and tasks become unassigned.`)) { await api(`/api/owners/${o.id}`, { method: "DELETE" }); bump(); } }}>Remove</button></td></tr>
          ))}</tbody>
        </table></div>
        <div className="row" style={{ marginTop: 10 }}>
          <input placeholder="Name" value={owner.name} onChange={(e) => setOwner({ ...owner, name: e.target.value })} />
          <input placeholder="Role" value={owner.role} onChange={(e) => setOwner({ ...owner, role: e.target.value })} />
          <button disabled={!owner.name} onClick={async () => { try { await api("/api/owners", { method: "POST", json: owner }); setOwner({ name: "", role: "" }); setErr(null); bump(); } catch (e: any) { setErr(e.message); } }}>Add owner</button>
          {err && <span className="err small">{err}</span>}
        </div>
      </div>
      {draft && <TaskForm initial={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}
