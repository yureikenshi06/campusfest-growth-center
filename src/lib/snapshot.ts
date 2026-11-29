import type { Db } from "./db";

/** Tables in foreign-key order. chat_* start empty. */
export const SNAPSHOT_TABLES = [
  "event", "owners", "campaigns", "daily_activity", "people", "interactions", "registrations",
  "registration_history", "checkins", "target_versions", "thresholds", "assumptions", "tasks", "change_log",
];

/**
 * Loads a snapshot.json (built by scripts/build-snapshot.ts) in four statements: the JSON goes up once
 * as a parameter and Postgres itself fans it out into the tables, then serial sequences are moved past the max id.
 */
export async function loadSnapshot(t: Db, json: string) {
  await t.exec("create temp table if not exists _seed_blob(j jsonb) on commit drop");
  await t.query("insert into _seed_blob(j) values ($1::text::jsonb)", [json]);
  const list = SNAPSHOT_TABLES.map((x) => `'${x}'`).join(",");
  await t.exec(`do $$
declare tb text; col text;
begin
  foreach tb in array array[${list}] loop
    execute format('insert into %I select * from jsonb_populate_recordset(null::%I, (select j->%L from _seed_blob)) on conflict do nothing', tb, tb, tb);
    for col in select a.attname from pg_attribute a where a.attrelid = tb::regclass and a.attnum > 0 and not a.attisdropped
                 and pg_get_serial_sequence(tb, a.attname) is not null loop
      execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce((select max(%I) from %I), 0) + 1, false)', tb, col, col, tb);
    end loop;
  end loop;
end $$`);
}
