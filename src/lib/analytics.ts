import { q } from "./db";

/*
 * All analytics are computed here, in code, from the live database.
 * Cleaning rules (same as the Day 1 script):
 *  - only person_type = 'external' counts
 *  - every record is filtered to the END of the snapshot day (no future leakage)
 *  - registration status = latest history version per registration_id as of the snapshot
 *  - attendee = DISTINCT external person with an admitted AND verified check-in
 *  - attribution = registration campaign_id; attendees without one are walk-ins (UNATTR)
 */

export const UNATTR = "UNATTR";
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const div = (a: number, b: number) => (b > 0 ? a / b : null);

export type EventInfo = { name: string; history_start: string; history_end: string; starts_at: string; ends_at: string };

export async function getEvent(): Promise<EventInfo> {
  const [e] = await q<EventInfo>(
    `select name, to_char(history_start,'YYYY-MM-DD') history_start, to_char(history_end,'YYYY-MM-DD') history_end,
            to_char(starts_at,'YYYY-MM-DD HH24:MI') starts_at, to_char(ends_at,'YYYY-MM-DD HH24:MI') ends_at from event where id=1`
  );
  return e;
}

/** Latest date that has any data; the default snapshot. */
export async function dataBounds() {
  const ev = await getEvent();
  const [r] = await q<{ max: string }>(
    `select to_char(greatest(
        (select max(activity_date) from daily_activity),
        (select max(registered_at)::date from registrations),
        (select max(effective_at)::date from registration_history),
        (select max(occurred_at)::date from checkins),
        $1::date), 'YYYY-MM-DD') as max`,
    [ev.history_end]
  );
  return { min: ev.history_start, max: r.max, event: ev };
}

export async function resolveSnapshot(input?: string | null) {
  const b = await dataBounds();
  let d = input && /^\d{4}-\d{2}-\d{2}$/.test(input) ? input : b.max;
  if (d < b.min) d = b.min;
  return d;
}

const eod = (d: string) => `${d} 23:59:59.999`;

export type CampaignRow = {
  campaign_id: string;
  name: string;
  channel: string;
  status: string;
  owner_id: string | null;
  owner_name: string | null;
  planned_budget_inr: number | null;
  expected_showup: number | null;
  spend_inr: number;
  impressions: number;
  clicks: number;
  lp_sessions: number;
  reg_starts_anon: number;
  identified: number;
  registered: number;
  interested: number;
  confirmed: number;
  waitlisted: number;
  cancelled: number;
  attendees: number;
  attendees_from_confirmed: number;
  attended_both_days: number;
  emailed: number;
  opted_out: number;
  // rates
  ctr: number | null;
  click_to_lp: number | null;
  identified_to_registered: number | null;
  registered_to_confirmed: number | null;
  showup: number | null; // confirmed -> attended
  cost_per_click: number | null;
  cost_per_registration: number | null;
  cost_per_confirmed: number | null;
  cpa_per_attendee: number | null;
  projected_attendees: number | null; // confirmed x expected show-up (before the event)
  projected_cpa: number | null;
  share_of_spend: number | null;
  share_of_attendees: number | null;
  budget_burn: number | null; // spend / planned budget
};

