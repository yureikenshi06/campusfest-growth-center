"use client";
import { useApp, useData } from "@/components/AppContext";
import { num } from "@/lib/format";

export default function DataPage() {
  const { snapshot } = useApp();
  const { data } = useData<any>(`/api/changes${snapshot ? `?snapshot=${snapshot}` : ""}`);
  if (!data) return <div className="muted">Loading…</div>;
  return (
    <div>
      <div className="page-head"><div><h1>Data &amp; changes</h1><div className="muted small">How the numbers are built, what was excluded, and every edit made in the app.</div></div></div>
      <div className="grid g2">
        <div className="card">
          <h2>Cleaning rules (applied live, in every query)</h2>
          <ul className="small" style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 6 }}>
            <li>Only <strong>external</strong> people count. Internal, staff and test identities are excluded from every target metric.</li>
            <li>Import-retry copies (same stable ID) are removed when the data is loaded.</li>
            <li>Registration status = the <strong>latest version</strong> per registration as of the snapshot. A new status is not a new person.</li>
            <li>Attendee = <strong>distinct external person</strong> with an admitted <em>and</em> verified check-in. Denied, pending or unverified rows never count.</li>
            <li>Every table is filtered to the end of the snapshot day, so no later outcome leaks into an earlier date.</li>
            <li>Joins use IDs, never names (6 people share a display name).</li>
            <li>Impressions, clicks, reach and sessions are anonymous event counts, used only for ratios.</li>
          </ul>
        </div>
        <div className="card">
          <h2>Excluded at {data.snapshot}</h2>
          <div className="table-wrap"><table className="small"><thead><tr><th>Person type</th><th className="num">People</th><th className="num">Registrations</th><th className="num">Admitted</th></tr></thead>
            <tbody>{data.exclusions.by_person_type.map((r: any) => <tr key={r.person_type}><td>{r.person_type}{r.person_type === "external" ? " (counted)" : " (excluded)"}</td><td className="num">{num(r.people)}</td><td className="num">{num(r.registrations)}</td><td className="num">{num(r.admitted)}</td></tr>)}</tbody></table></div>
          <div className="small" style={{ marginTop: 8 }}>External check-in rows: {num(data.exclusions.checkin_rows.valid_rows)} valid (admitted + verified), {num(data.exclusions.checkin_rows.not_valid_rows)} denied/pending/unverified.</div>
          <h3 style={{ marginTop: 12 }}>Not in the data</h3>
          <div className="small muted">Reasons for no-shows or cancellations, demographics, college names, the 2025 city, ticket prices or revenue, per-campaign budgets, ad-level detail, unique reach, walk-in acquisition cost, 2026 actuals. The analyst says so when asked.</div>
        </div>
      </div>
      <div className="card section">
        <h2>Change log</h2>
        <div className="table-wrap" style={{ maxHeight: 520, overflowY: "auto" }}><table className="small">
          <thead><tr><th>When (server time)</th><th>Entity</th><th>Action</th><th>Summary</th></tr></thead>
          <tbody>{data.changes.map((c: any) => <tr key={c.id}><td>{c.at}</td><td>{c.entity} {c.entity_id && <span className="tiny">{c.entity_id}</span>}</td><td>{c.action}</td><td>{c.summary}</td></tr>)}</tbody>
        </table></div>
      </div>
    </div>
  );
}
