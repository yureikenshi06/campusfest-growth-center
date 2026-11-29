"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppProvider, useApp } from "./AppContext";
import Chat from "./Chat";

const NAV = [
  ["/", "Dashboard"],
  ["/campaigns", "Campaigns"],
  ["/tasks", "Tasks"],
  ["/plan", "Plan & rules"],
  ["/data", "Data & changes"],
];

function Bar() {
  const path = usePathname();
  const { snapshot, setSnapshot, meta, chatOpen, setChatOpen } = useApp();
  const value = snapshot ?? meta?.bounds.max ?? "";
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">CampusFest Growth Center <span>· attendee growth</span></div>
        <nav className="nav">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "active" : ""}>{label}</Link>
          ))}
        </nav>
        <div className="spacer" />
        <div className="snap">
          <label className="small muted" htmlFor="snap">Data as of</label>
          <input id="snap" type="date" value={value} min={meta?.bounds.min} max={meta?.bounds.max} onChange={(e) => setSnapshot(e.target.value || null)} />
          {snapshot && snapshot !== meta?.bounds.max && <button className="small" onClick={() => setSnapshot(null)}>Latest</button>}
        </div>
        <button className={chatOpen ? "" : "primary"} onClick={() => setChatOpen(!chatOpen)}>{chatOpen ? "Close analyst" : "AI analyst"}</button>
      </div>
    </header>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { chatOpen } = useApp();
  return (
    <div className={chatOpen ? "with-chat" : ""}>
      <Bar />
      <main className="main">{children}</main>
      {chatOpen && <Chat />}
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <Frame>{children}</Frame>
    </AppProvider>
  );
}
