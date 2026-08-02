import { useState } from "react";
import { api, type ChatResponse } from "../lib/api.js";
import { Badge } from "../components/Badge.js";

interface Turn {
  role: "user" | "assistant";
  text: string;
  meta?: ChatResponse;
}

const TIER_TONE = {
  primary: "ok",
  secondary: "warn",
  rule_based: "down",
} as const;

export function ChatPage() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [orderId, setOrderId] = useState("order_demo_1");
  const [amount, setAmount] = useState("25.00");
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [sending, setSending] = useState(false);

  async function send() {
    if (!input.trim() || sending) return;
    const message = input.trim();
    setInput("");
    setTurns((t) => [...t, { role: "user", text: message }]);
    setSending(true);
    try {
      const amountCents = Math.round(parseFloat(amount || "0") * 100);
      const res = await api.sendChat({
        customerRef: "demo-customer",
        conversationId,
        message,
        orderId: orderId || undefined,
        amountCents: Number.isFinite(amountCents) ? amountCents : undefined,
      });
      setConversationId(res.conversationId);
      setTurns((t) => [...t, { role: "assistant", text: res.reply, meta: res }]);
    } catch (err) {
      setTurns((t) => [
        ...t,
        { role: "assistant", text: `Request failed: ${err instanceof Error ? err.message : String(err)}` },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-base-700 bg-base-900 p-3">
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Order ID (optional — needed for a refund to actually trigger)
          <input
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            className="w-40 rounded border border-base-600 bg-base-950 px-2 py-1 font-mono text-sm text-slate-200 outline-none focus:border-signal-info"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Amount (USD)
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-24 rounded border border-base-600 bg-base-950 px-2 py-1 font-mono text-sm text-slate-200 outline-none focus:border-signal-info"
          />
        </label>
        <div className="text-xs text-slate-500">
          Try: <span className="font-mono text-slate-400">"I'd like a refund for my order"</span> · or a hedgy
          message to trigger escalation · or set amount above $200
        </div>
      </div>

      <div className="scrollbar-thin flex-1 space-y-3 overflow-y-auto rounded-lg border border-base-700 bg-base-900 p-4">
        {turns.length === 0 && (
          <p className="text-sm text-slate-500">No messages yet — say hello to the support agent below.</p>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`flex ${t.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                t.role === "user" ? "bg-signal-info/20 text-slate-100" : "bg-base-800 text-slate-200"
              }`}
            >
              <p>{t.text}</p>
              {t.meta && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-base-700 pt-2">
                  <Badge tone={TIER_TONE[t.meta.tier]}>{t.meta.tier}</Badge>
                  <Badge tone="neutral">confidence {t.meta.confidence.toFixed(2)}</Badge>
                  {t.meta.usedFallback && <Badge tone="warn">fallback used</Badge>}
                  {t.meta.escalated && <Badge tone="down">escalated to human</Badge>}
                  {t.meta.refund && (
                    <Badge tone={t.meta.refund.status === "SUCCEEDED" ? "ok" : "down"}>
                      refund {t.meta.refund.status.toLowerCase()}
                    </Badge>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {sending && <p className="text-xs text-slate-500">Routing through the fallback chain…</p>}
      </div>

      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Type a message…"
          className="flex-1 rounded-lg border border-base-600 bg-base-900 px-3 py-2 text-sm text-slate-200 outline-none focus:border-signal-info"
        />
        <button
          onClick={send}
          disabled={sending}
          className="rounded-lg bg-signal-info px-4 py-2 text-sm font-medium text-base-950 transition hover:opacity-90 disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </div>
  );
}
