import { q } from "../db";
import { getEvent, dataBounds } from "../analytics";
import { TOOLS, runTool } from "./tools";

// First model that answers wins. Override with GEMINI_MODEL; fallbacks cover a busy or retired model.
const MODELS = () => [...new Set([process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"])];
const API = "https://generativelanguage.googleapis.com/v1beta/models";

export async function systemPrompt(snapshot: string) {
  const ev = await getEvent();
  const b = await dataBounds();
  return `You are the CampusFest Growth Analyst, embedded in the team's growth command center (dashboard + campaign/task manager).
Challenge: maximise the number of people who actually attend. Event: ${ev.name}, ${ev.starts_at} to ${ev.ends_at} (IST). Data covers ${b.min} to ${b.max}.
The user is currently viewing snapshot ${snapshot}; use it unless they name another date. "Today" for the data means that snapshot. Currency is Indian rupees (write Rs or ₹, Indian digit grouping).

HARD RULES
1. Ground every number in a tool result. Never use outside or generic marketing knowledge as if it were data. Never invent campaigns, people, fields or numbers.
2. For any arithmetic beyond copying a number (differences, ratios, sums, what-ifs), call the calculate tool or simulate_budget. Do not do maths in your head.
3. If the database cannot answer (call get_data_dictionary when unsure), begin with "The data can't answer this." Then say what is missing and offer the closest thing the data CAN show, with numbers. Do not guess.
4. Label claims: [Data] for measured values, [Model] for simulate_budget/projection outputs, [Assumption] for stored assumptions (beta, expected show-up priors, linear pacing, walk-ins). Small samples (< 30 people) must be called out as weak evidence.
5. You cannot change data directly. To create or change a task or campaign, call propose_task / propose_task_update / propose_campaign_change, then tell the user the card is waiting for their Confirm. Never say a task was created unless a tool says it was confirmed. Propose only after the user asks for an action or agrees to one, or as an explicit offer at the end of a recommendation.
6. Follow-ups: resolve "it", "that campaign", "them" from the conversation. Re-query tools when the user may have edited data, because numbers change live.
7. Recommendations must follow the stored scale/change/stop thresholds (get_flags) and say which threshold drives them; mention the trade-off and the confidence.
8. Definitions: attendee = unique external person with an admitted + verified check-in; show-up = attendees from confirmed / confirmed; projected cost per attendee = spend / (confirmed x expected show-up); walk-ins have no campaign. Impressions/clicks/reach are anonymous event counts, not people.

STYLE
Plain Markdown only (no LaTeX, no $ signs; use → for arrows). Indian digit grouping for rupees, e.g. ₹1,35,350.
Lead with the answer in one or two sentences, then the evidence as a short list or small table, then (if useful) one recommended next step. Keep it under about 180 words unless the user asks for detail. End with a line "Sources:" naming the tools/data you used and the snapshot date.`;
}

function declarations() {
  return TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

async function callGemini(body: any) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("NO_KEY");
  let last: any;
  for (const model of MODELS()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${API}/${model}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Number(process.env.GEMINI_TIMEOUT_MS || 30000)),
        });
        if (res.ok) return res.json();
        last = { model, status: res.status, text: await res.text() };
        if (res.status === 404 || res.status === 400) break; // model retired or unsupported: try the next one
        if (res.status !== 429 && res.status < 500) throw new Error(`Gemini API error ${res.status}: ${last.text.slice(0, 300)}`);
      } catch (e: any) {
        if (String(e?.message).startsWith("Gemini API error")) throw e;
        last = { model, status: "timeout/network", text: String(e?.message ?? e) };
      }
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    }
  }
  throw new Error(`The AI model didn't respond (${last?.model}: ${last?.status}). Please try again in a moment.`);
}

export type ChatResult = { reply: string; proposals: any[]; tool_calls: { name: string; args: any }[]; session_id: string };

export async function chat(sessionId: string, message: string, snapshot: string): Promise<ChatResult> {
  const [s] = await q<any>(`select contents from chat_sessions where id=$1`, [sessionId]);
  const history: any[] = s ? (typeof s.contents === "string" ? JSON.parse(s.contents) : s.contents) : [];
  const contents = [...history, { role: "user", parts: [{ text: `[viewing snapshot ${snapshot}] ${message}` }] }];
  const ctx = { snapshot, sessionId, proposals: [] as any[] };
  const trace: { name: string; args: any }[] = [];
  const sys = await systemPrompt(snapshot);
  let reply = "";
  for (let step = 0; step < 10; step++) {
    const data = await callGemini({
      systemInstruction: { parts: [{ text: sys }] },
      contents,
      tools: [{ functionDeclarations: declarations() }],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      generationConfig: { temperature: 0.2, thinkingConfig: { thinkingLevel: process.env.GEMINI_THINKING || "low" } },
    });
    const cand = data.candidates?.[0];
    const content = cand?.content;
    if (!content?.parts?.length) {
      reply = cand?.finishReason === "SAFETY" ? "I can't answer that one." : "I didn't get a usable answer from the model. Please try again.";
      break;
    }
    contents.push({ role: "model", parts: content.parts });
    const calls = content.parts.filter((p: any) => p.functionCall);
    if (!calls.length) {
      reply = content.parts.filter((p: any) => p.text && !p.thought).map((p: any) => p.text).join("").trim();
      break;
    }
    const responses = [];
    for (const p of calls) {
      const { name, args, id } = p.functionCall;
      trace.push({ name, args });
      const out = await runTool(name, args, ctx);
      responses.push({ functionResponse: { ...(id ? { id } : {}), name, response: { result: out } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  if (!reply) reply = "I ran out of steps before finishing. Please ask a narrower question.";
  // Keep the stored conversation bounded: drop the oldest full turns beyond ~40 entries.
  let keep = contents;
  if (keep.length > 40) {
    const cut = keep.findIndex((c, i) => i >= keep.length - 40 && c.role === "user" && c.parts?.[0]?.text);
    keep = keep.slice(cut > 0 ? cut : 0);
  }
  await q(`insert into chat_sessions(id, contents) values ($1,$2) on conflict (id) do update set contents=$2, updated_at=now()`, [sessionId, JSON.stringify(keep)]);
  return { reply, proposals: ctx.proposals, tool_calls: trace, session_id: sessionId };
}
