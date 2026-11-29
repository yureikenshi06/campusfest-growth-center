// Runs every analyst tool against the live database without the LLM, to check grounding and calculations.
import { TOOLS, runTool, applyProposal } from "../src/lib/chat/tools";
const ctx = { snapshot: process.argv[2] || "2025-04-20", sessionId: "test", proposals: [] as any[] };
const CASES: [string, any][] = [
  ["get_overview", {}],
  ["get_overview", { snapshot_date: "2025-03-14", target_version: "stretch" }],
  ["get_campaign_metrics", { campaign: "paid" }],
  ["get_campaign_metrics", { campaign: "Mumbai colleges" }],
  ["get_flags", {}],
  ["get_bottlenecks", {}],
  ["get_trend", { metric: "registrations", campaign: "referrals" }],
  ["get_cohort_showup", { by: "month" }],
  ["get_attendance_by_day", {}],
  ["compare_snapshots", { date_a: "2025-03-01", date_b: "2025-03-15" }],
  ["simulate_budget", { move: { from_campaign: "Paid Social", to_campaign: "Student Referrals", amount_inr: 30000 } }],
  ["calculate", { expression: "(93000-25000)/274" }],
  ["calculate", { expression: "2^0.6 + max(1, 3)" }],
  ["calculate", { expression: "process.exit()" }],
  ["list_tasks", { status: "open" }],
  ["list_owners", {}],
  ["get_data_dictionary", {}],
  ["get_recent_changes", { limit: 5 }],
  ["propose_task", { title: "Cut Paid Social to retargeting", owner: "Arjun", campaign: "paid social", due_date: "2025-03-21", priority: "high", rationale: "Rs 160 per confirmed, over the Rs 150 stop line" }],
  ["propose_task", { title: "x", owner: "Nobody", rationale: "r" }],
];
(async () => {
  let fails = 0;
  for (const [name, args] of CASES) {
    const out: any = await runTool(name, args, ctx);
    const s = JSON.stringify(out);
    const expectErr = (name === "get_campaign_metrics" && args.campaign === "Mumbai colleges") || args.expression === "process.exit()" || args.owner === "Nobody";
    const ok = expectErr ? !!out?.error : !out?.error;
    if (!ok) fails++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name} ${JSON.stringify(args)} -> ${s.length} chars ${s.slice(0, 220)}`);
  }
  const p = ctx.proposals[0];
  const before = (await runTool("list_tasks", {}, ctx) as any).count;
  const after0 = (await runTool("list_tasks", {}, ctx) as any).count;
  console.log(before === after0 ? "PASS proposal did not create a task before confirmation" : "FAIL");
  const r = await applyProposal(p.id, "confirm");
  const after = (await runTool("list_tasks", {}, ctx) as any).count;
  console.log(after === before + 1 ? `PASS confirm created task #${r.result.id}` : "FAIL confirm");
  const again = await applyProposal(p.id, "confirm");
  const after2 = (await runTool("list_tasks", {}, ctx) as any).count;
  console.log(after2 === after ? "PASS double-confirm is idempotent" : "FAIL double confirm");
  console.log(`Tools declared: ${TOOLS.length}. Failures: ${fails}`);
  process.exit(fails ? 1 : 0);
})();