export async function campaignFunnel(snap: string): Promise<{ rows: CampaignRow[]; walkins: number; total: CampaignRow }> {
  const ts = eod(snap);
  const [camps, daily, ident, eng, regs, mix, att] = await Promise.all([
    q(`select c.id, c.name, c.channel, c.status, c.owner_id, o.name owner_name, c.planned_budget_inr::float8 planned_budget_inr,
              c.expected_showup::float8 expected_showup
       from campaigns c left join owners o on o.id=c.owner_id order by c.id`),
    q(`select campaign_id, sum(spend_inr)::float8 spend, sum(impressions)::float8 impr, sum(clicks)::float8 clicks,
              sum(lp_sessions)::float8 lp, sum(reg_starts)::float8 rs
       from daily_activity where activity_date <= $1::date group by campaign_id`, [snap]),
    q(`select coalesce(first_campaign_id,'${UNATTR}') cid, count(*)::int n from people
       where person_type='external' and first_seen_at <= $1::timestamp group by 1`, [ts]),
    q(`select i.campaign_id cid, i.event_type, count(distinct i.person_id)::int n from interactions i
       join people p on p.id=i.person_id and p.person_type='external'
       where i.occurred_at <= $1::timestamp and i.event_type in ('nurture_email_sent','opted_out') group by 1,2`, [ts]),
    q(`select r.campaign_id cid, count(distinct r.person_id)::int n from registrations r
       join people p on p.id=r.person_id and p.person_type='external'
       where r.registered_at <= $1::timestamp group by 1`, [ts]),
    q(`with s as (select distinct on (h.registration_id) h.registration_id, h.campaign_id, h.status
                  from registration_history h join people p on p.id=h.person_id and p.person_type='external'
                  where h.effective_at <= $1::timestamp order by h.registration_id, h.effective_at desc, h.id desc)
       select campaign_id cid, status, count(*)::int n from s group by 1,2`, [ts]),
    q(`with s as (select distinct on (h.registration_id) h.registration_id, h.status
                  from registration_history h where h.effective_at <= $1::timestamp
                  order by h.registration_id, h.effective_at desc, h.id desc),
       a as (select c.person_id,
                    (array_agg(c.registration_id order by c.occurred_at) filter (where c.registration_id is not null))[1] reg,
                    (array_agg(c.campaign_id order by c.occurred_at) filter (where c.campaign_id is not null))[1] cid,
                    count(distinct c.occurred_at::date) days
             from checkins c join people p on p.id=c.person_id and p.person_type='external'
             where c.result='admitted' and c.verification='verified' and c.occurred_at <= $1::timestamp
             group by c.person_id)
       select coalesce(a.cid,'${UNATTR}') cid, count(*)::int n,
              count(*) filter (where s.status='confirmed')::int n_conf,
              count(*) filter (where a.days >= 2)::int both_days
       from a left join s on s.registration_id=a.reg group by 1`, [ts]),
  ]);

  const by = <T extends Record<string, any>>(rows: T[], key = "cid") => new Map(rows.map((r) => [r[key], r]));
  const dm = by(daily, "campaign_id");
  const im = by(ident);
  const rm = by(regs);
  const am = by(att);
  const mixm = new Map<string, Record<string, number>>();
  for (const r of mix) {
    const m = mixm.get(r.cid) ?? {};
    m[r.status] = r.n;
    mixm.set(r.cid, m);
  }
  const engm = new Map<string, Record<string, number>>();
  for (const r of eng) {
    const m = engm.get(r.cid) ?? {};
    m[r.event_type] = r.n;
    engm.set(r.cid, m);
  }

  const rows: CampaignRow[] = camps.map((c: any) => {
    const d = dm.get(c.id) ?? {};
    const st = mixm.get(c.id) ?? {};
    const a = am.get(c.id) ?? {};
    const e = engm.get(c.id) ?? {};
    return finish({
      campaign_id: c.id,
      name: c.name,
      channel: c.channel,
      status: c.status,
      owner_id: c.owner_id,
      owner_name: c.owner_name,
      planned_budget_inr: c.planned_budget_inr,
      expected_showup: c.expected_showup,
      spend_inr: n(d.spend),
      impressions: n(d.impr),
      clicks: n(d.clicks),
      lp_sessions: n(d.lp),
      reg_starts_anon: n(d.rs),
      identified: n(im.get(c.id)?.n),
      registered: n(rm.get(c.id)?.n),
      interested: n(st.interested),
      confirmed: n(st.confirmed),
      waitlisted: n(st.waitlisted),
      cancelled: n(st.cancelled),
      attendees: n(a.n),
      attendees_from_confirmed: n(a.n_conf),
      attended_both_days: n(a.both_days),
      emailed: n(e.nurture_email_sent),
      opted_out: n(e.opted_out),
    } as CampaignRow);
  });

  const walkins = n(am.get(UNATTR)?.n);
  const sum = (k: keyof CampaignRow) => rows.reduce((s, r) => s + n(r[k]), 0);
  const total = finish({
    campaign_id: "TOTAL",
    name: "All campaigns",
    channel: "all",
    status: "",
    owner_id: null,
    owner_name: null,
    planned_budget_inr: rows.some((r) => r.planned_budget_inr) ? sum("planned_budget_inr") : null,
    expected_showup: null,
    spend_inr: sum("spend_inr"),
    impressions: sum("impressions"),
    clicks: sum("clicks"),
    lp_sessions: sum("lp_sessions"),
    reg_starts_anon: sum("reg_starts_anon"),
    identified: sum("identified") + n(im.get(UNATTR)?.n),
    registered: sum("registered"),
    interested: sum("interested"),
    confirmed: sum("confirmed"),
    waitlisted: sum("waitlisted"),
    cancelled: sum("cancelled"),
    attendees: sum("attendees") + walkins,
    attendees_from_confirmed: sum("attendees_from_confirmed"),
    attended_both_days: sum("attended_both_days") + n(am.get(UNATTR)?.both_days),
    emailed: sum("emailed"),
    opted_out: sum("opted_out"),
  } as CampaignRow);
  total.projected_attendees = rows.reduce((s, r) => s + n(r.projected_attendees), 0);
  if (total.attendees === 0) for (const r of [...rows, total]) { r.showup = null; r.cpa_per_attendee = null; }
  for (const r of rows) {
    r.share_of_spend = div(r.spend_inr, total.spend_inr);
    r.share_of_attendees = div(r.attendees, total.attendees);
  }
  return { rows, walkins, total };
}

