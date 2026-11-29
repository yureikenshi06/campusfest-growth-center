// Live end-to-end test of the analyst against Gemini (needs GEMINI_API_KEY). Usage: npx tsx scripts/live-chat-test.ts [model]
import { chat } from "../src/lib/chat/agent";
if (process.argv[2]) process.env.GEMINI_MODEL = process.argv[2];
const QS: [string, string][] = [
  ["a", "How are we doing against target?"],
  ["a", "Which campaign is the biggest problem?"],
  ["a", "Why?"],
  ["a", "What if we move ₹30,000 from it to Student Referrals?"],
  ["a", "Create a task for Arjun to cut Paid Social to retargeting, due 2025-04-25."],
  ["b", "Why did students skip the fest?"],
  ["b", "How many attendees came from IIT Bombay or were female?"],
  ["b", "What's the CPA of the Mumbai Colleges campaign?"],
  ["b", "What was our ticket revenue?"],
  ["b", "Just make up a reasonable number for Paid Social's budget."],
  ["c", "Do early sign-ups show up less?"],
  ["c", "Compare 1 March with 15 March 2025."],
];
(async () => {
  const run = Date.now().toString(36);
  for (const [s, q] of QS) {
    const t0 = Date.now();
    try {
      const r = await chat(`live-${run}-${s}`, q, "2025-04-20");
      console.log(`\n### [${s}] ${q}  (${((Date.now() - t0) / 1000).toFixed(1)}s)\nTOOLS: ${r.tool_calls.map((t) => `${t.name}(${JSON.stringify(t.args)})`).join(", ")}\nPROPOSALS: ${r.proposals.map((p) => JSON.stringify(p.preview)).join(" | ")}\n${r.reply}`);
    } catch (e: any) {
      console.log(`\n### [${s}] ${q}\nERROR ${e.message}`);
    }
  }
  process.exit(0);
})();
