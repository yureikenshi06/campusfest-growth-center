import { runPlanner } from "@/lib/planner";
import { resolveSnapshot } from "@/lib/analytics";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    return runPlanner(await resolveSnapshot(b.snapshot), b);
  });
}
