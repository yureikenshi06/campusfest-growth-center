import { updateCampaign, deleteCampaign } from "@/lib/mutations";
import { q } from "@/lib/db";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };
export async function GET(_: Request, { params }: P) {
  return handle(async () => {
    const { id } = await params;
    const [c] = await q(`select id, name, channel, owner_id, target_audience, objective, status, planned_budget_inr::float8 planned_budget_inr,
      to_char(planned_start_at,'YYYY-MM-DD') planned_start_at, to_char(planned_end_at,'YYYY-MM-DD') planned_end_at, expected_showup::float8 expected_showup,
      max_spend_multiple::float8 max_spend_multiple, min_spend_inr::float8 min_spend_inr, notes from campaigns where id=$1`, [id]);
    const activity = await q(`select id, to_char(activity_date,'YYYY-MM-DD') activity_date, impressions, clicks, reported_reach, lp_sessions, reg_starts, spend_inr::float8 spend_inr, platform, source, note
      from daily_activity where campaign_id=$1 order by activity_date desc, id desc`, [id]);
    const th = await q(`select id, campaign_id, metric, scale_at::float8 scale_at, stop_at::float8 stop_at, scale_action, change_action, stop_action from thresholds where campaign_id=$1`, [id]);
    return { campaign: c ?? null, activity, thresholds: th };
  });
}
export async function PATCH(req: Request, { params }: P) {
  return handle(async () => updateCampaign((await params).id, await body(req)));
}
export async function DELETE(_: Request, { params }: P) {
  return handle(async () => deleteCampaign((await params).id));
}
