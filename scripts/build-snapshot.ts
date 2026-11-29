// Builds public/seed/snapshot.json: the fully seeded database as JSON, one array per table.
// Cloudflare Workers loads it with one asset fetch and a handful of SQL statements, which keeps the
// first request inside the per-request subrequest and CPU limits (no CSV parsing on the Worker).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SCHEMA_SQL } from "../src/lib/schema";
import { SNAPSHOT_TABLES } from "../src/lib/snapshot";

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-snap-"));
  process.env.PGLITE_DIR = dir;
  delete process.env.DATABASE_URL;
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = await PGlite.create(dir);
  await pg.exec(SCHEMA_SQL);
  const { seed } = await import("../src/lib/seed");
  const db: any = {
    kind: "pglite",
    query: async (t: string, p: unknown[] = []) => (await pg.query(t, p)).rows,
    exec: async (t: string) => void (await pg.exec(t)),
    tx: async (fn: any) => fn(db),
  };
  await seed(db);
  const out: Record<string, unknown[]> = {};
  for (const t of SNAPSHOT_TABLES) {
    const r = await pg.query<{ j: unknown[] }>(`select coalesce(json_agg(x), '[]'::json) as j from ${t} x`);
    out[t] = r.rows[0].j;
  }
  fs.mkdirSync("public/seed", { recursive: true });
  fs.writeFileSync("public/seed/snapshot.json", JSON.stringify(out));
  const sizes = Object.entries(out).map(([k, v]) => `${k}=${v.length}`).join(" ");
  console.log(`public/seed/snapshot.json written (${(fs.statSync("public/seed/snapshot.json").size / 1024).toFixed(0)} KB): ${sizes}`);
  await pg.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();
