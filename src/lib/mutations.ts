import { getDb, logChange, type Db } from "./db";

export class BadRequest extends Error {}
const req = (v: unknown, name: string) => {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) throw new BadRequest(`${name} is required`);
  return v;
};
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
const num = (v: unknown, name: string, { min = -Infinity } = {}) => {
  if (v === "" || v === null || v === undefined) return null;
  const x = Number(v);
  if (!Number.isFinite(x)) throw new BadRequest(`${name} must be a number`);
  if (x < min) throw new BadRequest(`${name} must be >= ${min}`);
  return x;
};

export const CAMPAIGN_STATUSES = ["planned", "active", "paused", "stopped", "completed"];
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"];
export const PRIORITIES = ["high", "medium", "low"];

async function nextId(db: Db, table: string, prefix: string, width: number) {
  const rows = await db.query<{ id: string }>(`select id from ${table} where id like $1`, [`${prefix}%`]);
  const max = rows.reduce((m, r) => Math.max(m, parseInt(r.id.slice(prefix.length), 10) || 0), 0);
  return prefix + String(max + 1).padStart(width, "0");
}

// ------------------------------------------------------------------ owners
export async function createOwner(body: any) {
  const db = await getDb();
  const id = await nextId(db, "owners", "T", 2);
  await db.query(`insert into owners(id,name,role) values ($1,$2,$3)`, [id, req(body.name, "name"), body.role ?? null]);
  await logChange(db, "owner", id, "create", `Added owner ${body.name}`);
  return { id };
}
export async function updateOwner(id: string, body: any) {
  const db = await getDb();
  await db.query(`update owners set name=coalesce($2,name), role=coalesce($3,role) where id=$1`, [id, body.name ?? null, body.role ?? null]);
  await logChange(db, "owner", id, "update", `Edited owner ${id}`, body);
}
export async function deleteOwner(id: string) {
  const db = await getDb();
  await db.query(`delete from owners where id=$1`, [id]);
  await logChange(db, "owner", id, "delete", `Removed owner ${id} (their campaigns and tasks are now unassigned)`);
}

// ------------------------------------------------------------------ campaigns
const CAMPAIGN_FIELDS = ["name", "channel", "owner_id", "target_audience", "objective", "status", "planned_budget_inr", "planned_start_at", "planned_end_at", "expected_showup", "max_spend_multiple", "min_spend_inr", "notes"] as const;

function cleanCampaign(body: any, partial: boolean) {
  const out: Record<string, unknown> = {};
  for (const f of CAMPAIGN_FIELDS) if (f in body) out[f] = body[f] === "" ? null : body[f];
  if (!partial) { req(out.name, "name"); req(out.channel, "channel"); }
  if (out.status !== undefined && !CAMPAIGN_STATUSES.includes(String(out.status))) throw new BadRequest(`status must be one of ${CAMPAIGN_STATUSES.join(", ")}`);
  for (const f of ["planned_budget_inr", "min_spend_inr", "max_spend_multiple"]) if (f in out) out[f] = num(out[f], f, { min: 0 });
  if ("expected_showup" in out) {
    let v = num(out.expected_showup, "expected_showup", { min: 0 });
    if (v !== null && v > 1) v = v / 100; // accept 85 or 0.85
    if (v !== null && v > 1) throw new BadRequest("expected_showup must be between 0 and 1");
    out.expected_showup = v;
  }
  return out;
}

export async function createCampaign(body: any) {
  const db = await getDb();
  const c = cleanCampaign(body, false);
  const id = await nextId(db, "campaigns", "C", 2);
  if (c.expected_showup === undefined || c.expected_showup === null) c.expected_showup = 0.77; // 2025 blended show-up as the prior
  if (!c.status) c.status = "planned";
  const cols = Object.keys(c);
  await db.query(`insert into campaigns(id, ${cols.join(",")}) values ($1, ${cols.map((_, i) => `$${i + 2}`).join(",")})`, [id, ...Object.values(c)]);
  await db.query(`insert into thresholds(campaign_id, metric, scale_at, stop_at, scale_action, change_action, stop_action, note)
                  select $1, metric, scale_at, stop_at, scale_action, change_action, stop_action, 'Copied from the default rule' from thresholds where campaign_id is null limit 1`, [id]);
  await logChange(db, "campaign", id, "create", `Created campaign ${c.name}`, c);
  return { id };
}