function finish(r: CampaignRow): CampaignRow {
  r.ctr = div(r.clicks, r.impressions);
  r.click_to_lp = div(r.lp_sessions, r.clicks);
  r.identified_to_registered = div(r.registered, r.identified);
  r.registered_to_confirmed = div(r.confirmed, r.registered);
  r.showup = div(r.attendees_from_confirmed, r.confirmed);
  r.cost_per_click = div(r.spend_inr, r.clicks);
  r.cost_per_registration = div(r.spend_inr, r.registered);
  r.cost_per_confirmed = div(r.spend_inr, r.confirmed);
  r.cpa_per_attendee = div(r.spend_inr, r.attendees);
  const sh = r.expected_showup ?? null;
  r.projected_attendees = sh !== null ? r.confirmed * sh : null;
  r.projected_cpa = r.projected_attendees ? r.spend_inr / r.projected_attendees : null;
  r.budget_burn = r.planned_budget_inr ? r.spend_inr / r.planned_budget_inr : null;
  return r;
}

// ------------------------------------------------------------------ targets
export type TargetVersion = { id: number; name: string; effective_at: string; identified_goal: number; registration_goal: number; attendee_goal: number; budget_inr: number; origin: string; notes: string | null };

export async function targetVersions(): Promise<TargetVersion[]> {
  const rows = await q<any>(
    `select id, name, to_char(effective_at,'YYYY-MM-DD HH24:MI') effective_at, identified_goal, registration_goal, attendee_goal,
            budget_inr::float8 budget_inr, origin, notes from target_versions order by effective_at, id`
  );
  return rows;
}

/** Target version in effect at the snapshot (latest dataset/plan version with effective_at <= snapshot). */
export async function targetAsOf(snap: string, versionId?: number | null) {
  const all = await targetVersions();
  if (versionId) {
    const v = all.find((t) => t.id === versionId);
    if (v) return { version: v, all, selected: true };
  }
  const eff = all.filter((t) => t.effective_at <= eod(snap));
  return { version: eff.length ? eff[eff.length - 1] : null, all, selected: false };
}

// ------------------------------------------------------------------ assumptions & thresholds
export async function assumptions(): Promise<Record<string, { value: number; label: string; kind: string; note: string | null }>> {
  const rows = await q<any>(`select key, value::float8 value, label, kind, note from assumptions`);
  return Object.fromEntries(rows.map((r) => [r.key, r]));
}
export async function av(key: string, fallback: number) {
  const a = await assumptions();
  return a[key]?.value ?? fallback;
}

export type Threshold = { id: number; campaign_id: string | null; metric: string; scale_at: number; stop_at: number; scale_action: string | null; change_action: string | null; stop_action: string | null; note: string | null };
export async function thresholds(): Promise<Threshold[]> {
  return q<any>(`select id, campaign_id, metric, scale_at::float8 scale_at, stop_at::float8 stop_at, scale_action, change_action, stop_action, note from thresholds order by campaign_id nulls first, id`);
}

