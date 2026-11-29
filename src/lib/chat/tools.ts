import { q, getDb } from "../db";
import {
  overview, campaignFunnel, cohortShowup, attendanceByDay, assumptions, thresholds, resolveSnapshot, dataBounds,
  targetVersions, exclusions, type CampaignRow,
} from "../analytics";
import { runPlanner } from "../planner";
import { evaluate } from "./calc";

/* Every tool computes in code against the live database and returns compact JSON. */

const r1 = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const pct = (x: number | null | undefined) => (x === null || x === undefined ? null : r1(x * 100, 1));

function compactCampaign(r: CampaignRow) {
  return {
    id: r.campaign_id, name: r.name, channel: r.channel, status: r.status, owner: r.owner_name,
    spend_inr: r.spend_inr, planned_budget_inr: r.planned_budget_inr, budget_burn_pct: pct(r.budget_burn),
    impressions: r.impressions, clicks: r.clicks, lp_sessions: r.lp_sessions,
    identified_people: r.identified, registered_people: r.registered,
    status_mix: { confirmed: r.confirmed, cancelled: r.cancelled, waitlisted: r.waitlisted, interested: r.interested },
    attendees: r.attendees, attendees_from_confirmed: r.attendees_from_confirmed, attended_both_days: r.attended_both_days,
    emailed_people: r.emailed, opted_out_people: r.opted_out,
    rates_pct: { ctr: pct(r.ctr), click_to_lp: pct(r.click_to_lp), identified_to_registered: pct(r.identified_to_registered), registered_to_confirmed: pct(r.registered_to_confirmed), showup_confirmed_to_attended: pct(r.showup) },
    cost_inr: { per_click: r1(r.cost_per_click), per_registration: r1(r.cost_per_registration), per_confirmed: r1(r.cost_per_confirmed), per_attendee_actual: r1(r.cpa_per_attendee), per_attendee_projected: r1(r.projected_cpa) },
    expected_showup_prior_pct: pct(r.expected_showup), projected_attendees: r1(r.projected_attendees, 0),
    share_of_spend_pct: pct(r.share_of_spend), share_of_attendees_pct: pct(r.share_of_attendees),
  };
}

