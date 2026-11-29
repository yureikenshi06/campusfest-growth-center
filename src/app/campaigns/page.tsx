"use client";
import { useState } from "react";
import Link from "next/link";
import { api, useApp, useData } from "@/components/AppContext";
import { inr, num, pct, FLAG_LABEL } from "@/lib/format";

const CHANNELS = ["ambassadors", "paid_social", "creators", "college_partnerships", "referrals", "organic_search", "community_groups", "other"];

export default function Campaigns() {
  const { snapshot, meta, bump } = useApp();
  const { data, error } = useData<any>(`/api/campaigns${snapshot ? `?snapshot=${snapshot}` : ""}`);
  const [form, setForm] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    try {
      const r = await api("/api/campaigns", { method: "POST", json: form });
      setForm(null); setErr(null); bump();
      location.href = `/campaigns/${r.id}`;
    } catch (e: any) { setErr(e.message); }
  };
  const quick = async (id: string, patch: any) => { await api(`/api/campaigns/${id}`, { method: "PATCH", json: patch }); bump(); };
  if (error) return <div className="card err">{error}</div>;
  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div><h1>Campaigns</h1><div className="muted small">Create, edit, pause or stop campaigns. Every change recomputes the dashboard, flags and the analyst's answers.</div></div>
        <button className="primary" onClick={() => setForm({ name: "", channel: "referrals", status: "planned" })}>+ New campaign</button>
      </div>
      {form && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h2>New campaign</h2>
          <div className="form">
            <label className="f">Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="f">Channel<select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="f">Owner<select value={form.owner_id ?? ""} onChange={(e) => setForm({ ...form, owner_id: e.target.value })}><option value="">Unassigned</option>{meta?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label className="f">Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{["planned", "active", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="f">Planned budget (₹)<input type="number" value={form.planned_budget_inr ?? ""} onChange={(e) => setForm({ ...form, planned_budget_inr: e.target.value })} /></label>
            <label className="f">Expected show-up (%)<input type="number" placeholder="77 (2025 blended)" value={form.expected_showup ?? ""} onChange={(e) => setForm({ ...form, expected_showup: e.target.value })} /></label>
            <label className="f">Start<input type="date" value={form.planned_start_at ?? ""} onChange={(e) => setForm({ ...form, planned_start_at: e.target.value })} /></label>
            <label className="f">End<input type="date" value={form.planned_end_at ?? ""} onChange={(e) => setForm({ ...form, planned_end_at: e.target.value })} /></label>
          </div>
          <label className="f" style={{ marginTop: 10 }}>Objective<input value={form.objective ?? ""} onChange={(e) => setForm({ ...form, objective: e.target.value })} /></label>
          {err && <div className="err small">{err}</div>}
          <div className="row" style={{ marginTop: 10 }}><button className="primary" onClick={create} disabled={!form.name}>Create</button><button onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card">
        {!data ? <div className="muted">Loading…</div> : (
          <div className="table-wrap"><table className="small">
            <thead><tr><th>Campaign</th><th>Owner</th><th>Status</th><th className="num">Spend</th><th className="num">Planned budget</th><th className="num">Burn</th><th className="num">Registered</th><th className="num">Confirmed</th><th className="num">Attended</th><th className="num">Show-up</th><th className="num">₹/confirmed</th><th className="num">₹/attendee</th><th>Flag</th></tr></thead>
            <tbody>
              {data.campaigns.map((c: any) => (
                <tr key={c.campaign_id}>
                  <td><Link href={`/campaigns/${c.campaign_id}`}><strong>{c.name}</strong></Link><div className="tiny">{c.campaign_id} · {c.channel}</div></td>
                  <td>
                    <select value={c.owner_id ?? ""} onChange={(e) => quick(c.campaign_id, { owner_id: e.target.value })}>
                      <option value="">Unassigned</option>{meta?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </td>
                  <td>
                    <select value={c.status} onChange={(e) => quick(c.campaign_id, { status: e.target.value })}>
                      {["planned", "active", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="num">{inr(c.spend_inr)}</td><td className="num">{inr(c.planned_budget_inr)}</td><td className="num">{pct(c.budget_burn, 0)}</td>
                  <td className="num">{num(c.registered)}</td><td className="num">{num(c.confirmed)}</td><td className="num">{num(c.attendees)}</td><td className="num">{pct(c.showup)}</td>
                  <td className="num">{inr(c.cost_per_confirmed)}</td><td className="num">{inr(c.cpa_per_attendee ?? c.projected_cpa)}</td>
                  <td>{c.flag && <span className={`pill ${c.flag.level}`} title={c.flag.reason}>{FLAG_LABEL[c.flag.level]}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
