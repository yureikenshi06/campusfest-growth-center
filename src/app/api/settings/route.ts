import { assumptions, thresholds, targetVersions } from "@/lib/analytics";
import { q } from "@/lib/db";
import { upsertThreshold, updateAssumption, upsertTargetVersion, deleteTargetVersion } from "@/lib/mutations";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET() {
  return handle(async () => ({ assumptions: await assumptions(), thresholds: await thresholds(), targets: await targetVersions(), campaigns: await q(`select id, name from campaigns order by id`) }));
}
// { type: 'threshold' | 'assumption' | 'target' | 'delete_target', ... }
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    if (b.type === "threshold") return upsertThreshold(b);
    if (b.type === "assumption") return updateAssumption(b.key, b.value);
    if (b.type === "target") return upsertTargetVersion(b);
    if (b.type === "delete_target") return deleteTargetVersion(Number(b.id));
    return { error: "unknown type" };
  });
}
