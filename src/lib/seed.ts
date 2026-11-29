import Papa from "papaparse";
import type { Db } from "./db";

/** Returns the text of data/seed/<name>.csv. Node reads the file; Cloudflare Workers fetches it from the static assets. */
export type SeedLoader = (name: string) => Promise<string>;

export const nodeLoader: SeedLoader = async (name) => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  return fs.readFileSync(path.join(process.cwd(), "data", "seed", `${name}.csv`), "utf8");
};

let cache: Record<string, Record<string, string>[]> = {};
function csv(name: string): Record<string, string>[] {
  if (!cache[name]) throw new Error(`seed file ${name} not loaded`);
  return cache[name];
}
const FILES = ["event", "campaigns", "daily", "people", "interactions", "registrations", "history", "checkins", "targets"];
const nz = (v: string | undefined) => (v === undefined || v === "" ? null : v);

async function bulk(db: Db, table: string, cols: string[], rows: unknown[][]) {
  const size = Math.max(1, Math.floor(8000 / cols.length));
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const params: unknown[] = [];
    const values = chunk
      .map((r) => "(" + r.map((v) => (params.push(v), `$${params.length}`)).join(",") + ")")
      .join(",");
    await db.query(`insert into ${table}(${cols.join(",")}) values ${values} on conflict do nothing`, params);
  }
}

// Planning priors from the Day 1 cleaned 2025 analysis (confirmed -> attended), and optimiser limits.
const CAMPAIGN_DEFAULTS: Record<string, { showup: number; maxMult: number; minSpend: number }> = {
  C01: { showup: 0.8125, maxMult: 2.5, minSpend: 0 },
  C02: { showup: 0.5862, maxMult: 1.0, minSpend: 25000 },
  C03: { showup: 0.6034, maxMult: 1.0, minSpend: 10000 },
  C04: { showup: 0.9167, maxMult: 3.0, minSpend: 0 },
  C05: { showup: 0.8594, maxMult: 3.0, minSpend: 0 },
  C06: { showup: 0.8667, maxMult: 1.5, minSpend: 0 },
  C07: { showup: 0.8919, maxMult: 2.0, minSpend: 0 },
};

