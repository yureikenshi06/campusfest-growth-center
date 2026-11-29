"use client";
import { useEffect, useState } from "react";
import { api, useApp, useData } from "@/components/AppContext";
import { inr, num } from "@/lib/format";

function Planner() {
  const { snapshot, version } = useApp();
  const [alloc, setAlloc] = useState<Record<string, number>>({});
  const [ns, setNs] = useState(true);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (body: any) => {
    try { const r = await api("/api/planner", { method: "POST", json: { snapshot, ...body } }); setRes(r); setErr(null); if (body.optimise) setAlloc(Object.fromEntries(r.channels.map((c: any) => [c.campaign_id, c.scenario_spend]))); } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { run({ optimise: true, noshow_push: ns }); /* eslint-disable-next-line */ }, [snapshot, version]);
  if (!res) return <div className="card muted">Running the model…</div>;
  const total = Object.values(alloc).reduce((s, v) => s + Number(v || 0), 0) + (ns ? res.assumptions_used.noshow_push_budget || 10000 : 0);
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Budget scenario planner <span className="tag">model</span></h2>
        <div className="row">
          <label className="row small"><input type="checkbox" checked={ns} onChange={(e) => setNs(e.target.checked)} /> Include no-show push</label>
          <button onClick={() => run({ optimise: true, noshow_push: ns })}>Optimise</button>
          <button className="primary" onClick={() => run({ allocations: alloc, noshow_push: ns, budget_inr: total })}>Run my allocation</button>
        </div>
      </div>
      <div className="small muted" style={{ marginBottom: 10 }}>Attendees per campaign = {res.basis} × (new spend ÷ current spend)<sup>β</sup>, β = {res.assumptions_used.beta}. {res.method}. {res.label}</div>
      <div className="grid g3" style={{ marginBottom: 12 }}>
        <div className="card kpi"><div className="label">Base: today&apos;s mix at {inr(res.assumptions_used.budget_inr)}</div><div className="value">{num(res.base.attendees)}</div><div className="sub">{inr(res.base.cpa)} per attendee</div></div>
        <div className="card kpi"><div className="label">Scenario</div><div className="value">{num(res.scenario.attendees)}</div><div className="sub">{inr(res.scenario.spend)} · {inr(res.scenario.cpa)} per attendee · {res.scenario.vs_base >= 0 ? "+" : ""}{num(res.scenario.vs_base)} vs base{res.scenario.capped_by_venue ? " · capped by venue" : ""}</div></div>
        <div className="card kpi"><div className="label">Walk-ins and capacity</div><div className="value">{num(res.assumptions_used.walkins_scenario)}</div><div className="sub">walk-ins in scenario · venue fits ~{num(res.assumptions_used.unique_capacity)} unique</div></div>
      </div>
      {err && <div className="err small">{err}</div>}
      <div className="table-wrap"><table className="small">
        <thead><tr><th>Campaign</th><th className="num">Current spend</th><th className="num">Current attendees</th><th className="num">Base spend</th><th className="num">Base att.</th><th className="num">Scenario spend (edit)</th><th className="num">Scenario att.</th><th className="num">Marginal ₹/att.</th><th className="num">Floor–ceiling</th></tr></thead>
        <tbody>{res.channels.map((c: any) => (
          <tr key={c.campaign_id}><td>{c.name}</td><td className="num">{inr(c.current_spend)}</td><td className="num">{num(c.current_attendees)}</td><td className="num">{inr(c.base_spend)}</td><td className="num">{num(c.base_attendees)}</td>
            <td className="num"><input type="number" step={1000} style={{ width: 110 }} value={alloc[c.campaign_id] ?? c.scenario_spend} onChange={(e) => setAlloc({ ...alloc, [c.campaign_id]: Number(e.target.value) })} /></td>
            <td className="num"><strong>{num(c.scenario_attendees)}</strong></td><td className="num">{inr(c.marginal_cpa_at_scenario)}</td><td className="num">{inr(c.floor)}–{c.ceiling ? inr(c.ceiling) : "∞"}</td></tr>
        ))}</tbody>
      </table></div>
      <div className="small" style={{ marginTop: 6 }}>Allocation total incl. no-show push: <strong>{inr(total)}</strong>{total > res.assumptions_used.budget_inr ? <span className="err"> (over the planning budget by {inr(total - res.assumptions_used.budget_inr)})</span> : null}</div>
      {res.not_modelled.length > 0 && <div className="tiny">Not modelled: {res.not_modelled.map((n: any) => `${n.name} (${n.reason})`).join("; ")}.</div>}
    </div>
  );
}