export async function updateCampaign(id: string, body: any) {
  const db = await getDb();
  const c = cleanCampaign(body, true);
  const [before] = await db.query(`select * from campaigns where id=$1`, [id]);
  if (!before) throw new BadRequest(`campaign ${id} not found`);
  const cols = Object.keys(c);
  if (cols.length) {
    await db.query(`update campaigns set ${cols.map((k, i) => `${k}=$${i + 2}`).join(",")}, updated_at=now() where id=$1`, [id, ...Object.values(c)]);
  }
  if (body.spend_total_inr !== undefined && body.spend_total_inr !== "") {
    await setSpendTotal(db, id, num(body.spend_total_inr, "spend_total_inr", { min: 0 })!, body.as_of_date);
  }
  const changed = cols.filter((k) => String(before[k] ?? "") !== String(c[k] ?? ""));
  if (changed.length) await logChange(db, "campaign", id, "update", `Edited ${before.name}: ${changed.join(", ")}`, Object.fromEntries(changed.map((k) => [k, { from: before[k], to: c[k] }])));
}

export async function deleteCampaign(id: string) {
  const db = await getDb();
  const [c] = await db.query<any>(`select name from campaigns where id=$1`, [id]);
  await db.query(`delete from campaigns where id=$1`, [id]);
  await logChange(db, "campaign", id, "delete", `Deleted campaign ${c?.name ?? id} and its activity rows (people and registrations are kept)`);
}

/** Sets a campaign's total spend to date by posting one adjustment row for the difference (keeps the ledger auditable). */
export async function setSpendTotal(db: Db, campaignId: string, target: number, asOf?: string) {
  const [{ cur, last }] = await db.query<any>(
    `select coalesce(sum(spend_inr),0)::float8 cur, to_char(coalesce(max(activity_date), current_date),'YYYY-MM-DD') last from daily_activity where campaign_id=$1`, [campaignId]
  );
  const diff = target - cur;
  if (Math.abs(diff) < 0.5) return;
  const date = isDate(asOf) ? asOf : last;
  const id = `ADJ-${campaignId}-${Date.now()}`;
  await db.query(`insert into daily_activity(id,campaign_id,activity_date,spend_inr,platform,source,note) values ($1,$2,$3,$4,'manual adjustment','manual',$5)`,
    [id, campaignId, date, diff, `Spend total set from Rs ${cur} to Rs ${target}`]);
  await logChange(db, "spend", campaignId, "adjust", `Spend for ${campaignId} set from Rs ${cur.toLocaleString("en-IN")} to Rs ${target.toLocaleString("en-IN")} (adjustment row dated ${date})`, { from: cur, to: target, date });
}

// ------------------------------------------------------------------ daily activity
const ACT_FIELDS = ["activity_date", "impressions", "clicks", "reported_reach", "lp_sessions", "reg_starts", "spend_inr", "platform", "note"];
export async function addActivity(campaignId: string, body: any) {
  const db = await getDb();
  if (!isDate(body.activity_date)) throw new BadRequest("activity_date (YYYY-MM-DD) is required");
  const v = ACT_FIELDS.map((f) => (["activity_date", "platform", "note"].includes(f) ? body[f] ?? null : num(body[f], f, { min: f === "spend_inr" ? -Infinity : 0 }) ?? 0));
  const id = `MAN-${campaignId}-${Date.now()}`;
  await db.query(`insert into daily_activity(id,campaign_id,${ACT_FIELDS.join(",")},source) values ($1,$2,${ACT_FIELDS.map((_, i) => `$${i + 3}`).join(",")},'manual')`, [id, campaignId, ...v]);
  await logChange(db, "activity", id, "create", `Logged activity for ${campaignId} on ${body.activity_date}: spend Rs ${body.spend_inr ?? 0}`, body);
  return { id };
}
export async function updateActivity(id: string, body: any) {
  const db = await getDb();
  const sets: string[] = [], vals: unknown[] = [id];
  for (const f of ACT_FIELDS) if (f in body) {
    vals.push(["activity_date", "platform", "note"].includes(f) ? body[f] : num(body[f], f) ?? 0);
    sets.push(`${f}=$${vals.length}`);
  }
  if (!sets.length) return;
  const [before] = await db.query<any>(`select campaign_id, spend_inr::float8 spend_inr from daily_activity where id=$1`, [id]);
  await db.query(`update daily_activity set ${sets.join(",")} where id=$1`, vals);
  await logChange(db, "activity", id, "update", `Edited activity row ${id} (${before?.campaign_id})`, { before, after: body });
}
export async function deleteActivity(id: string) {
  const db = await getDb();
  await db.query(`delete from daily_activity where id=$1`, [id]);
  await logChange(db, "activity", id, "delete", `Deleted activity row ${id}`);
}

/**
 * Log funnel outcomes for a campaign (for new campaigns or simulated results): creates synthetic external
 * people, registrations and status rows so they flow through exactly the same analytics as the dataset.
 */
