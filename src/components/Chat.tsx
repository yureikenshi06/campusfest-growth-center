"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { api, useApp } from "./AppContext";
import { md } from "./md";
import { inr } from "@/lib/format";
import { IcClose, IcSend, IcSpark } from "./icons";

type Proposal = { id: string; kind: string; preview: any; rationale: string; status: string; result?: any; error?: string };
type Msg = { role: "user" | "bot"; text: string; proposals?: Proposal[]; tools?: { name: string; args: any }[]; error?: boolean };

const SUGGEST = [
  "How are we doing against target?",
  "Which campaign should we cut, and where should the money go?",
  "Where is the biggest bottleneck in the funnel?",
  "What if we move ₹30,000 from Paid Social to Student Referrals?",
  "Why did students skip the fest?",
  "Do early sign-ups show up less?",
];

const KIND_LABEL: Record<string, string> = { create_task: "Create task", update_task: "Update task", update_campaign: "Change campaign" };

function ProposalCard({ p, onDone }: { p: Proposal; onDone: (p: Proposal, note: string) => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (action: "confirm" | "reject") => {
    setBusy(true);
    try {
      const r = await api(`/api/proposals/${p.id}`, { method: "POST", json: { action } });
      const note = r.status === "confirmed" ? `${KIND_LABEL[p.kind]} confirmed${r.result?.id ? ` (task #${r.result.id})` : ""}` : "Rejected";
      onDone({ ...p, status: r.status, result: r.result }, note);
    } catch (e: any) {
      onDone({ ...p, error: e.message }, "");
    } finally {
      setBusy(false);
    }
  };
  const v = p.preview || {};
  const rows: [string, any][] = Object.entries(v).filter(([k]) => !["owner_id", "campaign_id", "task_id"].includes(k) || p.kind !== "create_task");
  return (
    <div className="proposal">
      <div className="row" style={{ justifyContent: "space-between" }}><strong>{KIND_LABEL[p.kind] ?? p.kind}</strong><span className="tag ai">Proposed by AI · needs your OK</span></div>
      <dl>
        {rows.map(([k, val]) => (
          <Fragment key={k}><dt>{k.replace(/_/g, " ")}</dt><dd style={{ margin: 0 }}>{k.includes("budget") ? inr(Number(val)) : String(val ?? "—")}</dd></Fragment>
        ))}
      </dl>
      <div className="small muted" style={{ marginBottom: 8 }}>Why: {p.rationale}</div>
      {p.status === "pending" && !p.error && (
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => act("confirm")}>Confirm</button>
          <button disabled={busy} onClick={() => act("reject")}>Reject</button>
        </div>
      )}
      {p.status === "confirmed" && <div className="ok small">✓ Done{p.result?.id ? `: task #${p.result.id} created` : ""}. The dashboard and task list are updated.</div>}
      {p.status === "rejected" && <div className="muted small">Rejected. Nothing changed.</div>}
      {p.error && <div className="err small">{p.error}</div>}
    </div>
  );
}

export default function Chat() {
  const { setChatOpen, snapshot, meta, bump, pending, clearPending } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<string>("");
  const notes = useRef<string[]>([]);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let s = "";
    try { s = localStorage.getItem("cf.session") || ""; const m = localStorage.getItem("cf.msgs"); if (m) setMsgs(JSON.parse(m)); } catch {}
    if (!s) { s = "s" + Math.random().toString(36).slice(2, 10); try { localStorage.setItem("cf.session", s); } catch {} }
    setSession(s);
  }, []);
  useEffect(() => {
    try { localStorage.setItem("cf.msgs", JSON.stringify(msgs.slice(-40))); } catch {}
    body.current?.scrollTo({ top: body.current.scrollHeight, behavior: "smooth" });
  }, [msgs]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || busy || !session) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setBusy(true);
    const prefix = notes.current.length ? `(Since my last message: ${notes.current.join("; ")}.) ` : "";
    notes.current = [];
    try {
      const r = await api("/api/chat", { method: "POST", json: { message: prefix + t, session_id: session, snapshot: snapshot ?? meta?.bounds.max } });
      setMsgs((m) => [...m, { role: "bot", text: r.reply, proposals: r.proposals, tools: r.tool_calls }]);
    } catch (e: any) {
      setMsgs((m) => [...m, { role: "bot", text: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (pending && session) { send(pending); clearPending(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, session]);

  const reset = () => {
    const s = "s" + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem("cf.session", s); localStorage.removeItem("cf.msgs"); } catch {}
    setSession(s);
    setMsgs([]);
  };

  return (
    <aside className="chat" aria-label="AI growth analyst">
      <div className="chat-head">
        <div className="chat-avatar"><IcSpark /></div>
        <div className="chat-title"><b>Growth analyst</b><span>Live data as of {snapshot ?? meta?.bounds.max}</span></div>
        <div className="spacer" />
        <button className="small ghost" onClick={reset} title="Start a new conversation">New chat</button>
        <button className="small ghost" onClick={() => setChatOpen(false)} aria-label="Close" style={{ padding: 6 }}><IcClose width={16} height={16} /></button>
      </div>
      <div className="chat-body" ref={body}>
        {meta && !meta.ai_enabled && (
          <div className="alert change small">The analyst needs a Gemini API key. Add <code>GEMINI_API_KEY</code> to <code>.env.local</code> and restart. See the README.</div>
        )}
        {!msgs.length && (
          <div className="chat-empty">
            <div className="big"><IcSpark /></div>
            <h4>Ask about your growth numbers</h4>
            <div className="muted small">Every answer is computed from the live database with tool calls. Tasks are only created after you confirm.</div>
            <div className="suggest">{SUGGEST.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {m.role === "user" ? <div className="msg user">{m.text}</div> : <div className={"msg bot" + (m.error ? " err" : "")} dangerouslySetInnerHTML={{ __html: md(m.text) }} />}
            {m.tools && m.tools.length > 0 && (
              <details className="trace"><summary>Computed with {m.tools.length} tool call{m.tools.length > 1 ? "s" : ""}: {[...new Set(m.tools.map((t) => t.name))].join(", ")}</summary>
                <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{m.tools.map((t) => `${t.name}(${JSON.stringify(t.args)})`).join("\n")}</pre></details>
            )}
            {m.proposals?.map((p, j) => (
              <ProposalCard key={p.id} p={p} onDone={(np, note) => {
                setMsgs((all) => all.map((mm, k) => (k === i ? { ...mm, proposals: mm.proposals!.map((x, jj) => (jj === j ? np : x)) } : mm)));
                if (note) { notes.current.push(`${note}: ${p.preview?.title ?? p.preview?.campaign ?? p.preview?.task ?? ""}`); bump(); }
              }} />
            ))}
          </div>
        ))}
        {busy && <div className="msg bot muted" aria-live="polite"><span className="typing"><i /><i /><i /></span> <span className="small" style={{ marginLeft: 6 }}>Querying the live data…</span></div>}
      </div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <div className="box">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about campaigns, targets, what-ifs…" rows={1}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} />
          <button className="primary" disabled={busy || !input.trim()} aria-label="Send"><IcSend width={16} height={16} /></button>
        </div>
        <div className="hint">Answers are labelled [Data], [Model] or [Assumption]. Enter to send.</div>
      </form>
    </aside>
  );
}