export type Flag = {
  campaign_id: string;
  name: string;
  owner_name: string | null;
  level: "scale" | "change" | "stop" | "insufficient";
  metric: string;
  value: number | null;
  scale_at: number;
  stop_at: number;
  action: string | null;
  reason: string;
  rule_source: string;
};

const METRIC_LABEL: Record<string, string> = {
  projected_cpa: "projected Rs per attendee",
  cost_per_confirmed: "Rs per confirmed registration",
};

export function evaluateFlags(rows: CampaignRow[], ths: Threshold[], eventOver: boolean): Flag[] {
  const def = ths.find((t) => t.campaign_id === null);
  return rows.map((r) => {
    const t = ths.find((x) => x.campaign_id === r.campaign_id) ?? def!;
    let value: number | null;
    if (t.metric === "cost_per_confirmed") value = r.cost_per_confirmed;
    else value = eventOver && r.attendees > 0 ? r.cpa_per_attendee : r.projected_cpa;
    const label = METRIC_LABEL[t.metric] + (t.metric === "projected_cpa" && eventOver ? " (actual, event over)" : "");
    let level: Flag["level"];
    let reason: string;
    if (value === null || (r.spend_inr > 0 && r.confirmed < 10 && !eventOver)) {
      level = "insufficient";
      reason = r.spend_inr === 0 ? "No spend recorded yet" : `Only ${r.confirmed} confirmed registrations: too few to judge`;
    } else if (value <= t.scale_at) {
      level = "scale";
      reason = `${label} Rs ${Math.round(value)} is at or under the scale line Rs ${t.scale_at}`;
    } else if (value > t.stop_at) {
      level = "stop";
      reason = `${label} Rs ${Math.round(value)} is over the stop line Rs ${t.stop_at}`;
    } else {
      level = "change";
      reason = `${label} Rs ${Math.round(value)} is between the scale line Rs ${t.scale_at} and the stop line Rs ${t.stop_at}`;
    }
    const action = level === "scale" ? t.scale_action : level === "change" ? t.change_action : level === "stop" ? t.stop_action : null;
    return {
      campaign_id: r.campaign_id,
      name: r.name,
      owner_name: r.owner_name,
      level,
      metric: t.metric,
      value: value === null ? null : Math.round(value * 10) / 10,
      scale_at: t.scale_at,
      stop_at: t.stop_at,
      action,
      reason,
      rule_source: t.campaign_id ? `rule for ${r.name}` : "default rule",
    };
  });
}

// ------------------------------------------------------------------ bottlenecks
export type Bottleneck = { campaign_id: string; name: string; stage: string; rate: number; benchmark: number; ratio: number; people_lost_vs_benchmark: number | null; other_weak_stages?: string[] };
const STAGES: { key: keyof CampaignRow; label: string; from: keyof CampaignRow }[] = [
  { key: "ctr", label: "Impression to click (CTR)", from: "impressions" },
  { key: "identified_to_registered", label: "Identified to registered", from: "identified" },
  { key: "registered_to_confirmed", label: "Registered to confirmed", from: "registered" },
  { key: "showup", label: "Confirmed to attended (show-up)", from: "confirmed" },
];

/**
 * A campaign's bottleneck: among the stages where it is >= 10% below the all-campaign rate,
 * the one that loses the most people versus that benchmark (people stages first; CTR only if nothing else is weak).
 */
export function findBottlenecks(rows: CampaignRow[], total: CampaignRow): Bottleneck[] {
  const out: Bottleneck[] = [];
  for (const r of rows) {
    const weak: Bottleneck[] = [];
    for (const s of STAGES) {
      const rate = r[s.key] as number | null;
      const bench = total[s.key] as number | null;
      if (rate === null || !bench || n(r[s.from]) < 20) continue;
      const ratio = rate / bench;
      if (ratio < 0.9)
        weak.push({ campaign_id: r.campaign_id, name: r.name, stage: s.label, rate, benchmark: bench, ratio,
          people_lost_vs_benchmark: s.key === "ctr" ? null : Math.round(n(r[s.from]) * (bench - rate)) });
    }
    if (!weak.length) continue;
    weak.sort((a, b) => (b.people_lost_vs_benchmark ?? -1) - (a.people_lost_vs_benchmark ?? -1));
    const [main, ...rest] = weak;
    out.push({ ...main, other_weak_stages: rest.map((w) => `${w.stage} (${(w.rate * 100).toFixed(1)}% vs ${(w.benchmark * 100).toFixed(1)}%)`) });
  }
  return out.sort((a, b) => (b.people_lost_vs_benchmark ?? 0) - (a.people_lost_vs_benchmark ?? 0));
}

