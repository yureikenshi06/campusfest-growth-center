import { chat } from "@/lib/chat/agent";
import { resolveSnapshot } from "@/lib/analytics";
import { handle, body, json } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(req: Request) {
  const b = await body(req);
  if (!process.env.GEMINI_API_KEY) return json({ error: "The AI analyst needs a GEMINI_API_KEY. On Cloudflare, add it under Settings → Variables and Secrets as a Secret; locally, put it in .env.local and restart (see README)." }, 503);
  if (!b.message || typeof b.message !== "string") return json({ error: "message is required" }, 400);
  return handle(async () => chat(String(b.session_id || "default").slice(0, 64), b.message.slice(0, 4000), await resolveSnapshot(b.snapshot)));
}
