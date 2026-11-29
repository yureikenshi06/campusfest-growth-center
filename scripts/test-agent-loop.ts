// Exercises the Gemini tool-calling loop with a stubbed API (no key needed): tool call -> tool result -> answer, and history persistence.
process.env.GEMINI_API_KEY = "stub";
const calls: any[] = [];
(globalThis as any).fetch = async (_url: string, init: any) => {
  const body = JSON.parse(init.body);
  calls.push(body);
  const last = body.contents[body.contents.length - 1];
  const fr = last.parts.find((p: any) => p.functionResponse);
  const reply = fr
    ? { candidates: [{ content: { role: "model", parts: [{ text: `Paid Social costs Rs ${fr.functionResponse.response.result.campaign.cost_inr.per_confirmed} per confirmed. Sources: get_campaign_metrics` }] } }] }
    : { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "get_campaign_metrics", args: { campaign: "paid social" } }, thoughtSignature: "sig123" }] } }] };
  return new Response(JSON.stringify(reply), { status: 200 });
};
import("../src/lib/chat/agent").then(async ({ chat }) => {
  const r1 = await chat("loop-test", "How much does paid social cost per confirmed?", "2025-04-20");
  console.log("reply:", r1.reply, "| tools:", r1.tool_calls.map((t) => t.name));
  const r2 = await chat("loop-test", "and what about referrals?", "2025-04-20");
  const sent = calls[calls.length - 2].contents;
  const ok = sent.length >= 5 && sent.some((c: any) => c.parts.some((p: any) => p.thoughtSignature === "sig123"));
  console.log(ok ? "PASS follow-up carries prior turns (incl. thought signatures)" : "FAIL history", sent.length, r2.reply.slice(0, 40));
  console.log(calls[0].tools[0].functionDeclarations.length, "function declarations sent; system prompt chars:", calls[0].systemInstruction.parts[0].text.length);
  process.exit(ok ? 0 : 1);
});
