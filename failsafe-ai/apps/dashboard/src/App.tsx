import { useState } from "react";
import { ChatPage } from "./pages/ChatPage.js";
import { OpsConsolePage } from "./pages/OpsConsolePage.js";
import { EscalationsPage } from "./pages/EscalationsPage.js";

const TABS = [
  { id: "chat", label: "Chat" },
  { id: "ops", label: "Ops Console" },
  { id: "escalations", label: "Escalations" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function App() {
  const [tab, setTab] = useState<TabId>("chat");

  return (
    <div className="mx-auto flex h-screen max-w-5xl flex-col px-4 py-6">
      <header className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="font-mono text-lg font-semibold text-slate-100">
            FailSafe <span className="text-signal-info">AI</span>
          </h1>
          <p className="text-xs text-slate-500">Autonomous customer support agent — reliability-first</p>
        </div>
        <nav className="flex gap-1 rounded-lg border border-base-700 bg-base-900 p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                tab === t.id ? "bg-signal-info text-base-950" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="min-h-0 flex-1">
        {tab === "chat" && <ChatPage />}
        {tab === "ops" && <OpsConsolePage />}
        {tab === "escalations" && <EscalationsPage />}
      </main>
    </div>
  );
}
