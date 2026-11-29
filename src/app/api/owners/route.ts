import { q } from "@/lib/db";
import { createOwner } from "@/lib/mutations";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET() {
  return handle(async () => ({ owners: await q(`select o.id, o.name, o.role, (select count(*)::int from tasks t where t.owner_id=o.id and t.status<>'done') open_tasks, (select count(*)::int from campaigns c where c.owner_id=o.id) campaigns from owners o order by o.id`) }));
}
export async function POST(req: Request) {
  return handle(async () => createOwner(await body(req)));
}
