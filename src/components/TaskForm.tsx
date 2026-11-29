"use client";
import { useState } from "react";
import { api, useApp } from "./AppContext";

export type TaskDraft = { id?: number; title?: string; description?: string; campaign_id?: string | null; owner_id?: string | null; due_date?: string | null; status?: string; priority?: string };

export default function TaskForm({ initial, onClose }: { initial: TaskDraft; onClose: () => void }) {
  const { meta, bump } = useApp();
  const [t, setT] = useState<TaskDraft>({ status: "todo", priority: "medium", ...initial });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof TaskDraft) => (e: any) => setT({ ...t, [k]: e.target.value });
  const save = async () => {
    try {
      if (t.id) await api(`/api/tasks/${t.id}`, { method: "PATCH", json: t });
      else await api(`/api/tasks`, { method: "POST", json: t });
      bump();
      onClose();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div role="dialog" aria-modal style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", zIndex: 60, display: "grid", placeItems: "center", padding: 16 }} onClick={onClose}>
      <div className="card" style={{ width: 560, maxWidth: "100%" }} onClick={(e) => e.stopPropagation()}>
        <h2>{t.id ? "Edit task" : "New task"}</h2>
        <div className="list">
          <label className="f">Title<input value={t.title ?? ""} onChange={set("title")} autoFocus /></label>
          <label className="f">Description<textarea rows={3} value={t.description ?? ""} onChange={set("description")} /></label>
          <div className="form">
            <label className="f">Owner<select value={t.owner_id ?? ""} onChange={set("owner_id")}><option value="">Unassigned</option>{meta?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label className="f">Campaign<select value={t.campaign_id ?? ""} onChange={set("campaign_id")}><option value="">None</option>{meta?.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="f">Due date<input type="date" value={t.due_date ?? ""} onChange={set("due_date")} /></label>
            <label className="f">Status<select value={t.status} onChange={set("status")}>{["todo", "in_progress", "blocked", "done"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></label>
            <label className="f">Priority<select value={t.priority} onChange={set("priority")}>{["high", "medium", "low"].map((s) => <option key={s}>{s}</option>)}</select></label>
          </div>
          {err && <div className="err small">{err}</div>}
          <div className="row"><button className="primary" onClick={save} disabled={!t.title?.trim()}>Save</button><button onClick={onClose}>Cancel</button></div>
        </div>
      </div>
    </div>
  );
}
