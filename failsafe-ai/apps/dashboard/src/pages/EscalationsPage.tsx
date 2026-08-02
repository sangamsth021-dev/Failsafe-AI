import { useEffect, useState, useCallback } from "react";
import { api, type EscalationTicket, type DeadLetterJob } from "../lib/api.js";
import { Badge } from "../components/Badge.js";

const PRIORITY_TONE = { HIGH: "down", NORMAL: "warn", LOW: "neutral" } as const;

export function EscalationsPage() {
  const [tickets, setTickets] = useState<EscalationTicket[]>([]);
  const [deadLetter, setDeadLetter] = useState<DeadLetterJob[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const [t, d] = await Promise.all([api.listEscalations(), api.listDeadLetter()]);
    setTickets(t);
    setDeadLetter(d);
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 4000);
    return () => clearInterval(id);
  }, [refresh]);

  async function resolve(id: string) {
    await api.resolveEscalation(id, "demo-agent");
    await refresh();
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-base-700 bg-base-900 p-4">
        <h2 className="mb-3 font-mono text-sm font-semibold text-slate-300">Open escalations ({tickets.length})</h2>
        {loading ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : tickets.length === 0 ? (
          <p className="text-sm text-slate-600">No open escalations right now.</p>
        ) : (
          <ul className="space-y-2">
            {tickets.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3 rounded-lg border border-base-700 bg-base-950 p-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
                    <span className="font-mono text-xs text-slate-600">{t.id}</span>
                  </div>
                  <p className="text-sm text-slate-300">{t.reason}</p>
                  <p className="text-xs text-slate-600">{new Date(t.createdAt).toLocaleString()}</p>
                </div>
                <button
                  onClick={() => resolve(t.id)}
                  className="shrink-0 rounded bg-signal-ok/15 px-3 py-1.5 text-xs font-medium text-signal-ok transition hover:bg-signal-ok/25"
                >
                  Resolve
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border border-base-700 bg-base-900 p-4">
        <h2 className="mb-3 font-mono text-sm font-semibold text-slate-300">
          Dead-letter queue ({deadLetter.filter((j) => !j.resolvedAt).length} unresolved)
        </h2>
        <p className="mb-3 text-xs text-slate-500">
          Jobs that failed every retry, every fallback, and the circuit check. The worker retries these
          automatically using their original idempotency key — nothing here just vanishes.
        </p>
        {deadLetter.length === 0 ? (
          <p className="text-sm text-slate-600">Empty — nothing has landed here.</p>
        ) : (
          <ul className="space-y-2">
            {deadLetter.map((j) => (
              <li key={j.id} className="flex items-center justify-between rounded-lg border border-base-700 bg-base-950 p-3 text-sm">
                <div>
                  <span className="font-mono text-slate-300">{j.jobType}</span>
                  <span className="ml-2 text-xs text-slate-600">{j.failureReason}</span>
                </div>
                <Badge tone={j.resolvedAt ? "ok" : "warn"}>{j.resolvedAt ? "resolved" : `retried ${j.retryCount}x`}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