export async function seed(db: Db, load: SeedLoader = nodeLoader) {
  cache = {};
  for (const f of FILES) cache[f] = Papa.parse<Record<string, string>>(await load(f), { header: true, skipEmptyLines: true }).data;
  const ev = csv("event")[0];
  await db.query(
    `insert into event(id,name,history_start,history_end,starts_at,ends_at,timezone,currency) values (1,$1,$2,$3,$4,$5,$6,$7) on conflict (id) do nothing`,
    [ev.event_name, ev.history_start.slice(0, 10), ev.history_end.slice(0, 10), ev.event_starts_at, ev.event_ends_at, ev.timezone, ev.currency]
  );

  const camps = csv("campaigns");
  const owners = new Map<string, string>();
  for (const c of camps) owners.set(c.owner_id, c.owner_name);
  const ownerRows: unknown[][] = [...owners].map(([id, name]) => [id, name, "Campaign owner"]);
  ownerRows.push(["T01", "Prakhar Singh", "Growth lead (added for the 2026 plan)"]);
  await bulk(db, "owners", ["id", "name", "role"], ownerRows);

  await bulk(
    db,
    "campaigns",
    ["id", "name", "channel", "owner_id", "target_audience", "objective", "status", "planned_start_at", "planned_end_at", "expected_showup", "max_spend_multiple", "min_spend_inr", "created_at"],
    camps.map((c) => {
      const d = CAMPAIGN_DEFAULTS[c.campaign_id] ?? { showup: 0.77, maxMult: 1, minSpend: 0 };
      return [c.campaign_id, c.campaign_name, c.channel, c.owner_id, c.target_audience, c.objective, "active", c.planned_start_at, c.planned_end_at, d.showup, d.maxMult, d.minSpend, c.created_at];
    })
  );

  await bulk(
    db,
    "daily_activity",
    ["id", "campaign_id", "activity_date", "impressions", "clicks", "reported_reach", "lp_sessions", "reg_starts", "spend_inr", "platform", "source"],
    csv("daily").map((r) => [r.activity_id, r.campaign_id, r.activity_date.slice(0, 10), +r.impressions, +r.clicks, +r.reported_reach, +r.landing_page_sessions, +r.registration_starts, +r.marketing_spend_inr, r.platform, "dataset"])
  );
  await bulk(
    db,
    "people",
    ["id", "name", "person_type", "first_seen_at", "first_touch_source", "first_campaign_id"],
    csv("people").map((r) => [r.person_id, r.person_name, r.person_type, r.first_seen_at, nz(r.first_touch_source), nz(r.first_campaign_id)])
  );
  await bulk(
    db,
    "interactions",
    ["id", "person_id", "campaign_id", "occurred_at", "event_type"],
    csv("interactions").map((r) => [r.interaction_id, r.person_id, nz(r.campaign_id), r.occurred_at, r.event_type])
  );
  await bulk(
    db,
    "registrations",
    ["id", "person_id", "campaign_id", "registered_at"],
    csv("registrations").map((r) => [r.registration_id, r.person_id, nz(r.campaign_id), r.registered_at])
  );
  await bulk(
    db,
    "registration_history",
    ["id", "registration_id", "person_id", "campaign_id", "effective_at", "status"],
    csv("history").map((r) => [r.history_id, r.registration_id, r.person_id, nz(r.campaign_id), r.effective_at, r.status])
  );
  await bulk(
    db,
    "checkins",
    ["id", "person_id", "registration_id", "campaign_id", "occurred_at", "result", "verification", "source"],
    csv("checkins").map((r) => [r.event_id, r.person_id, nz(r.registration_id), nz(r.campaign_id), r.occurred_at, r.result, r.verification, r.source])
  );

  const tv: unknown[][] = csv("targets").map((r) => [r.target_version, r.effective_at, +r.identified_external_people_goal, +r.registration_goal, +r.unique_external_visitors_goal, +r.marketing_budget_inr, "dataset", "From the provided dataset"]);
  tv.push(["2026 Base case (Bengaluru)", "2026-01-15 09:00:00", 3695, 2956, 2150, 300000, "plan", "2025 channel mix scaled to Rs 3L at beta 0.6, 2025 show-up, 125 walk-ins (Day 1 model)"]);
  tv.push(["2026 Stretch target (Bengaluru)", "2026-01-15 09:00:00", 3800, 3196, 2800, 300000, "plan", "Reallocate to peer channels + Rs 10k no-show push + 200 walk-ins (Day 1 model)"]);
  await bulk(db, "target_versions", ["name", "effective_at", "identified_goal", "registration_goal", "attendee_goal", "budget_inr", "origin", "notes"], tv);

  const peer = { scale: "Recruit/fund more of what works (e.g. +20 ambassadors, next 10 colleges)", change: "Review the offer and the follow-up; move effort to top performers", stop: "Stop new spend; move budget to the bet with the lowest projected cost" };
  const th: unknown[][] = [
    [null, "projected_cpa", 110, 150, peer.scale, peer.change, peer.stop, "Default for any campaign without its own rule"],
    ["C05", "projected_cpa", 70, 150, "Raise the reward cap and add a second tier", "Test a different reward; check invite-to-registration", "Pause rewards but keep the share link", "Slide 3: referral engine"],
    ["C04", "projected_cpa", 90, 150, "Sign the next 10 colleges", "Free passes for organisers (1 per 10 sign-ups)", "Stop signing new colleges; keep top 10; move money to referrals", "Slide 3: college group pass"],
    ["C01", "projected_cpa", 110, 150, "Recruit 20 more ambassadors", "Push the active share; pay per verified attendee", "Drop inactive ambassadors; move their colleges to top performers", "Slide 3: peer network"],
    ["C07", "projected_cpa", 110, 150, peer.scale, peer.change, "Drop the group; move budget", "Slide 3: peer network"],
    ["C06", "projected_cpa", 110, 150, "Add search content", peer.change, peer.stop, "Slide 3: peer network"],
    ["C02", "cost_per_confirmed", 150, 150, "Add Rs 10k (only if re-confirm >= 75% for 7 days)", "Retarget only page visitors and brochure downloaders", "Cut it and move the money to the bet with the lowest projected cost", "Slide 3: kept as retargeting only"],
    ["C03", "cost_per_confirmed", 150, 150, "Add Rs 10k (only if re-confirm >= 75% for 7 days)", "Keep one creator test", "Cut it and move the money to the bet with the lowest projected cost", "Slide 3: one creator test"],
  ];
  await bulk(db, "thresholds", ["campaign_id", "metric", "scale_at", "stop_at", "scale_action", "change_action", "stop_action", "note"], th);

  await bulk(db, "assumptions", ["key", "value", "label", "kind", "note"], [
    ["expected_walkins", 125, "Expected walk-ins (no registration)", "data", "2025 actual: 125 verified walk-ins"],
    ["runrate_window_days", 14, "Run-rate window for the projection (days)", "assumption", "Recent daily registrations are extrapolated to the event start"],
    ["beta", 0.6, "Spend elasticity (attendees ~ spend^beta)", "assumption", "Doubling spend gives 1.52x attendees"],
    ["stretch_showup", 0.85, "Show-up the no-show push would give the 2025 mix", "assumption", "Recovers ~35% of no-shows"],
    ["noshow_budget_inr", 10000, "No-show push budget (Rs)", "assumption", "WhatsApp re-confirm, reminders, waitlist release"],
    ["stretch_walkins", 200, "Walk-ins with day-of capture", "assumption", "Ambassadors with QR sign-up near the venue"],
    ["planning_budget_inr", 300000, "Planning budget (Rs)", "assumption", "2026 budget = 2025 revised budget"],
    ["per_day_capacity", 4000, "Safe admits per day at the venue", "assumption", "BIEC hall plan"],
    ["admits_per_unique", 1.35, "Admissions per unique attendee", "data", "2025: 2,775 day-admits / 2,050 people"],
    ["pacing_change_pct", 90, "Pacing below this % of plan = change", "assumption", "Slide 3: whole plan"],
  ]);

  await db.query(
    `insert into tasks(title, description, campaign_id, owner_id, due_date, status, priority, created_by) values
     ('Build referral share link + reward rule', 'Reward unlocks when the friend attends (Slide 2, idea 1).', 'C05', 'T06', '2025-02-10', 'done', 'high', 'user'),
     ('WhatsApp re-confirm 7 days out', 'Ask "still coming?"; release non-reply seats to the waitlist (idea 2).', null, 'T01', '2025-04-05', 'todo', 'high', 'user'),
     ('Pilot college group pass in 10 colleges', 'Roll out only if each college delivers >= 15 group sign-ups (idea 3).', 'C04', 'T03', '2025-03-01', 'in_progress', 'high', 'user'),
     ('Review Paid Social cost per confirmed', 'Stop line is Rs 150 per confirmed after 7 days.', 'C02', 'T04', '2025-03-20', 'todo', 'medium', 'user')`
  );
  await db.query(`insert into change_log(entity, action, summary) values ('database','seed','Loaded the CampusFest 2025 dataset (import-retry copies removed)')`);
}