export async function logResults(campaignId: string, body: any) {
  const db = await getDb();
  if (!isDate(body.date)) throw new BadRequest("date (YYYY-MM-DD) is required");
  const identified = num(body.identified, "identified", { min: 0 }) ?? 0;
  const registered = num(body.registered, "registered", { min: 0 }) ?? 0;
  const confirmed = num(body.confirmed, "confirmed", { min: 0 }) ?? 0;
  const attended = num(body.attended, "attended", { min: 0 }) ?? 0;
  if (registered > identified) throw new BadRequest("registered can't exceed identified");
  if (confirmed > registered) throw new BadRequest("confirmed can't exceed registered");
  if (attended > confirmed) throw new BadRequest("attended can't exceed confirmed");
  if (identified > 2000) throw new BadRequest("log at most 2,000 people at a time");
  const stamp = Date.now().toString(36).toUpperCase();
  const ts = `${body.date} 12:00:00`;
  const people: unknown[][] = [], regs: unknown[][] = [], hist: unknown[][] = [], chk: unknown[][] = [];
  for (let i = 0; i < identified; i++) {
    const pid = `M${stamp}-${i}`;
    people.push([pid, `Logged person ${i + 1}`, "external", ts, "campaign", campaignId, "manual"]);
    if (i < registered) {
      const rid = `MR${stamp}-${i}`;
      regs.push([rid, pid, campaignId, ts, "manual"]);
      hist.push([`MH${stamp}-${i}-a`, rid, pid, campaignId, ts, "interested"]);
      if (i < confirmed) hist.push([`MH${stamp}-${i}-b`, rid, pid, campaignId, `${body.date} 12:30:00`, "confirmed"]);
      if (i < attended) {
        const att = isDate(body.attended_date) ? `${body.attended_date} 12:00:00` : ts;
        chk.push([`MC${stamp}-${i}`, pid, rid, campaignId, att, "admitted", "verified", "manual"]);
      }
    }
  }
  const ins = async (t: string, cols: string, rows: unknown[][]) => {
    const w = rows[0]?.length ?? 0;
    for (let i = 0; i < rows.length; i += 400) {
      const chunk = rows.slice(i, i + 400);
      const p: unknown[] = [];
      const vals = chunk.map((r) => "(" + r.map((v) => (p.push(v), `$${p.length}`)).join(",") + ")").join(",");
      if (w) await db.query(`insert into ${t}(${cols}) values ${vals}`, p);
    }
  };
  await ins("people", "id,name,person_type,first_seen_at,first_touch_source,first_campaign_id,source", people);
  await ins("registrations", "id,person_id,campaign_id,registered_at,source", regs);
  await ins("registration_history", "id,registration_id,person_id,campaign_id,effective_at,status", hist);
  await ins("checkins", "id,person_id,registration_id,campaign_id,occurred_at,result,verification,source", chk);
  await logChange(db, "results", campaignId, "create", `Logged results for ${campaignId} on ${body.date}: ${identified} identified, ${registered} registered, ${confirmed} confirmed, ${attended} attended`, body);
  return { identified, registered, confirmed, attended };
}