// ------------------------------------------------------------------ time series
export async function dailySeries(snap: string) {
  const ev = await getEvent();
  const ts = eod(snap);
  const rows = await q<any>(
    `with days as (select generate_series($1::date, $2::date, interval '1 day')::date d),
     sp as (select activity_date d, sum(spend_inr)::float8 v from daily_activity where activity_date <= $2::date group by 1),
     rg as (select r.registered_at::date d, count(distinct r.person_id)::int v from registrations r join people p on p.id=r.person_id and p.person_type='external'
            where r.registered_at <= $3::timestamp group by 1),
     idn as (select first_seen_at::date d, count(*)::int v from people where person_type='external' and first_seen_at <= $3::timestamp group by 1)
     select to_char(days.d,'YYYY-MM-DD') date, coalesce(sp.v,0) spend, coalesce(rg.v,0) regs, coalesce(idn.v,0) ident
     from days left join sp on sp.d=days.d left join rg on rg.d=days.d left join idn on idn.d=days.d order by days.d`,
    [ev.history_start, snap, ts]
  );
  const versions = (await targetVersions()).filter((v) => v.origin === "dataset");
  const start = new Date(ev.history_start + "T00:00:00Z").getTime();
  const evStart = new Date(ev.starts_at.slice(0, 10) + "T00:00:00Z").getTime();
  let cs = 0, cr = 0, ci = 0;
  return rows.map((r) => {
    cs += n(r.spend); cr += n(r.regs); ci += n(r.ident);
    const t = new Date(r.date + "T00:00:00Z").getTime();
    const frac = Math.min(1, Math.max(0, (t - start) / (evStart - start)));
    const v = versions.filter((x) => x.effective_at.slice(0, 10) <= r.date).pop();
    return {
      date: r.date,
      spend: n(r.spend),
      regs: n(r.regs),
      cum_spend: cs,
      cum_regs: cr,
      cum_identified: ci,
      plan_spend: v ? Math.round(v.budget_inr * frac) : null,
      plan_regs: v ? Math.round(v.registration_goal * frac) : null,
      target_version: v?.name ?? null,
    };
  });
}

/** Show-up by registration cohort (month or ISO week of the registration date). */
export async function cohortShowup(snap: string, by: "month" | "week" = "month", campaignId?: string | null) {
  const ts = eod(snap);
  const fmt = by === "month" ? "YYYY-MM" : 'IYYY-"W"IW';
  const params: unknown[] = [ts];
  let filter = "";
  if (campaignId) { params.push(campaignId); filter = `and r.campaign_id = $2`; }
  const rows = await q<any>(
    `with s as (select distinct on (h.registration_id) h.registration_id, h.status from registration_history h
                where h.effective_at <= $1::timestamp order by h.registration_id, h.effective_at desc, h.id desc),
     a as (select distinct c.person_id from checkins c where c.result='admitted' and c.verification='verified' and c.occurred_at <= $1::timestamp)
     select to_char(r.registered_at, '${fmt}') cohort, count(*)::int registered,
            count(*) filter (where s.status='confirmed')::int confirmed,
            count(*) filter (where s.status='confirmed' and a.person_id is not null)::int attended
     from registrations r join people p on p.id=r.person_id and p.person_type='external'
     left join s on s.registration_id=r.id left join a on a.person_id=r.person_id
     where r.registered_at <= $1::timestamp ${filter} group by 1 order by 1`,
    params
  );
  const any = rows.some((r) => r.attended > 0);
  return rows.map((r) => ({ ...r, showup: any ? div(r.attended, r.confirmed) : null }));
}

