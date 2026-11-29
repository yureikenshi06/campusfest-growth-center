"use client";
import { useState } from "react";
import Link from "next/link";
import { useApp, useData } from "@/components/AppContext";
import { PlanLine, CpaBars, SimpleBars, Funnel } from "@/components/charts";
import TaskForm, { type TaskDraft } from "@/components/TaskForm";
import { inr, num, pct, FLAG_LABEL } from "@/lib/format";
import { IcEye, IcPlus, IcRupee, IcSpark, IcTicket, IcUsers } from "@/components/icons";

function Kpi({ label, value, sub, progress, marker, icon: Icon, tint, chip }: { label: string; value: string; sub?: React.ReactNode; progress?: number | null; marker?: number | null; icon: (p: any) => React.ReactNode; tint: string; chip?: { text: string; tone: "good" | "warn" | "crit" } | null }) {
  return (
    <div className="card kpi">
      <div className="top">
        <div className="ico" style={{ background: `color-mix(in srgb, ${tint} 14%, transparent)`, color: tint }}><Icon /></div>
        <div className="label">{label}</div>
      </div>
      <div className="value">{value}{chip && <span className={`chip ${chip.tone}`}>{chip.text}</span>}</div>
      {sub && <div className="sub">{sub}</div>}
      {progress !== undefined && progress !== null && (
        <div className="bar" title="Share of goal; the black tick is the linear plan to date">
          <i style={{ width: `${Math.min(100, progress * 100)}%`, background: progress >= 1 ? "var(--good)" : "var(--s1)" }} />
          {marker !== undefined && marker !== null && <b style={{ left: `${Math.min(100, marker * 100)}%` }} />}
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const { snapshot, ask } = useApp();
  const [version, setVersion] = useState<string>("");
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const { data: d, error } = useData<any>(`/api/overview?${new URLSearchParams({ ...(snapshot ? { snapshot } : {}), ...(version ? { version } : {}) })}`);
  if (error) return <div className="card err">Could not load the dashboard: {error}</div>;
  if (!d) return (
    <div className="loading">
      <div className="skeleton" style={{ height: 56, width: 380 }} />
      <div className="grid g4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 150 }} />)}</div>
      <div className="grid g3"><div className="skeleton" style={{ height: 320, gridColumn: "span 2" }} /><div className="skeleton" style={{ height: 320 }} /></div>
    </div>
  );
  const tone = (r: number | null | undefined, good = 1, warn = 0.85) => (r === null || r === undefined ? null : r >= good ? "good" : r >= warn ? "warn" : "crit") as "good" | "warn" | "crit" | null;
  const chipOf = (r: number | null | undefined) => { const t = tone(r); return t ? { text: pct(r!, 0), tone: t } : null; };

  const tv = d.targets_vs_actual as any[];
  const t = (m: string) => tv.find((x) => x.metric.startsWith(m));
  const att = t("Unique"), reg = t("People with"), idn = t("Identified"), spend = t("Marketing");
  const T = d.totals;
  const stopLine = d.flags.find((f: any) => f.metric === "projected_cpa")?.stop_at ?? 150;
  const flagged = (d.flags as any[]).filter((f) => f.level === "stop" || f.level === "change");
  const plan2026 = (d.target_versions as any[]).filter((v) => v.origin === "plan");
  const status = d.event_over ? "Event is over: actuals are final" : d.event_started ? "Event in progress" : `${d.days_to_event} days to the event`;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Attendee growth dashboard</h1>
          <div className="muted small">{d.event.name} · {d.event.starts_at.slice(0, 10)} to {d.event.ends_at.slice(0, 10)} · data as of end of {d.snapshot} · {status}</div>
        </div>
        <label className="f" style={{ minWidth: 260 }}>Compare against target version
          <select value={version} onChange={(e) => setVersion(e.target.value)}>
            <option value="">In effect on {d.snapshot}{d.target_version && !version ? `: ${d.target_version.name}` : ""}</option>
            {d.target_versions.map((v: any) => <option key={v.id} value={v.id}>{v.name} (from {v.effective_at.slice(0, 10)})</option>)}
          </select>
        </label>
      </div>

      <div className="grid g4">
        <Kpi label="Unique verified attendees" value={num(T.attendees)} icon={IcTicket} tint="var(--s1)" chip={att ? chipOf(d.event_over ? att.pct_of_goal : att.projected_pct) : null}
          sub={<>{att ? <>Goal {num(att.goal)} · {pct(att.pct_of_goal, 0)} of goal</> : "No target"}<br />{d.event_over ? `${num(d.walkins)} walk-ins included` : <>Projected <strong>{num(d.projection.total)}</strong> ({att ? pct(att.projected_pct, 0) : "—"} of goal)</>}</>}
          progress={att ? (d.event_over ? att.pct_of_goal : att.projected_pct) : null} />
        <Kpi label="People with a registration" value={num(T.registered)} icon={IcUsers} tint="var(--s7)" chip={reg ? chipOf(reg.pct_of_goal) : null}
          sub={reg ? <>Goal {num(reg.goal)} · {pct(reg.pct_of_goal, 0)} · pacing {pct(reg.pacing_pct, 0)} of plan to date</> : null}
          progress={reg?.pct_of_goal} marker={reg && reg.goal ? reg.plan_to_date / reg.goal : null} />
        <Kpi label="Identified external people" value={num(T.identified)} icon={IcEye} tint="var(--s3)" chip={idn ? chipOf(idn.pct_of_goal) : null}
          sub={idn ? <>Goal {num(idn.goal)} · {pct(idn.pct_of_goal, 0)} · pacing {pct(idn.pacing_pct, 0)}</> : null}
          progress={idn?.pct_of_goal} marker={idn && idn.goal ? idn.plan_to_date / idn.goal : null} />
        <Kpi label="Marketing spend" value={inr(T.spend_inr)} icon={IcRupee} tint="var(--s2)"
          sub={spend ? <>Budget {inr(spend.goal)} · {pct(spend.pct_of_goal, 0)} burned · {d.event_over ? `${inr(T.cpa_per_attendee)} per attendee` : `${inr(T.cost_per_confirmed)} per confirmed`}</> : null}
          progress={spend?.pct_of_goal} marker={spend && spend.goal ? spend.plan_to_date / spend.goal : null} />
      </div>

      <div className="grid g3 section">
        <div className="card" style={{ gridColumn: "span 2" }}>
          <div className="card-head">
            <div><h2>What needs a decision</h2><div className="tiny">Flags come from the scale / change / stop rules on Plan &amp; rules.</div></div>
            <button className="small" onClick={() => ask("Which campaigns should we scale, change or stop right now, and why? Recommend where to move budget.")}><span className="row" style={{ gap: 6 }}><IcSpark width={14} height={14} />Ask the analyst</span></button>
          </div>
          <div className="list">
            {d.plan_flags.map((f: string) => (
              <div key={f} className="decision plan"><div className="d-ico">◆</div><div><div className="d-title">Plan</div><div className="d-body">{f}</div></div><div /></div>
            ))}
            {flagged.map((f: any) => (
              <div key={f.campaign_id} className={`decision ${f.level}`}>
                <div className="d-ico">{f.level === "stop" ? "■" : "◆"}</div>
                <div>
                  <div className="d-title">{f.name} <span className={`pill ${f.level}`} style={{ marginLeft: 4 }}>{FLAG_LABEL[f.level]}</span> <span className="tiny">· {f.owner_name}</span></div>
                  <div className="d-body">{String(f.reason).replace(/^Rs per/, "Cost per").replace(/Rs ?/g, "₹")}.{f.action && <> <strong style={{ color: "var(--text)", fontWeight: 600 }}>Rule:</strong> {f.action}.</>}</div>
                </div>
                <div className="d-act">
                  <button className="small" onClick={() => ask(`Diagnose ${f.name}: why is it flagged ${f.level}, and what should we do?`)}>Why?</button>
                  <button className="small primary" onClick={() => setDraft({ title: `${f.level === "stop" ? "Cut" : "Fix"} ${f.name}: ${f.action ?? "review"}`, description: `${f.reason} (${f.rule_source}). Data as of ${d.snapshot}.`, campaign_id: f.campaign_id, priority: f.level === "stop" ? "high" : "medium", owner_id: d.campaigns.find((c: any) => c.campaign_id === f.campaign_id)?.owner_id })}>Create task</button>
                </div>
              </div>
            ))}
            {d.bottlenecks.slice(0, 4).map((b: any) => (
              <div key={b.campaign_id + b.stage} className="decision neck">
                <div className="d-ico">↓</div>
                <div>
                  <div className="d-title">Bottleneck · {b.name}</div>
                  <div className="d-body">{b.stage} is <strong style={{ color: "var(--text)" }}>{pct(b.rate)}</strong> vs {pct(b.benchmark)} across all campaigns{b.people_lost_vs_benchmark ? `, about ${num(b.people_lost_vs_benchmark)} people lost vs the benchmark` : ""}.
                    {b.other_weak_stages?.length ? <> Also weak: {b.other_weak_stages.join("; ")}.</> : null}</div>
                </div>
                <div />
              </div>
            ))}
            {!flagged.length && !d.plan_flags.length && <div className="muted">No campaign is past its change or stop line.</div>}
          </div>
        </div>
        <div className="card">
          <h2>Projected attendees</h2>
          <div className="hero-num">{num(d.projection.total)}</div>
          <div className="small muted" style={{ margin: "4px 0 12px" }}>{d.projection.method}</div>
          {!d.event_over && (
            <table className="small"><tbody>
              <tr><td>Confirmed × expected show-up</td><td className="num">{num(d.projection.locked_in)}</td></tr>
              <tr><td>Run-rate: {num(d.projection.reg_per_day_recent, 1)} regs/day × {d.projection.days_to_event} days</td><td className="num">{num(d.projection.run_rate_add)}</td></tr>
              <tr><td>Expected walk-ins <span className="tag">assumption</span></td><td className="num">{num(d.projection.walkins)}</td></tr>
            </tbody></table>
          )}
          <h3 style={{ marginTop: 18 }}>Against the target bands</h3>
          <div>
            {[...(d.target_version ? [d.target_version] : []), ...plan2026.filter((p: any) => p.id !== d.target_version?.id)].map((v: any) => {
              const r = d.projection.total / v.attendee_goal;
              return (
                <div key={v.id} className="band">
                  <div className="row"><span>{v.name}</span><span><span className="muted">{num(v.attendee_goal)} · </span><strong>{pct(r, 0)}</strong></span></div>
                  <div className="bar"><i style={{ width: `${Math.min(100, r * 100)}%`, background: r >= 1 ? "var(--good)" : r >= 0.85 ? "var(--s1)" : "var(--s4)" }} /></div>
                </div>
              );
            })}
          </div>
          <div className="tiny" style={{ marginTop: 8 }}>Show-up priors and walk-ins are editable on Plan &amp; rules.</div>
        </div>
      </div>

      <div className="grid g2 section">
        <div className="card">
          <h2>Funnel</h2>
          <div className="card-sub">Unique external people at each stage</div>
          <Funnel stages={d.funnel} />
          <h3 style={{ marginTop: 18 }}>Biggest leaks</h3>
          <div className="leaks" style={{ marginTop: 0 }}>
            {d.leaks.map((l: any) => <div key={l.from} className="leak"><div className="l-n">−{num(l.lost)}</div><div className="l-t">{l.from} → {l.to}</div></div>)}
          </div>
          {d.leaks.find((l: any) => l.detail) && <div className="tiny" style={{ marginTop: 8 }}>Registered but not confirmed: {Object.entries(d.leaks.find((l: any) => l.detail).detail).map(([k, v]) => `${v} ${k}`).join(", ")}.</div>}
        </div>
        <div className="card">
          <h2>Cost by campaign vs the stop line</h2>
          <div className="card-sub">Lower is better. Bars past the dashed line breach the stop rule.</div>
          <CpaBars rows={d.flags.map((f: any) => ({ name: f.name, value: f.value, level: f.level, metric: f.metric }))} stopLine={stopLine} />
          <div className="legend"><span><i style={{ background: "var(--good)" }} />▲ Scale</span><span><i style={{ background: "var(--warn)" }} />◆ Change</span><span><i style={{ background: "var(--crit)" }} />■ Stop</span></div>
          <div className="tiny" style={{ marginTop: 6 }}>Paid Social and Creators are judged on ₹ per confirmed; others on {d.event_over ? "actual" : "projected"} ₹ per attendee.</div>
        </div>
      </div>

      <div className="grid g2 section">
        <div className="card"><h2>Registrations vs plan</h2><PlanLine data={d.series} actualKey="cum_regs" planKey="plan_regs" actualName="Cumulative registrations" planName="Plan" /></div>
        <div className="card"><h2>Budget burn vs plan</h2><PlanLine data={d.series} actualKey="cum_spend" planKey="plan_spend" actualName="Cumulative spend" planName="Budget plan" money color="var(--s2)" /></div>
      </div>

      <div className="card section">
        <div className="card-head">
          <div><h2>Campaign scorecard</h2><div className="tiny">Computed live from the cleaned tables at the snapshot date.</div></div>
          <Link href="/campaigns" className="small">Edit campaigns →</Link>
        </div>
        <div className="table-wrap">
          <table className="small">
            <thead><tr>
              <th>Campaign</th><th>Status</th><th className="num">Spend</th><th className="num">Identified</th><th className="num">Registered</th><th className="num">Confirmed</th>
              <th className="num">Attended</th><th className="num">Show-up</th><th className="num">₹/registration</th><th className="num">₹/confirmed</th><th className="num">₹/attendee {d.event_over ? "" : "(proj.)"}</th><th className="num">Spend share</th><th className="num">Attendee share</th><th>Flag</th>
            </tr></thead>
            <tbody>
              {d.campaigns.map((c: any) => {
                const f = d.flags.find((x: any) => x.campaign_id === c.campaign_id);
                return (
                  <tr key={c.campaign_id}>
                    <td><Link href={`/campaigns/${c.campaign_id}`}>{c.name}</Link><div className="tiny">{c.owner_name}</div></td>
                    <td><span className={`tag st-${c.status}`}>{c.status}</span></td>
                    <td className="num">{inr(c.spend_inr)}</td><td className="num">{num(c.identified)}</td><td className="num">{num(c.registered)}</td><td className="num">{num(c.confirmed)}</td>
                    <td className="num">{num(c.attendees)}</td><td className="num">{pct(c.showup)}</td><td className="num">{inr(c.cost_per_registration)}</td><td className="num">{inr(c.cost_per_confirmed)}</td>
                    <td className="num">{inr(d.event_over ? c.cpa_per_attendee : c.projected_cpa)}</td><td className="num">{pct(c.share_of_spend, 0)}</td><td className="num">{pct(c.share_of_attendees, 0)}</td>
                    <td>{f && <span className={`pill ${f.level}`} title={f.reason}>{FLAG_LABEL[f.level]}</span>}</td>
                  </tr>
                );
              })}
              <tr className="total">
                <td>All campaigns{d.walkins ? ` + ${num(d.walkins)} walk-ins` : ""}</td><td /><td className="num">{inr(T.spend_inr)}</td><td className="num">{num(T.identified)}</td><td className="num">{num(T.registered)}</td><td className="num">{num(T.confirmed)}</td>
                <td className="num">{num(T.attendees)}</td><td className="num">{pct(T.showup)}</td><td className="num">{inr(T.cost_per_registration)}</td><td className="num">{inr(T.cost_per_confirmed)}</td><td className="num">{inr(d.event_over ? T.cpa_per_attendee : T.spend_inr / Math.max(1, d.projection.total))}</td><td /><td /><td />
              </tr>
            </tbody>
          </table>
        </div>
        <div className="tiny" style={{ marginTop: 6 }}>Attendee = unique external person with an admitted and verified check-in. Show-up = attendees from confirmed ÷ confirmed. Walk-ins have no campaign; zero recorded cost doesn't prove zero cost.</div>
      </div>

      <div className="grid g3 section">
        <div className="card">
          <h2>Show-up by registration month</h2>
          {d.cohorts.some((c: any) => c.showup !== null) ? (
            <SimpleBars data={d.cohorts.filter((c: any) => c.confirmed > 0).map((c: any) => ({ ...c, showup_pct: c.showup === null ? null : Math.round(c.showup * 1000) / 10 }))} x="cohort" y="showup_pct" name="Show-up %" fmt={(v) => v + "%"} />
          ) : <div className="muted small">No check-ins yet at this snapshot.</div>}
          <div className="tiny">Confirmed registrants who attended, by the month they registered.</div>
        </div>
        <div className="card">
          <h2>Admits by festival day</h2>
          {d.attendance_days.length ? <SimpleBars data={d.attendance_days} x="day" y="unique_admits" name="Unique admits" color="var(--s3)" /> : <div className="muted small">The event hasn't happened at this snapshot.</div>}
          <div className="tiny">{d.totals.attended_both_days ? `${num(d.totals.attended_both_days)} attendees (incl. walk-ins) came on both days.` : ""}</div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Open tasks</h2><Link href="/tasks" className="small">All tasks →</Link></div>
          <div>
            {d.open_tasks.map((t: any) => (
              <div key={t.id} className="task-row">
                <div><div className="t-title">{t.title} {t.created_by === "ai" && <span className="tag ai">AI</span>}</div><div className="tiny">{t.owner ?? "Unassigned"} · {t.campaign ?? "No campaign"} · due {t.due_date ?? "—"}</div></div>
                <span className={`tag st-${t.status}`}>{t.status.replace("_", " ")}</span>
              </div>
            ))}
            {!d.open_tasks.length && <div className="muted small">No open tasks.</div>}
            <button className="small" style={{ marginTop: 12, width: "100%" }} onClick={() => setDraft({})}><span className="row" style={{ gap: 6, justifyContent: "center" }}><IcPlus width={14} height={14} />New task</span></button>
          </div>
        </div>
      </div>
      {draft && <TaskForm initial={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}
