// Checks the app's analytics against the Day 1 cleaned numbers.
import { campaignFunnel, overview } from "../src/lib/analytics";
async function main() {
  const snap = process.argv[2] || "2025-04-20";
  const { rows, walkins, total } = await campaignFunnel(snap);
  console.table(rows.map((r) => ({ id: r.campaign_id, name: r.name, spend: r.spend_inr, ident: r.identified, reg: r.registered, conf: r.confirmed, att: r.attendees, showup: r.showup?.toFixed(3), cpa: r.cpa_per_attendee?.toFixed(0), cpconf: r.cost_per_confirmed?.toFixed(0) })));
  console.log({ walkins, total_att: total.attendees, ident: total.identified, reg: total.registered, conf: total.confirmed, spend: total.spend_inr, showup: total.showup });
  const o = await overview(snap);
  console.log(o.projection, o.targets_vs_actual, o.flags.map((f) => [f.name, f.level, f.value]), o.bottlenecks, o.plan_flags, o.leaks);
  process.exit(0);
}
main();
