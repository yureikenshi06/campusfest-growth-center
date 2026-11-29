// Creates the schema and loads the dataset. `npm run seed -- --reset` drops all app tables first (destroys edits).
import { getDb } from "../src/lib/db";
(async () => {
  if (process.argv.includes("--reset")) {
    const { default: postgres } = await import("postgres");
    const tables = "chat_proposals, chat_sessions, change_log, tasks, assumptions, thresholds, target_versions, checkins, registration_history, registrations, interactions, people, daily_activity, campaigns, owners, event";
    if (process.env.DATABASE_URL) {
      const sql = postgres(process.env.DATABASE_URL, { prepare: false, ssl: process.env.DATABASE_URL.includes("localhost") ? false : "require" });
      await sql.unsafe(`drop table if exists ${tables} cascade`);
      await sql.end();
    } else {
      const fs = await import("node:fs");
      fs.rmSync("data/pglite", { recursive: true, force: true });
    }
    console.log("Dropped existing data.");
  }
  const db = await getDb();
  const [r] = await db.query<any>(`select (select count(*) from campaigns)::int campaigns, (select count(*) from people)::int people, (select count(*) from checkins)::int checkins, (select count(*) from tasks)::int tasks`);
  console.log(`Database ready (${db.kind}):`, r);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
