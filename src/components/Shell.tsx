"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppProvider, useApp } from "./AppContext";
import Chat from "./Chat";
import { IcCheck, IcDashboard, IcDatabase, IcLogo, IcMegaphone, IcSpark, IcTarget } from "./icons";

const NAV = [
  ["/", "Dashboard", IcDashboard],
  ["/campaigns", "Campaigns", IcMegaphone],
  ["/tasks", "Tasks", IcCheck],
  ["/plan", "Plan & rules", IcTarget],
  ["/data", "Data & changes", IcDatabase],
] as const;

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

function Side() {
  const path = usePathname();
  return (
    <aside className="side">
      <div className="logo">
        <div className="logo-mark"><IcLogo /></div>
        <div><b>CampusFest</b><span>Growth Center</span></div>
      </div>
      <div className="side-label">Workspace</div>
      <nav>
        {NAV.map(([href, label, Icon]) => (
          <Link key={href} href={href} className={isActive(path, href) ? "active" : ""}><Icon />{label}</Link>
        ))}
      </nav>
      <div className="side-foot">
        <strong>CampusFest 2025</strong><br />Bengaluru · 12–13 Apr<br />Built by Prakhar Singh (23B0018)
      </div>
    </aside>
  );
}

function Top() {
  const path = usePathname();
  const { snapshot, setSnapshot, meta, chatOpen, setChatOpen } = useApp();
  const value = snapshot ?? meta?.bounds.max ?? "";
  const current = NAV.find(([href]) => isActive(path, href));
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="mobile-logo"><div className="logo-mark"><IcLogo /></div>Growth Center</div>
        <div className="crumb">Attendee growth / <b>{current?.[1] ?? "Campaign"}</b></div>
        <div className="spacer" />
        <div className="snap">
          <label htmlFor="snap">Data as of</label>
          <input id="snap" type="date" value={value} min={meta?.bounds.min} max={meta?.bounds.max} onChange={(e) => setSnapshot(e.target.value || null)} />
          {snapshot && snapshot !== meta?.bounds.max && <button className="ghost" onClick={() => setSnapshot(null)}>Latest</button>}
        </div>
        <button className={"ai-btn" + (chatOpen ? " on" : "")} onClick={() => setChatOpen(!chatOpen)}><IcSpark />{chatOpen ? "Hide analyst" : "AI analyst"}</button>
      </div>
      <nav className="mobile-nav">
        {NAV.map(([href, label]) => <Link key={href} href={href} className={isActive(path, href) ? "active" : ""}>{label}</Link>)}
      </nav>
    </header>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { chatOpen } = useApp();
  return (
    <div className={"app" + (chatOpen ? " with-chat" : "")}>
      <Side />
      <div className="content">
        <Top />
        <main className="main">{children}</main>
      </div>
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