// ------------------------------------------------------------------ tasks
export async function createTask(body: any, createdBy: "user" | "ai" = "user", db0?: Db) {
  const db = db0 ?? (await getDb());
  req(body.title, "title");
  const status = body.status ?? "todo";
  const priority = body.priority ?? "medium";
  if (!TASK_STATUSES.includes(status)) throw new BadRequest(`status must be one of ${TASK_STATUSES.join(", ")}`);
  if (!PRIORITIES.includes(priority)) throw new BadRequest(`priority must be one of ${PRIORITIES.join(", ")}`);
  if (body.due_date && !isDate(body.due_date)) throw new BadRequest("due_date must be YYYY-MM-DD");
  if (body.owner_id) {
    const o = await db.query(`select 1 from owners where id=$1`, [body.owner_id]);
    if (!o.length) throw new BadRequest(`owner ${body.owner_id} does not exist`);
  }
  if (body.campaign_id) {
    const c = await db.query(`select 1 from campaigns where id=$1`, [body.campaign_id]);
    if (!c.length) throw new BadRequest(`campaign ${body.campaign_id} does not exist`);
  }
  const [r] = await db.query<{ id: number }>(
    `insert into tasks(title,description,campaign_id,owner_id,due_date,status,priority,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [body.title, body.description ?? null, body.campaign_id || null, body.owner_id || null, body.due_date || null, status, priority, createdBy]
  );
  await logChange(db, "task", String(r.id), "create", `${createdBy === "ai" ? "AI-proposed task confirmed" : "Created task"}: ${body.title}`, body);
  return { id: r.id };
}
export async function updateTask(id: number, body: any, db0?: Db) {
  const db = db0 ?? (await getDb());
  const fields = ["title", "description", "campaign_id", "owner_id", "due_date", "status", "priority"];
  if (body.status && !TASK_STATUSES.includes(body.status)) throw new BadRequest(`status must be one of ${TASK_STATUSES.join(", ")}`);
  if (body.priority && !PRIORITIES.includes(body.priority)) throw new BadRequest(`priority must be one of ${PRIORITIES.join(", ")}`);
  const sets: string[] = [], vals: unknown[] = [id];
  for (const f of fields) if (f in body) { vals.push(body[f] === "" ? null : body[f]); sets.push(`${f}=$${vals.length}`); }
  if (!sets.length) return;
  const [before] = await db.query<any>(`select title from tasks where id=$1`, [id]);
  if (!before) throw new BadRequest(`task ${id} not found`);
  await db.query(`update tasks set ${sets.join(",")}, updated_at=now() where id=$1`, vals);
  await logChange(db, "task", String(id), "update", `Edited task "${before.title}": ${Object.keys(body).join(", ")}`, body);
}
export async function deleteTask(id: number) {
  const db = await getDb();
  const [t] = await db.query<any>(`select title from tasks where id=$1`, [id]);
  await db.query(`delete from tasks where id=$1`, [id]);
  await logChange(db, "task", String(id), "delete", `Deleted task "${t?.title ?? id}"`);
}

// ------------------------------------------------------------------ settings
export async function upsertThreshold(body: any) {
  const db = await getDb();
  const scale = num(body.scale_at, "scale_at", { min: 0 }), stop = num(body.stop_at, "stop_at", { min: 0 });
  if (scale === null || stop === null) throw new BadRequest("scale_at and stop_at are required");
  if (scale > stop) throw new BadRequest("scale_at must be <= stop_at");
  if (!["projected_cpa", "cost_per_confirmed"].includes(body.metric)) throw new BadRequest("metric must be projected_cpa or cost_per_confirmed");
  if (body.id) {
    await db.query(`update thresholds set metric=$2, scale_at=$3, stop_at=$4, scale_action=$5, change_action=$6, stop_action=$7 where id=$1`,
      [body.id, body.metric, scale, stop, body.scale_action ?? null, body.change_action ?? null, body.stop_action ?? null]);
    await logChange(db, "threshold", String(body.id), "update", `Threshold for ${body.campaign_id ?? "default"}: scale <= ${scale}, stop > ${stop} (${body.metric})`, body);
  } else {
    await db.query(`insert into thresholds(campaign_id, metric, scale_at, stop_at, scale_action, change_action, stop_action) values ($1,$2,$3,$4,$5,$6,$7)`,
      [body.campaign_id || null, body.metric, scale, stop, body.scale_action ?? null, body.change_action ?? null, body.stop_action ?? null]);
    await logChange(db, "threshold", body.campaign_id ?? null, "create", `New threshold for ${body.campaign_id ?? "default"}`, body);
  }
}
export async function updateAssumption(key: string, value: unknown) {
  const db = await getDb();
  const v = num(value, key);
  const [before] = await db.query<any>(`select value::float8 value, label from assumptions where key=$1`, [key]);
  if (!before) throw new BadRequest(`unknown assumption ${key}`);
  await db.query(`update assumptions set value=$2 where key=$1`, [key, v]);
  await logChange(db, "assumption", key, "update", `${before.label}: ${before.value} -> ${v}`);
}
export async function upsertTargetVersion(body: any) {
  const db = await getDb();
  req(body.name, "name");
  if (!isDate(body.effective_at)) throw new BadRequest("effective_at must be a date");
  const vals = [body.name, body.effective_at, num(body.identified_goal, "identified_goal", { min: 0 }), num(body.registration_goal, "registration_goal", { min: 0 }), num(body.attendee_goal, "attendee_goal", { min: 0 }), num(body.budget_inr, "budget_inr", { min: 0 }), body.notes ?? null];
  if (body.id) {
    await db.query(`update target_versions set name=$2, effective_at=$3, identified_goal=$4, registration_goal=$5, attendee_goal=$6, budget_inr=$7, notes=$8 where id=$1`, [body.id, ...vals]);
    await logChange(db, "target", String(body.id), "update", `Edited target version ${body.name}`, body);
  } else {
    await db.query(`insert into target_versions(name, effective_at, identified_goal, registration_goal, attendee_goal, budget_inr, notes, origin) values ($1,$2,$3,$4,$5,$6,$7,'plan')`, vals);
    await logChange(db, "target", null, "create", `Added target version ${body.name}`, body);
  }
}
export async function deleteTargetVersion(id: number) {
  const db = await getDb();
  await db.query(`delete from target_versions where id=$1`, [id]);
  await logChange(db, "target", String(id), "delete", `Deleted target version ${id}`);
}
