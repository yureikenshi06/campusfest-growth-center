import { q } from "@/lib/db";
import { createTask } from "@/lib/mutations";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET() {
  return handle(async () => ({
    tasks: await q(`select t.id, t.title, t.description, t.campaign_id, t.owner_id, to_char(t.due_date,'YYYY-MM-DD') due_date, t.status, t.priority, t.created_by,
      to_char(t.created_at,'YYYY-MM-DD HH24:MI') created_at, o.name owner, c.name campaign
      from tasks t left join owners o on o.id=t.owner_id left join campaigns c on c.id=t.campaign_id order by t.status='done', t.due_date nulls last, t.id`),
  }));
}
export async function POST(req: Request) {
  return handle(async () => createTask(await body(req), "user"));
}
