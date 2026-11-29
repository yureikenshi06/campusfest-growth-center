"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Meta = { owners: { id: string; name: string; role: string }[]; campaigns: { id: string; name: string; channel: string; status: string }[]; bounds: { min: string; max: string }; ai_enabled: boolean; db: string };
type Ctx = { snapshot: string | null; setSnapshot: (s: string | null) => void; version: number; bump: () => void; meta: Meta | null; chatOpen: boolean; setChatOpen: (b: boolean) => void; ask: (q: string) => void; pending: string | null; clearPending: () => void };
const C = createContext<Ctx>(null as any);
export const useApp = () => useContext(C);

export async function api<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json" }, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [snapshot, setSnap] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [chatOpen, setChatOpen0] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    try {
      const s = localStorage.getItem("cf.snapshot");
      if (s) setSnap(s);
      if (localStorage.getItem("cf.chat") === "1") setChatOpen0(true);
    } catch {}
  }, []);
  useEffect(() => {
    api<Meta>("/api/meta").then(setMeta).catch(() => {});
  }, [version]);
  const setSnapshot = useCallback((s: string | null) => {
    setSnap(s);
    try { s ? localStorage.setItem("cf.snapshot", s) : localStorage.removeItem("cf.snapshot"); } catch {}
  }, []);
  const setChatOpen = useCallback((b: boolean) => {
    setChatOpen0(b);
    try { localStorage.setItem("cf.chat", b ? "1" : "0"); } catch {}
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const ask = useCallback((qq: string) => { setChatOpen(true); setPending(qq); }, [setChatOpen]);
  return <C.Provider value={{ snapshot, setSnapshot, version, bump, meta, chatOpen, setChatOpen, ask, pending, clearPending: () => setPending(null) }}>{children}</C.Provider>;
}

export function useData<T = any>(url: string | null) {
  const { version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    api<T>(url).then((d) => { if (alive) { setData(d); setError(null); } }).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [url, version]);
  return { data, error, loading };
}
