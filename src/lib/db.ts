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

async function makePostgres(url: string, max: number): Promise<{ db: Db; end: () => Promise<void> }> {
  const postgres = (await import("postgres")).default;
  const local = /localhost|127\.0\.0\.1/.test(url);
  const sql = postgres(url, { prepare: false, max, idle_timeout: 20, connect_timeout: 15, onnotice: () => {}, ssl: local ? false : "require" });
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

async function prepare(db: Db) {
  if (g.__cfReady) return db;
  await db.exec(SCHEMA_SQL);
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from campaigns");
  if (n === 0) {
    if (isWorkers) throw new Error("The database is empty. Load it once from your computer with: DATABASE_URL=... npm run seed");
    const { seed } = await import("./seed");
    await seed(db);
  }
  g.__cfReady = true;
  return db;
}

export function getDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (isWorkers) {
    if (!url) return Promise.reject(new Error("DATABASE_URL is not set for this Cloudflare deployment."));
    const store = als.getStore();
    if (!store) return makePostgres(url, 1).then((c) => prepare(c.db)); // outside a request wrapper (should not happen)
    if (!store.db) {
      store.db = makePostgres(url, 4).then((c) => {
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
