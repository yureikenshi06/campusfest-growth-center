import { campaignFunnel, resolveSnapshot, evaluateFlags, thresholds, getEvent } from "@/lib/analytics";
import { q } from "@/lib/db";
import { createCampaign } from "@/lib/mutations";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  return handle(async () => {
    const snap = await resolveSnapshot(new URL(req.url).searchParams.get("snapshot"));
    const [{ rows }, ths, ev, meta] = await Promise.all([campaignFunnel(snap), thresholds(), getEvent(),
      q(`select id, objective, target_audience, to_char(planned_start_at,'YYYY-MM-DD') planned_start_at, to_char(planned_end_at,'YYYY-MM-DD') planned_end_at,
         min_spend_inr::float8 min_spend_inr, max_spend_multiple::float8 max_spend_multiple, notes from campaigns`)]);
    const flags = evaluateFlags(rows, ths, `${snap} 23:59:59` >= ev.ends_at);
    return { snapshot: snap, campaigns: rows.map((r) => ({ ...r, ...meta.find((m: any) => m.id === r.campaign_id), flag: flags.find((f) => f.campaign_id === r.campaign_id) })) };
  });
}
export async function POST(req: Request) {
  return handle(async () => createCampaign(await body(req)));
}