export default function Plan() {
  const { bump } = useApp();
  const { data } = useData<any>("/api/settings");
  const [msg, setMsg] = useState<string | null>(null);
  const [tv, setTv] = useState<any>(null);
  const save = async (payload: any, ok: string) => {
    try { await api("/api/settings", { method: "POST", json: payload }); setMsg("✓ " + ok); bump(); } catch (e: any) { setMsg("Error: " + e.message); }
  };
  if (!data) return <div className="muted">Loading…</div>;
  const cname = (id: string | null) => (id ? data.campaigns.find((c: any) => c.id === id)?.name ?? id : "Default (any campaign)");
  return (
    <div>
      <div className="page-head"><div><h1>Plan &amp; rules</h1><div className="muted small">Targets, decision thresholds and model assumptions live in the database. Edit them here and every flag, projection and analyst answer changes with them.</div></div></div>
      {msg && <div className="alert small" style={{ marginBottom: 10 }}>{msg}</div>}
      <Planner />

      <div className="card section">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Target versions</h2><button onClick={() => setTv({ name: "", effective_at: "" })}>+ Add version</button></div>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>Version</th><th>Effective from</th><th className="num">Identified</th><th className="num">Registrations</th><th className="num">Attendees</th><th className="num">Budget</th><th>Source</th><th /></tr></thead>
          <tbody>{data.targets.map((t: any) => (
            <tr key={t.id}><td><strong>{t.name}</strong>{t.notes && <div className="tiny">{t.notes}</div>}</td><td>{t.effective_at}</td><td className="num">{num(t.identified_goal)}</td><td className="num">{num(t.registration_goal)}</td><td className="num">{num(t.attendee_goal)}</td><td className="num">{inr(t.budget_inr)}</td><td><span className="tag">{t.origin === "dataset" ? "dataset" : "plan"}</span></td>
              <td><div className="row"><button className="small" onClick={() => setTv({ ...t, effective_at: t.effective_at.slice(0, 10) })}>Edit</button>{t.origin !== "dataset" && <button className="small danger" onClick={() => save({ type: "delete_target", id: t.id }, "Target version deleted")}>Delete</button>}</div></td></tr>
          ))}</tbody>
        </table></div>
        {tv && (
          <div className="form" style={{ marginTop: 10 }}>
            {[["name", "Name", "text"], ["effective_at", "Effective from", "date"], ["identified_goal", "Identified goal", "number"], ["registration_goal", "Registration goal", "number"], ["attendee_goal", "Attendee goal", "number"], ["budget_inr", "Budget ₹", "number"]].map(([k, l, ty]) => (
              <label key={k} className="f">{l}<input type={ty} value={tv[k] ?? ""} onChange={(e) => setTv({ ...tv, [k]: e.target.value })} /></label>
            ))}
            <div className="row"><button className="primary" onClick={async () => { await save({ type: "target", ...tv }, "Target version saved"); setTv(null); }}>Save</button><button onClick={() => setTv(null)}>Cancel</button></div>
          </div>
        )}
      </div>

      <div className="card section">
        <h2>Scale / change / stop thresholds</h2>
        <div className="small muted" style={{ marginBottom: 8 }}>Green if the metric is at or under the scale line, red if over the stop line, amber in between. Projected ₹ per attendee = spend ÷ (confirmed × expected show-up); after the event, the actual cost per attendee is used.</div>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>Applies to</th><th>Metric</th><th className="num">Scale if ≤</th><th className="num">Stop if &gt;</th><th>Scale action</th><th>Change action</th><th>Stop action</th><th /></tr></thead>
          <tbody>{data.thresholds.map((t: any) => <ThRow key={t.id} t={t} name={cname(t.campaign_id)} save={save} />)}</tbody>
        </table></div>
      </div>

      <div className="card section">
        <h2>Assumptions and data-derived inputs</h2>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>Input</th><th>Type</th><th className="num">Value</th><th>Note</th></tr></thead>
          <tbody>{Object.entries(data.assumptions).map(([k, a]: any) => <AsRow key={k} k={k} a={a} save={save} />)}</tbody>
        </table></div>
        <div className="tiny" style={{ marginTop: 6 }}>Each campaign&apos;s expected show-up prior (seeded from its 2025 show-up) is edited on the campaign page.</div>
      </div>
    </div>
  );
}

function ThRow({ t, name, save }: any) {
  const [v, setV] = useState(t);
  const dirty = JSON.stringify(v) !== JSON.stringify(t);
  return (
    <tr>
      <td>{name}</td>
      <td><select value={v.metric} onChange={(e) => setV({ ...v, metric: e.target.value })}><option value="projected_cpa">₹ per attendee</option><option value="cost_per_confirmed">₹ per confirmed</option></select></td>
      <td className="num"><input type="number" style={{ width: 70 }} value={v.scale_at} onChange={(e) => setV({ ...v, scale_at: e.target.value })} /></td>
      <td className="num"><input type="number" style={{ width: 70 }} value={v.stop_at} onChange={(e) => setV({ ...v, stop_at: e.target.value })} /></td>
      {["scale_action", "change_action", "stop_action"].map((k) => <td key={k}><input style={{ width: 170 }} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></td>)}
      <td><button className="small" disabled={!dirty} onClick={() => save({ type: "threshold", ...v }, `Rule for ${name} saved`)}>Save</button></td>
    </tr>
  );
}
function AsRow({ k, a, save }: any) {
  const [v, setV] = useState(String(a.value));
  return (
    <tr>
      <td>{a.label}<div className="tiny">{k}</div></td>
      <td><span className="tag">{a.kind}</span></td>
      <td className="num"><input type="number" style={{ width: 100 }} value={v} onChange={(e) => setV(e.target.value)} /> {v !== String(a.value) && <button className="small" onClick={() => save({ type: "assumption", key: k, value: v }, `${a.label} updated`)}>Save</button>}</td>
      <td className="small muted">{a.note}</td>
    </tr>
  );
}
