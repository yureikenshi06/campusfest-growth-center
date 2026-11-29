import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";

/** Connection diagnostics. Reports the database host and each step's timing, never credentials. */
export async function GET() {
  const steps: Record<string, unknown> = {};
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  try {
    let url = process.env.DATABASE_URL || "";
    let via = "DATABASE_URL";
    try {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      const hd = (getCloudflareContext().env as any)?.HYPERDRIVE;
      if (hd?.connectionString) { url = hd.connectionString; via = "HYPERDRIVE"; }
    } catch {}
    // Names only (never values), to spot a missing or misspelled secret.
    let bindings: string[] = [];
    try {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      bindings = Object.keys(getCloudflareContext().env as any).sort();
    } catch {}
    steps.env_names = { bindings, process_env_has: ["DATABASE_URL", "GEMINI_API_KEY", "GEMINI_MODEL"].filter((k) => !!process.env[k]) };
    if (!url) return NextResponse.json({ ok: false, error: "no database configured" });
    const u = new URL(url);
    steps.target = { via, host: u.hostname, port: u.port || "5432", user_has_project_ref: u.username.includes("."), db: u.pathname.slice(1), params: [...u.searchParams.keys()] };
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { prepare: false, max: 1, connect_timeout: 10, fetch_types: false, onnotice: () => {}, ssl: via === "HYPERDRIVE" ? false : "require" });
    try {
      const r = await Promise.race([
        sql.unsafe("select version() v, (select count(*) from pg_tables where schemaname='public')::int as tables"),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timed out after 12s")), 12000)),
      ]);
      steps.query = { ok: true, ms: ms(), result: r };
    } catch (e: any) {
      steps.query = { ok: false, ms: ms(), error: String(e?.message ?? e), code: e?.code };
    } finally {
      sql.end({ timeout: 1 }).catch(() => {});
    }
    return NextResponse.json(steps);
  } catch (e: any) {
    return NextResponse.json({ ...steps, error: String(e?.message ?? e), ms: ms() }, { status: 500 });
  }
}
