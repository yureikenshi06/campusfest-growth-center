import { assumptions, campaignFunnel, getEvent } from "./analytics";

/*
 * Budget scenario model (same as the Day 1 model, but on live data):
 *   attendees_c(spend) = base_attendees_c x (spend / current_spend_c) ^ beta
 * base_attendees = actual registered attendees once the event is over, otherwise confirmed x expected show-up.
 * The optimiser places each Rs 1,000 where the next attendee is cheapest, within each campaign's floor and ceiling.
 */
export type PlanInput = { budget_inr?: number; allocations?: Record<string, number>; noshow_push?: boolean; beta?: number; optimise?: boolean };

export async function runPlanner(snap: string, input: PlanInput = {}) {
  const [{ rows, walkins }, A, ev] = await Promise.all([campaignFunnel(snap), assumptions(), getEvent()]);
  const eventOver = `${snap} 23:59:59` >= ev.ends_at;
  const beta = input.beta ?? A.beta?.value ?? 0.6;
  const budget = input.budget_inr ?? A.planning_budget_inr?.value ?? 300000;
  const nsBudget = input.noshow_push ? A.noshow_budget_inr?.value ?? 10000 : 0;
  const stretchShow = A.stretch_showup?.value ?? 0.85;

  const modelled = rows
    .filter((r) => r.spend_inr > 0)
    .map((r) => {
      const baseAtt = eventOver && r.attendees > 0 ? r.attendees : r.projected_attendees ?? 0;
      const show = eventOver && r.showup ? r.showup : r.expected_showup ?? 0.77;
      return { id: r.campaign_id, name: r.name, s0: r.spend_inr, a0: baseAtt, show, min: 0, max: Infinity };
    })
    .filter((m) => m.a0 > 0);
  const caps = await import("./db").then((m) => m.q<any>(`select id, min_spend_inr::float8 mn, max_spend_multiple::float8 mx from campaigns`));
  for (const m of modelled) {
    const c = caps.find((x) => x.id === m.id);
    m.min = c?.mn ?? 0;
    m.max = c?.mx ? c.mx * m.s0 : Infinity;
  }
  const notModelled = rows.filter((r) => !modelled.find((m) => m.id === r.campaign_id)).map((r) => ({ id: r.campaign_id, name: r.name, reason: r.spend_inr === 0 ? "no spend yet, so no cost curve" : "no attendees or confirmed registrations yet" }));

  const curve = (m: (typeof modelled)[number], s: number) => (s > 0 ? m.a0 * Math.pow(s / m.s0, beta) : 0);
  const totalS0 = modelled.reduce((s, m) => s + m.s0, 0);
  const baseWalk = eventOver ? walkins : A.expected_walkins?.value ?? 125;

  // base: today's mix scaled to the budget
  const k = budget / totalS0;
  const base = modelled.map((m) => ({ id: m.id, spend: Math.round(m.s0 * k), attendees: curve(m, m.s0 * k) }));

  // scenario
  let alloc: Record<string, number>;
  let method: string;
  if (input.allocations && !input.optimise) {
    alloc = Object.fromEntries(modelled.map((m) => [m.id, input.allocations![m.id] ?? m.s0]));
    method = "custom allocation";
  } else {
    alloc = Object.fromEntries(modelled.map((m) => [m.id, m.min]));
    let left = budget - nsBudget - Object.values(alloc).reduce((a, b) => a + b, 0);
    const step = 1000;
    while (left >= step) {
      let best: string | null = null, gain = 0;
      for (const m of modelled) {
        if (alloc[m.id] + step > m.max) continue;
        const g = curve(m, alloc[m.id] + step) - curve(m, alloc[m.id]);
        if (g > gain) { best = m.id; gain = g; }
      }
      if (!best) break;
      alloc[best] += step;
      left -= step;
    }
    method = "optimiser: each Rs 1,000 to the cheapest next attendee, within floors and ceilings";
  }
  const baseShow = modelled.reduce((s, m) => s + m.a0, 0) / modelled.reduce((s, m) => s + m.a0 / m.show, 0);
  const recovery = input.noshow_push ? Math.max(0, 1 - (1 - stretchShow) / (1 - baseShow)) : 0;
  const scen = modelled.map((m) => {
    const a = curve(m, alloc[m.id]);
    const showNew = m.show + (1 - m.show) * recovery;
    const att = (a / m.show) * showNew;
    const b = base.find((x) => x.id === m.id)!;
    return {
      campaign_id: m.id, name: m.name, current_spend: m.s0, current_attendees: Math.round(m.a0),
      base_spend: b.spend, base_attendees: Math.round(b.attendees),
      scenario_spend: Math.round(alloc[m.id]), scenario_attendees: Math.round(att),
      floor: m.min, ceiling: Number.isFinite(m.max) ? Math.round(m.max) : null,
      marginal_cpa_at_scenario: alloc[m.id] >= 1000 ? Math.round(1000 / (curve(m, alloc[m.id]) - curve(m, alloc[m.id] - 1000))) : null,
    };
  });
  const scenWalk = input.noshow_push ? A.stretch_walkins?.value ?? 200 : baseWalk;
  const cap = (2 * (A.per_day_capacity?.value ?? 4000)) / (A.admits_per_unique?.value ?? 1.35);
  const baseTotal = Math.round(base.reduce((s, b) => s + b.attendees, 0) + baseWalk);
  const scenSpend = scen.reduce((s, x) => s + x.scenario_spend, 0) + nsBudget;
  const scenTotal = Math.round(Math.min(cap, scen.reduce((s, x) => s + x.scenario_attendees, 0) + scenWalk));
  return {
    snapshot: snap,
    basis: eventOver ? "actual 2025 attendees per campaign" : "projected attendees (confirmed x expected show-up) at this snapshot",
    assumptions_used: { beta, budget_inr: budget, noshow_push_budget: nsBudget, noshow_recovery_share: Math.round(recovery * 1000) / 1000, walkins_base: baseWalk, walkins_scenario: scenWalk, unique_capacity: Math.round(cap) },
    method,
    channels: scen,
    not_modelled: notModelled,
    base: { spend: Math.round(base.reduce((s, b) => s + b.spend, 0)), attendees: baseTotal, cpa: Math.round(budget / baseTotal) },
    scenario: { spend: scenSpend, attendees: scenTotal, cpa: Math.round(scenSpend / scenTotal), vs_base: scenTotal - baseTotal, capped_by_venue: scenTotal >= Math.round(cap) },
    over_budget: scenSpend > budget ? scenSpend - budget : 0,
    label: "MODEL: beta, ceilings, floors and no-show recovery are assumptions; per-campaign rates are data.",
  };
}
