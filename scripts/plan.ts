import { runPlanner } from "../src/lib/planner";
runPlanner("2025-04-20", { noshow_push: true, optimise: true }).then((r) => { console.log(JSON.stringify({ base: r.base, scen: r.scenario, a: r.assumptions_used }, null, 1)); console.table(r.channels); process.exit(0); });
