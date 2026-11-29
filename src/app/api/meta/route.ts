import { q } from "@/lib/db";
import { handle } from "@/lib/http";
import { dataBounds } from "@/lib/analytics";
export const dynamic = "force-dynamic";
export async function GET() {
  return handle(async () => ({
    owners: await q(`select id, name, role from owners order by id`),
    campaigns: await q(`select id, name, channel, status from campaigns order by id`),
    bounds: await dataBounds(),
    ai_enabled: !!process.env.GEMINI_API_KEY,
    db: process.env.DATABASE_URL ? "postgres" : "pglite",
  }));
}
