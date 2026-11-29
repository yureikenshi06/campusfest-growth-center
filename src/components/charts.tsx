"use client";
import { ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, BarChart, Bar, ReferenceLine, Cell, LabelList } from "recharts";
import { compact, inr, num, pct } from "@/lib/format";

const axis = { stroke: "var(--text-3)", fontSize: 11, tickLine: false, axisLine: false } as const;
const grid = <CartesianGrid stroke="var(--grid)" vertical={false} />;

function TT({ active, payload, label, fmt }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tt">
      <b>{label}</b>
      {payload.filter((p: any) => p.value !== null && p.value !== undefined).map((p: any) => (
        <div key={p.dataKey}><span style={{ color: p.stroke || p.fill }}>●</span> {p.name}: {fmt ? fmt(p.value) : num(p.value)}</div>
      ))}
    </div>
  );
}

export function PlanLine({ data, actualKey, planKey, actualName, planName, money, color = "var(--s1)" }: { data: any[]; actualKey: string; planKey: string; actualName: string; planName: string; money?: boolean; color?: string }) {
  const fmt = money ? (v: number) => inr(v) : (v: number) => num(v);
  const gid = "g-" + actualKey;
  return (
    <>
      <div style={{ height: 240 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            {grid}
            <XAxis dataKey="date" {...axis} tickFormatter={(d) => d.slice(5)} minTickGap={40} />
            <YAxis {...axis} tickFormatter={(v) => (money ? "₹" : "") + compact(v)} width={48} />
            <Tooltip content={<TT fmt={fmt} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
            <Area type="monotone" dataKey={actualKey} name={actualName} stroke={color} strokeWidth={2} fill={`url(#${gid})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} isAnimationActive={false} />
            <Line type="stepAfter" dataKey={planKey} name={planName} stroke="var(--text-3)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="legend"><span><i className="line" style={{ background: color }} />{actualName}</span><span><i className="dash" />{planName} (linear pacing, steps when targets change)</span></div>
    </>
  );
}

const FLAG_COLOR: Record<string, string> = { scale: "var(--good)", change: "var(--warn)", stop: "var(--crit)", insufficient: "var(--neutral)" };

export function CpaBars({ rows, stopLine }: { rows: { name: string; value: number | null; level: string; metric: string }[]; stopLine: number }) {
  const data = rows.filter((r) => r.value !== null).sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
  return (
    <div style={{ height: Math.max(180, data.length * 34 + 30) }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 48, left: 4, bottom: 4 }} barCategoryGap={8}>
          <CartesianGrid stroke="var(--grid)" horizontal={false} />
          <XAxis type="number" {...axis} tickFormatter={(v) => "₹" + v} />
          <YAxis type="category" dataKey="name" {...axis} width={130} tick={{ fill: "var(--text-2)", fontSize: 12 }} />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }: any) => active && payload?.length ? <div className="tt"><b>{payload[0].payload.name}</b>{inr(payload[0].value)} {payload[0].payload.metric === "cost_per_confirmed" ? "per confirmed" : "per attendee"}<br />Status: {payload[0].payload.level}</div> : null} />
          <ReferenceLine x={stopLine} stroke="var(--crit)" strokeDasharray="4 3" label={{ value: `stop ₹${stopLine}`, position: "top", fill: "var(--text-2)", fontSize: 11 }} />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={22} isAnimationActive={false}>
            {data.map((d) => <Cell key={d.name} fill={FLAG_COLOR[d.level]} />)}
            <LabelList dataKey="value" position="right" formatter={(v: any) => "₹" + Math.round(v)} style={{ fill: "var(--text)", fontSize: 12, fontWeight: 600 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleBars({ data, x, y, name, fmt, color = "var(--s1)", height = 200, refY }: { data: any[]; x: string; y: string; name: string; fmt?: (v: number) => string; color?: string; height?: number; refY?: { v: number; label: string } }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
          {grid}
          <XAxis dataKey={x} {...axis} />
          <YAxis {...axis} tickFormatter={(v) => (fmt ? fmt(v) : compact(v))} width={44} />
          <Tooltip content={<TT fmt={fmt} />} cursor={{ fill: "var(--surface-2)" }} />
          {refY && <ReferenceLine y={refY.v} stroke="var(--text-2)" strokeDasharray="4 3" label={{ value: refY.label, position: "insideTopRight", fill: "var(--text-2)", fontSize: 11 }} />}
          <Bar dataKey={y} name={name} fill={color} radius={[6, 6, 0, 0]} maxBarSize={44} isAnimationActive={false}>
            <LabelList dataKey={y} position="top" formatter={(v: any) => (fmt ? fmt(v) : num(v))} style={{ fill: "var(--text-2)", fontSize: 11 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Funnel({ stages }: { stages: { stage: string; value: number; kind: string }[] }) {
  const people = stages.filter((s) => s.kind === "people");
  const max = Math.max(...people.map((s) => s.value), 1);
  return (
    <div className="funnel">
      {people.map((s, i) => {
        const prev = i ? people[i - 1].value : null;
        return (
          <div key={s.stage} className="funnel-row">
            <div className="fr-top">
              <span className="fr-name">{s.stage}</span>
              <span><span className="fr-val">{num(s.value)}</span>{prev ? <span className="fr-conv">{pct(s.value / prev)} of previous</span> : null}</span>
            </div>
            <div className="fr-track"><i style={{ width: `${(s.value / max) * 100}%`, opacity: 1 - i * 0.14 }} /></div>
          </div>
        );
      })}
      <div className="tiny">Above the funnel (anonymous events, not people): {stages.filter((s) => s.kind !== "people").map((s) => `${s.stage} ${num(s.value)}`).join(" · ")}</div>
    </div>
  );
}
