import { q } from "@/lib/db";
import { exclusions, resolveSnapshot } from "@/lib/analytics";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  return handle(async () => {
    const snap = await resolveSnapshot(new URL(req.url).searchParams.get("snapshot"));
    return {
      changes: await q(`select id, to_char(at,'YYYY-MM-DD HH24:MI') at, entity, entity_id, action, summary from change_log order by id desc limit 200`),
      exclusions: await exclusions(snap),
      snapshot: snap,
    };
  });
}