async function findCampaign(ref?: string | null): Promise<{ id: string; name: string } | null> {
  if (!ref) return null;
  const camps = await q<{ id: string; name: string; channel: string }>(`select id, name, channel from campaigns`);
  const s = ref.toLowerCase().trim();
  const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/s$/, "");
  const STOP = new Set(["the", "campaign", "campaigns", "channel", "our", "a", "an", "of"]);
  const qTokens = s.split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(stem);
  const tokensOf = (c: { name: string; channel: string }) => new Set(`${c.name} ${c.channel}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem));
  return (
    camps.find((c) => c.id.toLowerCase() === s) ??
    camps.find((c) => c.name.toLowerCase() === s) ??
    // every meaningful word the user typed must appear in the campaign's name or channel
    (qTokens.length ? camps.filter((c) => { const t = tokensOf(c); return qTokens.every((w) => t.has(w)); }) : []).sort((a, b) => a.name.length - b.name.length)[0] ??
    null
  );
}
async function findOwner(ref?: string | null): Promise<{ id: string; name: string } | null> {
  if (!ref) return null;
  const os = await q<{ id: string; name: string }>(`select id, name from owners`);
  const s = ref.toLowerCase().trim();
  return os.find((o) => o.id.toLowerCase() === s) ?? os.find((o) => o.name.toLowerCase() === s) ?? os.find((o) => o.name.toLowerCase().split(" ").includes(s)) ?? os.find((o) => o.name.toLowerCase().includes(s)) ?? null;
}

type Ctx = { snapshot: string; sessionId: string; proposals: any[] };
type Tool = { name: string; description: string; parameters: any; run: (args: any, ctx: Ctx) => Promise<unknown> };

const S = (description: string, extra: any = {}) => ({ type: "STRING", description, ...extra });
const N = (description: string) => ({ type: "NUMBER", description });
const B = (description: string) => ({ type: "BOOLEAN", description });
const obj = (properties: any, required: string[] = []) => ({ type: "OBJECT", properties, required });
const snapArg = { snapshot_date: S("YYYY-MM-DD. Optional; defaults to the snapshot the user is viewing. All data is filtered to the end of this day.") };

async function snapOf(args: any, ctx: Ctx) {
  return resolveSnapshot(args?.snapshot_date || ctx.snapshot);
}

async function newProposal(ctx: Ctx, kind: string, payload: any, rationale: string, preview: any) {
  const id = `P${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await q(`insert into chat_proposals(id, session_id, kind, payload, rationale) values ($1,$2,$3,$4,$5)`, [id, ctx.sessionId, kind, JSON.stringify(payload), rationale]);
  const p = { id, kind, payload, preview, rationale, status: "pending" };
  ctx.proposals.push(p);
  return { proposal_id: id, status: "PENDING_USER_CONFIRMATION", preview, note: "Nothing has been changed. The user must press Confirm on the card in the chat. Tell them that." };
}

export const TOOLS: Tool[] = [
  {
    name: "get_overview",
    description: "Headline state at a snapshot: totals for the whole funnel, target version in effect and targets vs actuals (with linear pacing), budget, projection of attendees, biggest funnel leaks, plan-level flags, days to the event.",
    parameters: obj({ ...snapArg, target_version: S("Optional target version name to compare against instead of the one in effect, e.g. '2026 Stretch target'.") }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      let vid: number | null = null;
      if (a.target_version) {
        const v = (await targetVersions()).find((t) => t.name.toLowerCase().includes(String(a.target_version).toLowerCase()));
        if (!v) return { error: `No target version matches '${a.target_version}'.`, available: (await targetVersions()).map((t) => t.name) };
        vid = v.id;
      }
      const o = await overview(snap, vid);
      const t = o.totals;
      return {
        snapshot: snap, event: o.event, event_over: o.event_over, days_to_event: o.days_to_event,
        totals: { spend_inr: t.spend_inr, impressions: t.impressions, clicks: t.clicks, identified_people: t.identified, registered_people: t.registered, confirmed: t.confirmed, cancelled: t.cancelled, waitlisted: t.waitlisted, interested: t.interested, attendees_unique: t.attendees, registered_attendees: t.attendees - o.walkins, walkins: o.walkins, attended_both_days: t.attended_both_days, showup_pct: pct(t.showup), blended_cpa_inr: r1(t.cpa_per_attendee), cost_per_registration_inr: r1(t.cost_per_registration) },
        target_version: o.target_version, targets_vs_actual: o.targets_vs_actual.map((x: any) => ({ ...x, pct_of_goal: pct(x.pct_of_goal), pacing_pct: pct(x.pacing_pct), projected_pct: pct(x.projected_pct) })),
        pacing_note: "plan_to_date assumes linear pacing from history start to event start (assumption).",
        projection: o.projection, biggest_leaks: o.leaks, plan_flags: o.plan_flags,
        other_target_versions: o.target_versions.map((v) => v.name),
      };
    },
  },
  {
    name: "get_campaign_metrics",
    description: "Per-campaign KPIs at a snapshot: spend, funnel volumes, status mix, attendees, conversion rates (%), cost per click/registration/confirmed/attendee (actual and projected), shares. Omit campaign for all campaigns.",
    parameters: obj({ campaign: S("Campaign name, id or channel. Omit for all."), ...snapArg }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      const { rows, walkins, total } = await campaignFunnel(snap);
      if (a.campaign) {
        const c = await findCampaign(a.campaign);
        if (!c) return { error: `No campaign matches '${a.campaign}'.`, campaigns: rows.map((r) => r.name) };
        return { snapshot: snap, campaign: compactCampaign(rows.find((r) => r.campaign_id === c.id)!), all_campaign_benchmark: compactCampaign(total) };
      }
      return { snapshot: snap, campaigns: rows.map(compactCampaign), total: compactCampaign(total), walkins_unattributed: walkins, note: "Walk-ins have no campaign; zero recorded cost is not proof of zero cost." };
    },
  },
  {
    name: "get_flags",
    description: "Scale / change / stop status for every campaign from the stored thresholds (projected cost per attendee or cost per confirmed), with the recommended action, plus whole-plan pacing flags.",
    parameters: obj({ ...snapArg }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      const o = await overview(snap);
      return { snapshot: snap, flags: o.flags, plan_flags: o.plan_flags, rule: "projected cost per attendee = spend / (confirmed x expected show-up); after the event the actual cost per attendee is used." };
    },
  },
  {
    name: "get_bottlenecks",
    description: "For each campaign, the funnel stage where it falls furthest below the all-campaign rate, and how many people it loses versus that benchmark. Also the overall biggest leaks.",
    parameters: obj({ ...snapArg }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      const o = await overview(snap);
      return { snapshot: snap, campaign_bottlenecks: o.bottlenecks.map((b) => ({ ...b, rate_pct: pct(b.rate), benchmark_pct: pct(b.benchmark), ratio: r1(b.ratio, 2) })), overall_leaks: o.leaks };
    },
  },
  {
    name: "get_trend",
    description: "Weekly (or daily) series of spend, new registrations and newly identified people, total or for one campaign, up to the snapshot. Use for 'trend', 'week over week', 'when did it slow down'.",
    parameters: obj({ metric: S("spend | registrations | identified | all", { enum: ["spend", "registrations", "identified", "all"] }), granularity: S("week | day", { enum: ["week", "day"] }), campaign: S("Optional campaign"), start_date: S("Optional YYYY-MM-DD"), ...snapArg }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      const c = a.campaign ? await findCampaign(a.campaign) : null;
      if (a.campaign && !c) return { error: `No campaign matches '${a.campaign}'.` };
      const bucket = a.granularity === "day" ? "day" : "week";
      const fmt = bucket === "day" ? "YYYY-MM-DD" : "YYYY-MM-DD";
      const start = a.start_date || "2000-01-01";
      const p = [snap, `${snap} 23:59:59.999`, start, c?.id ?? null];
      const rows = await q<any>(
        `with sp as (select date_trunc('${bucket}', activity_date)::date b, sum(spend_inr)::float8 v from daily_activity where activity_date <= $1::date and activity_date >= $3::date and ($4::text is null or campaign_id=$4) group by 1),
         rg as (select date_trunc('${bucket}', r.registered_at)::date b, count(distinct r.person_id)::int v from registrations r join people p on p.id=r.person_id and p.person_type='external' where r.registered_at <= $2::timestamp and r.registered_at >= $3::date and ($4::text is null or r.campaign_id=$4) group by 1),
         idn as (select date_trunc('${bucket}', first_seen_at)::date b, count(*)::int v from people where person_type='external' and first_seen_at <= $2::timestamp and first_seen_at >= $3::date and ($4::text is null or first_campaign_id=$4) group by 1),
         bs as (select b from sp union select b from rg union select b from idn)
         select to_char(bs.b,'${fmt}') period_start, coalesce(sp.v,0) spend_inr, coalesce(rg.v,0) registrations, coalesce(idn.v,0) identified
         from bs left join sp using(b) left join rg using(b) left join idn using(b) order by bs.b`, p);
      const m = a.metric && a.metric !== "all" ? a.metric : null;
      const series = rows.map((r) => (m ? { period_start: r.period_start, [m === "spend" ? "spend_inr" : m]: r[m === "spend" ? "spend_inr" : m] } : r));
      return { snapshot: snap, campaign: c?.name ?? "all campaigns", granularity: bucket, series: series.slice(-40), note: "Weeks start Monday. Spend posts in batches, so single weeks are noisy; compare cumulative figures." };
    },
  },
  {
    name: "get_cohort_showup",
    description: "Show-up rate (confirmed who attended) by registration month (default, use this first) or week, optionally for one campaign. Answers whether early sign-ups decay. Cohorts are in date order.",
    parameters: obj({ by: S("month | week", { enum: ["month", "week"] }), campaign: S("Optional campaign"), ...snapArg }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      const c = a.campaign ? await findCampaign(a.campaign) : null;
      const rows = await cohortShowup(snap, a.by === "week" ? "week" : "month", c?.id);
      const solid = rows.filter((r: any) => r.showup !== null && r.confirmed >= 30);
      const best = [...solid].sort((x: any, y: any) => y.showup - x.showup)[0];
      const worst = [...solid].sort((x: any, y: any) => x.showup - y.showup)[0];
      return {
        snapshot: snap, campaign: c?.name ?? "all", grouping: a.by === "week" ? "ISO week of registration" : "month of registration",
        cohorts: rows.map((r: any) => ({ cohort: r.cohort, registered: r.registered, confirmed: r.confirmed, attended: r.attended, showup_pct: pct(r.showup), small_sample: r.confirmed < 30 })),
        summary: solid.length ? { highest: best && { cohort: best.cohort, showup_pct: pct(best.showup), confirmed: best.confirmed }, lowest: worst && { cohort: worst.cohort, showup_pct: pct(worst.showup), confirmed: worst.confirmed }, note: "Only cohorts with >= 30 confirmed are compared. Read the cohorts in date order to judge early vs late sign-ups." } : "No attendance yet at this snapshot",
      };
    },
  },
  {
    name: "get_attendance_by_day",
    description: "Unique verified external admits per festival day, and walk-ins per day.",
    parameters: obj({ ...snapArg }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      return { snapshot: snap, days: await attendanceByDay(snap) };
    },
  },
  {
    name: "compare_snapshots",
    description: "Compare metrics between two dates (e.g. this week vs last week, before vs after the target change). Returns both values and the change for totals or one campaign.",
    parameters: obj({ date_a: S("Earlier date YYYY-MM-DD"), date_b: S("Later date YYYY-MM-DD"), campaign: S("Optional campaign") }, ["date_a", "date_b"]),
    async run(a) {
      const [da, db] = [await resolveSnapshot(a.date_a), await resolveSnapshot(a.date_b)];
      const c = a.campaign ? await findCampaign(a.campaign) : null;
      const pick = async (d: string) => {
        const f = await campaignFunnel(d);
        return c ? f.rows.find((r) => r.campaign_id === c.id)! : f.total;
      };
      const [A, B] = [await pick(da), await pick(db)];
      const keys: (keyof CampaignRow)[] = ["spend_inr", "identified", "registered", "confirmed", "cancelled", "attendees", "cost_per_registration", "cost_per_confirmed", "projected_cpa"];
      return { campaign: c?.name ?? "all campaigns", date_a: da, date_b: db, metrics: keys.map((k) => ({ metric: k, a: r1(A[k] as number), b: r1(B[k] as number), change: A[k] !== null && B[k] !== null ? r1((B[k] as number) - (A[k] as number)) : null })) };
    },
  },
  {
    name: "simulate_budget",
    description: "MODEL. What-if for budget allocation using live per-campaign data: attendees = current attendees x (new spend / current spend)^beta. Either pass allocations (campaign -> spend in Rs), or optimise=true to place each Rs 1,000 where the next attendee is cheapest within floors/ceilings. Returns base (current mix scaled to the budget) vs scenario.",
    parameters: obj({
      allocations: { type: "ARRAY", description: "Optional list of {campaign, spend_inr}. Campaigns not listed keep their current spend.", items: obj({ campaign: S("campaign"), spend_inr: N("new total spend in Rs") }, ["campaign", "spend_inr"]) },
      move: obj({ from_campaign: S("campaign to take money from"), to_campaign: S("campaign to give money to"), amount_inr: N("amount in Rs") }),
      budget_inr: N("Optional total budget; defaults to the planning budget assumption"),
      optimise: B("Run the optimiser"),
      noshow_push: B("Include the no-show push (reserves its budget and lifts show-up)"),
      beta: N("Optional elasticity override"),
      ...snapArg,
    }),
    async run(a, ctx) {
      const snap = await snapOf(a, ctx);
      const { rows } = await campaignFunnel(snap);
      let allocations: Record<string, number> | undefined;
      if (a.allocations?.length || a.move) {
        allocations = Object.fromEntries(rows.map((r) => [r.campaign_id, r.spend_inr]));
        for (const x of a.allocations ?? []) {
          const c = await findCampaign(x.campaign);
          if (!c) return { error: `No campaign matches '${x.campaign}'.` };
          allocations[c.id] = Number(x.spend_inr);
        }
        if (a.move) {
          const f = await findCampaign(a.move.from_campaign), t = await findCampaign(a.move.to_campaign);
          if (!f || !t) return { error: "Could not match the from/to campaigns." };
          const amt = Number(a.move.amount_inr);
          if (amt > allocations[f.id]) return { error: `${f.name} has only Rs ${allocations[f.id]} to move.` };
          allocations[f.id] -= amt;
          allocations[t.id] += amt;
        }
      }
      const budget = a.budget_inr ?? (allocations ? Object.values(allocations).reduce((s, v) => s + v, 0) : undefined);
      return runPlanner(snap, { allocations, optimise: !!a.optimise && !allocations, noshow_push: !!a.noshow_push, budget_inr: budget, beta: a.beta });
    },
  },
  {
    name: "calculate",
    description: "Evaluate an arithmetic expression exactly (+ - * / ^ parentheses, min, max, round, sqrt, abs). Use for ANY arithmetic on numbers from other tools instead of doing it yourself.",
    parameters: obj({ expression: S("e.g. (93000-25000)/274") }, ["expression"]),
    async run(a) {
      try {
        return { expression: a.expression, result: evaluate(String(a.expression)) };
      } catch (e: any) {
        return { error: e.message };
      }
    },
  },
  {
    name: "list_campaigns",
    description: "Campaign records as managed in the app: id, name, channel, status, owner, planned dates, planned budget, expected show-up prior, optimiser floor/ceiling, notes.",
    parameters: obj({}),
    async run() {
      return q(`select c.id, c.name, c.channel, c.status, o.name owner, to_char(c.planned_start_at,'YYYY-MM-DD') planned_start, to_char(c.planned_end_at,'YYYY-MM-DD') planned_end,
                c.planned_budget_inr::float8 planned_budget_inr, c.expected_showup::float8 expected_showup_prior, c.min_spend_inr::float8 floor_inr, c.max_spend_multiple::float8 ceiling_multiple, c.objective, c.target_audience, c.notes
                from campaigns c left join owners o on o.id=c.owner_id order by c.id`);
    },
  },
  {
    name: "list_tasks",
    description: "Tasks / action items with owner, campaign, due date, status, priority. Filter by status, owner, campaign, or overdue_as_of date.",
    parameters: obj({ status: S("todo | in_progress | blocked | done | open (= not done)"), owner: S("Owner name or id"), campaign: S("Campaign"), overdue_as_of: S("YYYY-MM-DD: only open tasks due before this date") }),
    async run(a) {
      const own = a.owner ? await findOwner(a.owner) : null;
      const c = a.campaign ? await findCampaign(a.campaign) : null;
      if (a.owner && !own) return { error: `No owner matches '${a.owner}'.`, owners: await q(`select id, name from owners`) };
      const rows = await q<any>(
        `select t.id, t.title, t.description, t.status, t.priority, to_char(t.due_date,'YYYY-MM-DD') due_date, o.name owner, c.name campaign, t.created_by, to_char(t.created_at,'YYYY-MM-DD HH24:MI') created_at
         from tasks t left join owners o on o.id=t.owner_id left join campaigns c on c.id=t.campaign_id
         where ($1::text is null or ($1='open' and t.status<>'done') or t.status=$1)
           and ($2::text is null or t.owner_id=$2) and ($3::text is null or t.campaign_id=$3)
           and ($4::date is null or (t.due_date < $4::date and t.status<>'done'))
         order by t.due_date nulls last, t.id`,
        [a.status ?? null, own?.id ?? null, c?.id ?? null, a.overdue_as_of ?? null]
      );
      return { count: rows.length, tasks: rows };
    },
  },
  {
    name: "list_owners",
    description: "Team members who can own campaigns and tasks, with their open task counts and campaigns.",
    parameters: obj({}),
    async run() {
      return q(`select o.id, o.name, o.role, (select count(*)::int from tasks t where t.owner_id=o.id and t.status<>'done') open_tasks,
                (select string_agg(c.name, ', ') from campaigns c where c.owner_id=o.id) campaigns from owners o order by o.id`);
    },
  },
  {
    name: "get_assumptions_and_thresholds",
    description: "The stored, editable model assumptions (labelled data vs assumption), the scale/change/stop thresholds per campaign, and target versions.",
    parameters: obj({}),
    async run() {
      return { assumptions: await assumptions(), thresholds: await thresholds(), target_versions: await targetVersions() };
    },
  },
  {
    name: "get_data_dictionary",
    description: "What the database contains and, importantly, what it does NOT contain. Call this before answering anything about fields you have not seen (reasons, demographics, colleges, cities, revenue, ticket prices, sponsors, surveys...).",
    parameters: obj({}),
    async run() {
      const b = await dataBounds();
      const ex = await exclusions(b.max);
      return {
        coverage: { first_date: b.min, last_data_date: b.max, event: b.event },
        tables: {
          campaigns: "id, name, channel, owner, status, objective, target audience, planned dates, optional planned budget, expected show-up prior",
          daily_activity: "per campaign per day: impressions, clicks, reported reach, landing-page sessions, registration starts (anonymous event counts, NOT people), spend in Rs",
          people: "person id, display name, person_type (external/internal/staff/test), first seen date, first-touch source, first campaign",
          interactions: "per person: page_visit, brochure_download, registration_start, event_question_submitted, nurture_email_sent/opened/clicked, opted_out",
          registrations: "registration id, person, campaign, registered_at",
          registration_history: "status versions over time: interested, confirmed, waitlisted, cancelled",
          checkins: "gate check-ins: admitted/denied/pending, verified/unverified, scanner/manual, timestamp",
          targets: "versioned goals: identified people, registrations, unique attendees, budget",
          tasks: "action items with owner, campaign, due date, status, priority",
        },
        NOT_AVAILABLE: [
          "Reasons people did or did not attend, cancel or opt out (no survey or reason field)",
          "Demographics: age, gender, year of study, college or university name, city or location of people",
          "Which city the 2025 event ran in (the dataset never names it; Bengaluru is the 2026 plan)",
          "Ticket prices, revenue, sponsorship (Challenge B data is not loaded), costs other than marketing spend",
          "Per-campaign approved budgets (only an overall budget per target version, unless a planned budget is set in the app)",
          "Creative / ad-level or platform-level breakdowns, competitor events, weather",
          "2026 actuals: 2026 target versions are plans, there is no 2026 activity data",
          "Unique reach: reach and impressions are summed event counts, not unique people",
          "Walk-in acquisition cost: walk-ins have no campaign",
          "Referral invites sent, re-confirm replies, ambassador counts (leading indicators planned for 2026, not collected in 2025)",
        ],
        cleaning_rules: ["external people only (internal, staff, test excluded)", "latest status version per registration as of the snapshot", "attendee = unique external person with an admitted + verified check-in", "every table filtered to the end of the snapshot day", "import-retry duplicates removed at load"],
        exclusions_at_last_date: ex,
      };
    },
  },
  {
    name: "get_recent_changes",
    description: "Audit log of edits made in the app (spend changes, campaign edits, task changes, threshold edits). Use to explain why numbers changed.",
    parameters: obj({ limit: N("default 15") }),
    async run(a) {
      return q(`select to_char(at,'YYYY-MM-DD HH24:MI') at, entity, entity_id, action, summary from change_log order by id desc limit $1`, [Math.min(50, a.limit ?? 15)]);
    },
  },
  {
    name: "propose_task",
    description: "Propose a new task for the management tool. It is NOT created until the user presses Confirm on the card. Resolve owner and campaign by name. Give a concrete title, a due date (YYYY-MM-DD) and the data-backed reason.",
    parameters: obj({ title: S("Short imperative title"), description: S("What to do and the evidence behind it"), owner: S("Owner name or id"), campaign: S("Campaign name or id, optional"), due_date: S("YYYY-MM-DD"), priority: S("high | medium | low", { enum: ["high", "medium", "low"] }), rationale: S("One sentence: why, citing the numbers") }, ["title", "rationale"]),
    async run(a, ctx) {
      const own = a.owner ? await findOwner(a.owner) : null;
      const c = a.campaign ? await findCampaign(a.campaign) : null;
      if (a.owner && !own) return { error: `No owner matches '${a.owner}'. Ask the user or pick from list_owners.` };
      if (a.campaign && !c) return { error: `No campaign matches '${a.campaign}'.` };
      if (a.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(a.due_date)) return { error: "due_date must be YYYY-MM-DD" };
      const payload = { title: a.title, description: a.description ?? null, owner_id: own?.id ?? null, campaign_id: c?.id ?? null, due_date: a.due_date ?? null, priority: a.priority ?? "medium" };
      return newProposal(ctx, "create_task", payload, a.rationale, { ...payload, owner: own?.name ?? "unassigned", campaign: c?.name ?? "none" });
    },
  },
  {
    name: "propose_task_update",
    description: "Propose changing an existing task (status, due date, owner, priority). Applied only after the user confirms.",
    parameters: obj({ task_id: N("Task id from list_tasks"), status: S("todo | in_progress | blocked | done"), due_date: S("YYYY-MM-DD"), owner: S("Owner name or id"), priority: S("high | medium | low"), rationale: S("Why") }, ["task_id", "rationale"]),
    async run(a, ctx) {
      const [t] = await q<any>(`select id, title from tasks where id=$1`, [a.task_id]);
      if (!t) return { error: `Task ${a.task_id} not found.` };
      const own = a.owner ? await findOwner(a.owner) : null;
      if (a.owner && !own) return { error: `No owner matches '${a.owner}'.` };
      const payload: any = { task_id: t.id };
      for (const k of ["status", "due_date", "priority"]) if (a[k]) payload[k] = a[k];
      if (own) payload.owner_id = own.id;
      return newProposal(ctx, "update_task", payload, a.rationale, { task: t.title, ...payload, owner: own?.name });
    },
  },
  {
    name: "propose_campaign_change",
    description: "Propose changing a campaign's status (planned/active/paused/stopped/completed), planned budget, or expected show-up prior. Applied only after the user confirms. Does not change recorded spend.",
    parameters: obj({ campaign: S("Campaign"), status: S("planned | active | paused | stopped | completed"), planned_budget_inr: N("New planned budget in Rs"), expected_showup: N("New expected show-up prior, 0-1"), rationale: S("Why, citing numbers") }, ["campaign", "rationale"]),
    async run(a, ctx) {
      const c = await findCampaign(a.campaign);
      if (!c) return { error: `No campaign matches '${a.campaign}'.` };
      const payload: any = { campaign_id: c.id };
      for (const k of ["status", "planned_budget_inr", "expected_showup"]) if (a[k] !== undefined && a[k] !== null) payload[k] = a[k];
      if (Object.keys(payload).length === 1) return { error: "Nothing to change." };
      return newProposal(ctx, "update_campaign", payload, a.rationale, { campaign: c.name, ...payload });
    },
  },
];

export async function runTool(name: string, args: any, ctx: Ctx) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return { error: `Unknown tool ${name}` };
  try {
    return await t.run(args ?? {}, ctx);
  } catch (e: any) {
    return { error: String(e?.message ?? e) };
  }
}

export async function applyProposal(id: string, action: "confirm" | "reject") {
  const db = await getDb();
  const [p] = await db.query<any>(`select * from chat_proposals where id=$1`, [id]);
  if (!p) throw new Error("Proposal not found");
  if (p.status !== "pending") return { status: p.status, result: p.result };
  if (action === "reject") {
    await db.query(`update chat_proposals set status='rejected', resolved_at=now() where id=$1`, [id]);
    return { status: "rejected" };
  }
  const payload = typeof p.payload === "string" ? JSON.parse(p.payload) : p.payload;
  const m = await import("../mutations");
  let result: any;
  if (p.kind === "create_task") result = await m.createTask(payload, "ai");
  else if (p.kind === "update_task") {
    const { task_id, ...rest } = payload;
    await m.updateTask(task_id, rest);
    result = { task_id };
  } else if (p.kind === "update_campaign") {
    const { campaign_id, ...rest } = payload;
    await m.updateCampaign(campaign_id, rest);
    result = { campaign_id };
  }
  await db.query(`update chat_proposals set status='confirmed', resolved_at=now(), result=$2 where id=$1`, [id, JSON.stringify(result ?? {})]);
  return { status: "confirmed", result };
}
