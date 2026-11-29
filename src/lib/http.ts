import { NextResponse } from "next/server";
import { BadRequest } from "./mutations";
import { withRequestDb } from "./db";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export async function handle(fn: () => Promise<unknown>) {
  try {
    const r = await withRequestDb(fn);
    return json(r ?? { ok: true });
  } catch (e: any) {
    if (e instanceof BadRequest) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: String(e?.message ?? e) }, 500);
  }
}
export const body = async (req: Request) => {
  try { return await req.json(); } catch { return {}; }
};