export async function attendanceByDay(snap: string) {
  return q<any>(
    `select to_char(c.occurred_at::date,'YYYY-MM-DD') as day, count(distinct c.person_id)::int unique_admits,
            count(distinct c.person_id) filter (where c.registration_id is null)::int walkins
     from checkins c join people p on p.id=c.person_id and p.person_type='external'
     where c.result='admitted' and c.verification='verified' and c.occurred_at <= $1::timestamp group by 1 order by 1`,
    [eod(snap)]
  );
}

/** What was excluded by the cleaning rules at this snapshot. */
export async function exclusions(snap: string) {
  const ts = eod(snap);
  const [types] = await Promise.all([
    q<any>(`select p.person_type, count(distinct p.id)::int people,
              count(distinct r.id)::int registrations,
              count(distinct c.person_id) filter (where c.result='admitted' and c.verification='verified')::int admitted
            from people p left join registrations r on r.person_id=p.id and r.registered_at <= $1::timestamp
            left join checkins c on c.person_id=p.id and c.occurred_at <= $1::timestamp
            where p.first_seen_at <= $1::timestamp group by 1 order by 1`, [ts]),
  ]);
  const [ck] = await q<any>(
    `select count(*) filter (where result<>'admitted' or verification<>'verified')::int not_valid_rows,
            count(*) filter (where result='admitted' and verification='verified')::int valid_rows
     from checkins c join people p on p.id=c.person_id and p.person_type='external' where c.occurred_at <= $1::timestamp`, [ts]);
  return { by_person_type: types, checkin_rows: ck };
}

