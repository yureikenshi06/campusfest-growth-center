import { overview, resolveSnapshot, cohortShowup, attendanceByDay, dataBounds } from "@/lib/analytics";
import { q } from "@/lib/db";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  return handle(async () => {
    const u = new URL(req.url);
    const snap = await resolveSnapshot(u.searchParams.get("snapshot"));
    const v = u.searchParams.get("version");
    const [o, cohorts, days, bounds, tasks] = await Promise.all([
      overview(snap, v ? Number(v) : null),
      cohortShowup(snap, "month"),
      attendanceByDay(snap),
      dataBounds(),
      q(`select t.id, t.title, t.status, t.priority, to_char(t.due_date,'YYYY-MM-DD') due_date, o.name owner, c.name campaign, t.created_by
         from tasks t left join owners o on o.id=t.owner_id left join campaigns c on c.id=t.campaign_id where t.status<>'done' order by t.due_date nulls last limit 8`),
    ]);
    return { ...o, cohorts, attendance_days: days, bounds, open_tasks: tasks };
  });
}
