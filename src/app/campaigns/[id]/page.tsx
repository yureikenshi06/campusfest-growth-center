"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { api, useApp, useData } from "@/components/AppContext";
import { inr, num, pct, FLAG_LABEL } from "@/lib/format";

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { snapshot, meta, bump, ask } = useApp();
  const { data } = useData<any>(`/api/campaigns/${id}`);
  const { data: list } = useData<any>(`/api/campaigns${snapshot ? `?snapshot=${snapshot}` : ""}`);
  const [c, setC] = useState<any>(null);
  const [spendTotal, setSpendTotal] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [act, setAct] = useState<any>({ activity_date: "", spend_inr: "" });
  const [res, setRes] = useState<any>({ date: "", identified: "", registered: "", confirmed: "", attended: "" });
  const [edit, setEdit] = useState<Record<string, any>>({});
  const [th, setTh] = useState<any>(null);
  useEffect(() => { if (data?.campaign) { setC({ ...data.campaign, expected_showup: data.campaign.expected_showup !== null ? Math.round(data.campaign.expected_showup * 1000) / 10 : "" }); setTh(data.thresholds[0] ?? null); } }, [data]);
  const m = list?.campaigns.find((x: any) => x.campaign_id === id);

  const run = async (fn: () => Promise<any>, ok: string) => {
    try { await fn(); setMsg({ ok }); bump(); } catch (e: any) { setMsg({ err: e.message }); }
  };
  if (!data) return <div className="muted">Loading…</div>;
  if (!data.campaign) return <div className="card">Campaign not found. <Link href="/campaigns">Back</Link></div>;
  if (!c) return null;
  const F = (k: string, label: string, type = "text") => (
    <label className="f">{label}<input type={type} value={c[k] ?? ""} onChange={(e) => setC({ ...c, [k]: e.target.value })} /></label>
  );
  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div><Link href="/campaigns" className="small">← Campaigns</Link><h1>{data.campaign.name}</h1><div className="muted small">{id} · {data.campaign.channel} · data as of {list?.snapshot}</div></div>
        <div className="row">
          <button onClick={() => ask(`Diagnose ${data.campaign.name}: how is it doing against its thresholds, where is its bottleneck, and what should we do?`)}>Ask the analyst</button>
          <button className="danger" onClick={() => { if (confirm(`Delete ${data.campaign.name} and its activity rows?`)) run(async () => { await api(`/api/campaigns/${id}`, { method: "DELETE" }); location.href = "/campaigns"; }, "Deleted"); }}>Delete</button>
        </div>
      </div>
      {msg.ok && <div className="alert scale small" style={{ marginBottom: 10 }}>✓ {msg.ok}. Analytics recomputed.</div>}
      {msg.err && <div className="alert stop small" style={{ marginBottom: 10 }}>{msg.err}</div>}

      {m && (
        <div className="grid g4" style={{ marginBottom: 14 }}>
          <div className="card kpi"><div className="label">Spend to date</div><div className="value">{inr(m.spend_inr)}</div><div className="sub">{m.planned_budget_inr ? `${pct(m.budget_burn, 0)} of ${inr(m.planned_budget_inr)} planned` : "No planned budget set"}</div></div>
          <div className="card kpi"><div className="label">Registered → confirmed</div><div className="value">{num(m.registered)} → {num(m.confirmed)}</div><div className="sub">{inr(m.cost_per_registration)} per registration · {inr(m.cost_per_confirmed)} per confirmed</div></div>
          <div className="card kpi"><div className="label">Attendees</div><div className="value">{num(m.attendees)}</div><div className="sub">Show-up {pct(m.showup)} · projected {num(m.projected_attendees)} at {pct(m.expected_showup, 0)} prior</div></div>
          <div className="card kpi"><div className="label">Flag</div><div className="value">{m.flag && <span className={`pill ${m.flag.level}`}>{FLAG_LABEL[m.flag.level]}</span>}</div><div className="sub">{m.flag?.reason}{m.flag?.action ? `. Action: ${m.flag.action}` : ""}</div></div>
        </div>
      )}

      <div className="grid g2">
        <div className="card">
          <h2>Campaign details</h2>
          <div className="form">
            {F("name", "Name")}
            <label className="f">Owner<select value={c.owner_id ?? ""} onChange={(e) => setC({ ...c, owner_id: e.target.value })}><option value="">Unassigned</option>{meta?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label className="f">Status<select value={c.status} onChange={(e) => setC({ ...c, status: e.target.value })}>{["planned", "active", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}</select></label>
            {F("channel", "Channel")}
            {F("planned_budget_inr", "Planned budget (₹)", "number")}
            {F("expected_showup", "Expected show-up (%)", "number")}
            {F("planned_start_at", "Planned start", "date")}
            {F("planned_end_at", "Planned end", "date")}
            {F("min_spend_inr", "Optimiser floor (₹)", "number")}
            {F("max_spend_multiple", "Optimiser ceiling (× spend)", "number")}
          </div>
          <label className="f" style={{ marginTop: 10 }}>Objective<input value={c.objective ?? ""} onChange={(e) => setC({ ...c, objective: e.target.value })} /></label>
          <label className="f" style={{ marginTop: 10 }}>Notes<textarea rows={2} value={c.notes ?? ""} onChange={(e) => setC({ ...c, notes: e.target.value })} /></label>
          <div className="row" style={{ marginTop: 10 }}><button className="primary" onClick={() => run(() => api(`/api/campaigns/${id}`, { method: "PATCH", json: c }), "Campaign saved")}>Save details</button></div>
        </div>

        <div className="list">
          <div className="card">
            <h2>Change spend</h2>
            <div className="small muted" style={{ marginBottom: 8 }}>Set the total spend to date. The app posts one adjustment row for the difference, so the ledger stays auditable. Or edit individual days below.</div>
            <div className="row">
              <input type="number" placeholder={String(m?.spend_inr ?? "")} value={spendTotal} onChange={(e) => setSpendTotal(e.target.value)} />
              <button className="primary" disabled={spendTotal === ""} onClick={() => run(async () => { await api(`/api/campaigns/${id}`, { method: "PATCH", json: { spend_total_inr: spendTotal, as_of_date: snapshot ?? undefined } }); setSpendTotal(""); }, "Spend updated")}>Set total spend</button>
            </div>
          </div>
          <div className="card">
            <h2>Log a day of activity</h2>
            <div className="form">
              <label className="f">Date<input type="date" value={act.activity_date} onChange={(e) => setAct({ ...act, activity_date: e.target.value })} /></label>
              {["spend_inr", "impressions", "clicks", "lp_sessions", "reg_starts"].map((k) => <label key={k} className="f">{k.replace("_inr", " (₹)").replace("_", " ")}<input type="number" value={act[k] ?? ""} onChange={(e) => setAct({ ...act, [k]: e.target.value })} /></label>)}
            </div>
            <div className="row" style={{ marginTop: 8 }}><button onClick={() => run(() => api(`/api/campaigns/${id}/activity`, { method: "POST", json: act }), "Activity logged")} disabled={!act.activity_date}>Add row</button></div>
          </div>
          <div className="card">
            <h2>Log funnel results</h2>
            <div className="small muted" style={{ marginBottom: 8 }}>For new campaigns or simulated outcomes. Creates external people, registrations and statuses that flow through the same cleaning rules as the dataset.</div>
            <div className="form">
              <label className="f">Date<input type="date" value={res.date} onChange={(e) => setRes({ ...res, date: e.target.value })} /></label>
              {["identified", "registered", "confirmed", "attended"].map((k) => <label key={k} className="f">{k}<input type="number" value={res[k]} onChange={(e) => setRes({ ...res, [k]: e.target.value })} /></label>)}
              <label className="f">Attended on<input type="date" value={res.attended_date ?? ""} onChange={(e) => setRes({ ...res, attended_date: e.target.value })} /></label>
            </div>
            <div className="row" style={{ marginTop: 8 }}><button onClick={() => run(() => api(`/api/campaigns/${id}/results`, { method: "POST", json: res }), "Results logged")} disabled={!res.date}>Log results</button></div>
          </div>
          {th && (
            <div className="card">
              <h2>Scale / change / stop rule</h2>
              <div className="form">
                <label className="f">Metric<select value={th.metric} onChange={(e) => setTh({ ...th, metric: e.target.value })}><option value="projected_cpa">Projected ₹ per attendee</option><option value="cost_per_confirmed">₹ per confirmed</option></select></label>
                <label className="f">Scale if ≤ (₹)<input type="number" value={th.scale_at} onChange={(e) => setTh({ ...th, scale_at: e.target.value })} /></label>
                <label className="f">Stop if &gt; (₹)<input type="number" value={th.stop_at} onChange={(e) => setTh({ ...th, stop_at: e.target.value })} /></label>
              </div>
              {["scale_action", "change_action", "stop_action"].map((k) => <label key={k} className="f" style={{ marginTop: 6 }}>{k.replace("_", " ")}<input value={th[k] ?? ""} onChange={(e) => setTh({ ...th, [k]: e.target.value })} /></label>)}
              <div className="row" style={{ marginTop: 8 }}><button onClick={() => run(() => api(`/api/settings`, { method: "POST", json: { type: "threshold", ...th } }), "Rule saved and flags recomputed")}>Save rule</button></div>
            </div>
          )}
        </div>
      </div>

      <div className="card section">
        <h2>Daily activity ({num(data.activity.length)} rows)</h2>
        <div className="table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
          <table className="small">
            <thead><tr><th>Date</th><th className="num">Spend ₹</th><th className="num">Impressions</th><th className="num">Clicks</th><th className="num">LP sessions</th><th className="num">Reg starts</th><th>Source</th><th /></tr></thead>
            <tbody>
              {data.activity.map((a: any) => {
                const e = edit[a.id];
                return (
                  <tr key={a.id}>
                    <td>{a.activity_date}</td>
                    {["spend_inr", "impressions", "clicks", "lp_sessions", "reg_starts"].map((k) => (
                      <td key={k} className="num">{e ? <input type="number" style={{ width: 90 }} value={e[k]} onChange={(ev) => setEdit({ ...edit, [a.id]: { ...e, [k]: ev.target.value } })} /> : k === "spend_inr" ? inr(a[k]) : num(a[k])}</td>
                    ))}
                    <td><span className="tag">{a.source}</span>{a.note && <div className="tiny">{a.note}</div>}</td>
                    <td className="row">
                      {e ? (<><button className="small primary" onClick={() => run(async () => { await api(`/api/activity/${a.id}`, { method: "PATCH", json: e }); setEdit({ ...edit, [a.id]: undefined }); }, "Row saved")}>Save</button><button className="small" onClick={() => setEdit({ ...edit, [a.id]: undefined })}>Cancel</button></>)
                        : (<><button className="small" onClick={() => setEdit({ ...edit, [a.id]: { ...a } })}>Edit</button><button className="small danger" onClick={() => run(() => api(`/api/activity/${a.id}`, { method: "DELETE" }), "Row deleted")}>Delete</button></>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