// ------------------------------------------------------------------ overview
export async function overview(snap: string, versionId?: number | null) {
  const [{ rows, walkins, total }, tgt, A, ths, ev, series] = await Promise.all([
    campaignFunnel(snap),
    targetAsOf(snap, versionId),
    assumptions(),
    thresholds(),
    getEvent(),
    dailySeries(snap),
  ]);
  const eventOver = eod(snap) >= ev.ends_at;
  const eventStarted = eod(snap) >= ev.starts_at;
  const daysToEvent = Math.max(0, Math.round((new Date(ev.starts_at.slice(0, 10) + "T00:00:00Z").getTime() - new Date(snap + "T00:00:00Z").getTime()) / 86400000));

  // ---- projection of unique attendees at the event
  const expWalk = A.expected_walkins?.value ?? 125;
  const lockedIn = rows.reduce((s, r) => s + (r.projected_attendees ?? 0), 0);
  const win = A.runrate_window_days?.value ?? 14;
  const recent = series.slice(-win);
  const regPerDay = recent.length ? recent.reduce((s, d) => s + d.regs, 0) / recent.length : 0;
  const confRate = total.registered_to_confirmed ?? 0;
  const blendedShow = total.confirmed ? lockedIn / total.confirmed : 0.77;
  const runRateAdd = eventStarted ? 0 : regPerDay * daysToEvent * confRate * blendedShow;
  const duringTotal = Math.round(Math.max(total.attendees, lockedIn + Math.max(walkins, expWalk)));
  const projection = eventOver
    ? { method: "actual (event is over)", locked_in: total.attendees, run_rate_add: 0, walkins: walkins, total: total.attendees }
    : {
        method: eventStarted
          ? "event in progress: attendees so far + confirmed not yet admitted x expected show-up"
          : "confirmed x each campaign's expected show-up + expected walk-ins + run-rate of new registrations",
        locked_in: Math.round(lockedIn),
        run_rate_add: Math.round(runRateAdd),
        reg_per_day_recent: Math.round(regPerDay * 10) / 10,
        days_to_event: daysToEvent,
        walkins: expWalk,
        total: eventStarted ? duringTotal : Math.round(lockedIn + runRateAdd + expWalk),
      };

  // ---- targets vs actuals (with linear pacing to the event start)
  const v = tgt.version;
  const start = new Date(ev.history_start + "T00:00:00Z").getTime();
  const evStart = new Date(ev.starts_at.slice(0, 10) + "T00:00:00Z").getTime();
  const frac = Math.min(1, Math.max(0, (new Date(snap + "T00:00:00Z").getTime() - start) / (evStart - start)));
  const tva = v
    ? [
        { metric: "Identified external people", goal: v.identified_goal, actual: total.identified, plan_to_date: Math.round(v.identified_goal * frac) },
        { metric: "People with a registration", goal: v.registration_goal, actual: total.registered, plan_to_date: Math.round(v.registration_goal * frac) },
        { metric: "Unique verified attendees", goal: v.attendee_goal, actual: total.attendees, projected: projection.total, plan_to_date: null },
        { metric: "Marketing spend (Rs)", goal: v.budget_inr, actual: total.spend_inr, plan_to_date: Math.round(v.budget_inr * frac) },
      ].map((t: any) => ({
        ...t,
        pct_of_goal: div(t.actual, t.goal),
        pacing_pct: t.plan_to_date ? div(t.actual, t.plan_to_date) : null,
        projected_pct: t.projected ? div(t.projected, t.goal) : null,
      }))
    : [];

  const flags = evaluateFlags(rows, ths, eventOver);
  // trend: the same metric 14 days earlier, so a young campaign isn't cut on a falling cost
  const prevDate = new Date(new Date(snap + "T00:00:00Z").getTime() - 14 * 86400000).toISOString().slice(0, 10);
  if (prevDate >= ev.history_start) {
    const prev = evaluateFlags((await campaignFunnel(prevDate)).rows, ths, eod(prevDate) >= ev.ends_at);
    for (const f of flags) {
      const p = prev.find((x) => x.campaign_id === f.campaign_id);
      if (p?.value && f.value) {
        const ch = f.value / p.value - 1;
        (f as any).trend = { value_14d_ago: p.value, change_pct: Math.round(ch * 1000) / 10, direction: ch < -0.05 ? "improving" : ch > 0.05 ? "worsening" : "flat" };
        if (f.level === "stop" && ch < -0.15) f.reason += `, but it has improved ${Math.round(-ch * 100)}% in 14 days (from Rs ${Math.round(p.value)}): check the trend before cutting`;
      }
    }
  }
  const bottlenecks = findBottlenecks(rows, total);

  // ---- overall funnel and biggest leak
  const funnel = [
    { stage: "Impressions", value: total.impressions, kind: "anonymous events" },
    { stage: "Clicks", value: total.clicks, kind: "anonymous events" },
    { stage: "Landing-page sessions", value: total.lp_sessions, kind: "anonymous events" },
    { stage: "Identified people", value: total.identified, kind: "people" },
    { stage: "Registered", value: total.registered, kind: "people" },
    { stage: "Confirmed", value: total.confirmed, kind: "people" },
    { stage: "Attended (registered)", value: total.attendees - walkins, kind: "people" },
  ];
  const leaks = [
    { from: "Identified", to: "Registered", lost: total.identified - total.registered },
    { from: "Registered", to: "Confirmed", lost: total.registered - total.confirmed, detail: { cancelled: total.cancelled, waitlisted: total.waitlisted, interested: total.interested } },
    { from: "Confirmed", to: "Attended", lost: total.confirmed - total.attendees_from_confirmed },
  ].sort((a, b) => b.lost - a.lost);

  const pacing = tva.find((t) => t.metric === "People with a registration");
  const burn = tva.find((t) => t.metric.startsWith("Marketing"));
  const planFlags: string[] = [];
  if (pacing?.pacing_pct && !eventStarted && pacing.pacing_pct < (A.pacing_change_pct?.value ?? 90) / 100)
    planFlags.push(`Registrations are at ${Math.round(pacing.pacing_pct * 100)}% of the linear plan to date: move budget to the top-ranked bet.`);
  if (burn?.pacing_pct && !eventStarted && burn.pacing_pct > 1.05)
    planFlags.push(`Budget burn is ${Math.round((burn.pacing_pct - 1) * 100)}% over the linear plan: freeze new commitments.`);
  if (v && projection.total < v.attendee_goal)
    planFlags.push(`Projected attendees ${projection.total.toLocaleString("en-IN")} are below the goal of ${v.attendee_goal.toLocaleString("en-IN")} (${v.name}).`);

  return {
    snapshot: snap,
    event: ev,
    event_over: eventOver,
    event_started: eventStarted,
    days_to_event: daysToEvent,
    target_version: v,
    target_versions: tgt.all,
    totals: total,
    walkins,
    campaigns: rows,
    funnel,
    leaks,
    projection,
    targets_vs_actual: tva,
    flags,
    bottlenecks,
    plan_flags: planFlags,
    series,
  };
}
