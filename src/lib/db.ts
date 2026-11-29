import { AsyncLocalStorage } from "node:async_hooks";
import { SCHEMA_SQL } from "./schema";

/**
 * One SQL dialect (PostgreSQL) everywhere:
 *  - DATABASE_URL set   -> Supabase / any Postgres via `postgres` (Node or Cloudflare Workers)
 *  - DATABASE_URL empty -> PGlite (Postgres compiled to WASM) persisted in ./data/pglite (local Node only)
 * On Cloudflare Workers a connection can't be shared between requests, so each request opens one
 * connection (inside withRequestDb) and closes it at the end. In Node one pool is reused.
 */
type Row = Record<string, any>;
export interface Db {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  tx<T>(fn: (q: Db) => Promise<T>): Promise<T>;
  kind: "pglite" | "postgres";
}

const isWorkers = typeof navigator !== "undefined" && (navigator as any).userAgent === "Cloudflare-Workers";
const g = globalThis as unknown as { __cfdb?: Promise<Db>; __cfReady?: boolean };
const als = new AsyncLocalStorage<{ db?: Promise<Db>; end?: () => Promise<void> }>();

async function makePglite(): Promise<Db> {
  // Hidden from bundlers: PGlite is only for local Node runs.
  const mod = "@electric-sql/pglite";
  const { PGlite } = await import(/* webpackIgnore: true */ mod);
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = process.env.PGLITE_DIR || path.join(process.cwd(), "data", "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const pg = await PGlite.create(dir);
  const wrap = (c: any): Db => ({
    kind: "pglite",
    async query(text, params = []) {
      return (await c.query(text, params)).rows;
    },
    async exec(text) {
      await c.exec(text);
    },
    async tx(fn) {
      return c.transaction ? c.transaction((t: any) => fn(wrap(t))) : fn(wrap(c));
    },
  });
  return wrap(pg);
}

async function makePostgres(url: string, max: number, viaHyperdrive = false): Promise<{ db: Db; end: () => Promise<void> }> {
  const postgres = (await import("postgres")).default;
  const local = (/localhost|127\.0\.0\.1/.test(url) && process.env.PGSSL !== "require") || viaHyperdrive;
  const sql = postgres(url, { prepare: false, max, idle_timeout: 20, connect_timeout: 15, onnotice: () => {}, fetch_types: !viaHyperdrive, ssl: local ? false : "require" });
  const wrap = (c: any): Db => ({
    kind: "postgres",
    async query(text, params = []) {
      return (await c.unsafe(text, params as any[])) as any[];
    },
    async exec(text) {
      await c.unsafe(text);
    },
    async tx(fn) {
      return c.begin ? c.begin((t: any) => fn(wrap(t))) : fn(wrap(c));
    },
  });
  return { db: wrap(sql), end: () => sql.end({ timeout: 5 }) };
}

/** Workers has no filesystem: the seeded database ships as one static asset (public/seed/snapshot.json, built by cf:build). */
async function workersSnapshot(): Promise<string> {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  const env = getCloudflareContext().env as any;
  const r = await env.ASSETS.fetch(new Request("https://assets.local/seed/snapshot.json"));
  if (!r.ok) throw new Error(`seed/snapshot.json missing from the deployment (${r.status}); build with npm run cf:build`);
  return r.text();
}

/** Creates the schema and loads the dataset if the database is empty. Serialised with an advisory lock, so parallel first requests can't race. */
async function prepare(db: Db) {
  if (g.__cfReady) return db;
  const ready = await db.query<{ ok: boolean }>("select to_regclass('public.event') is not null and exists(select 1 from pg_tables where tablename='campaigns') as ok").catch(() => [{ ok: false }]);
  let populated = false;
  if (ready[0]?.ok) populated = (await db.query<{ n: number }>("select count(*)::int as n from campaigns"))[0].n > 0;
  if (!populated) {
    await db.tx(async (t) => {
      await t.query("select pg_advisory_xact_lock(724211)");
      await t.exec(SCHEMA_SQL);
      const [{ n }] = await t.query<{ n: number }>("select count(*)::int as n from campaigns");
      if (n === 0) {
        if (isWorkers) {
          const { loadSnapshot } = await import("./snapshot");
          await loadSnapshot(t, await workersSnapshot());
        } else {
          const { seed } = await import("./seed");
          await seed(t);
        }
      }
    });
  } else {
    await db.exec(SCHEMA_SQL); // adds any new tables; cheap no-op otherwise
  }
  g.__cfReady = true;
  return db;
}

/** On Workers, prefer a Hyperdrive binding (Cloudflare's pooled, TLS-terminating proxy) and fall back to DATABASE_URL. */
async function workersUrl(): Promise<{ url: string; hyperdrive: boolean }> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const hd = (getCloudflareContext().env as any)?.HYPERDRIVE;
    if (hd?.connectionString) return { url: hd.connectionString, hyperdrive: true };
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("No database configured: add a HYPERDRIVE binding or a DATABASE_URL secret.");
  return { url: process.env.DATABASE_URL, hyperdrive: false };
}

export function getDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (isWorkers) {
    const store = als.getStore();
    const open = (max: number) => workersUrl().then((w) => makePostgres(w.url, max, w.hyperdrive));
    if (!store) return open(1).then((c) => prepare(c.db)); // outside a request wrapper (should not happen)
    if (!store.db) {
      store.db = open(4).then((c) => {
        store.end = c.end;
        return prepare(c.db);
      });
    }
    return store.db;
  }
  if (!g.__cfdb) {
    g.__cfdb = (async () => prepare(url ? (await makePostgres(url, 3)).db : await makePglite()))().catch((e) => {
      g.__cfdb = undefined;
      throw e;
    });
  }
  return g.__cfdb;
}

/** Wrap each API request so Workers gets one connection per request, closed at the end. */
export async function withRequestDb<T>(fn: () => Promise<T>): Promise<T> {
  if (!isWorkers) return fn();
  const store: { db?: Promise<Db>; end?: () => Promise<void> } = {};
  try {
    return await als.run(store, fn);
  } finally {
    if (store.end) await store.end().catch(() => {});
  }
}

export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const db = await getDb();
  return db.query<T>(text, params);
}

export async function logChange(db: Db, entity: string, entityId: string | null, action: string, summary: string, detail?: unknown) {
  await db.query("insert into change_log(entity, entity_id, action, summary, detail) values ($1,$2,$3,$4,$5)", [
    entity,
    entityId,
    action,
    summary,
    detail === undefined ? null : JSON.stringify(detail),
  ]);
}
