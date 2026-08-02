import { useEffect, useState, useCallback } from "react";
import { api, type ChaosStatus } from "../lib/api.js";
import { StatusDot } from "../components/StatusDot.js";

function parseMetric(raw: string, name: string): { label: string; value: number }[] {
  const lines = raw.split("\n").filter((l) => l.startsWith(name + "{") || l.startsWith(name + " "));
  return lines.map((line) => {
    const match = line.match(/\{(.+)\}\s+([\d.]+)/) ?? line.match(/^\S+\s+([\d.]+)/);
    if (!match) return { label: "total", value: 0 };
    if (match.length === 3) return { label: match[1]!, value: parseFloat(match[2]!) };
    return { label: "total", value: parseFloat(match[1]!) };
  });
}

export function OpsConsolePage() {
  const [status, setStatus] = useState<ChaosStatus>({ primary: false, secondary: false, stripe: false });
  const [metrics, setMetrics] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [chaos, raw] = await Promise.all([api.chaosStatus(), api.rawMetrics()]);
    setStatus(chaos.status);
    setMetrics(raw);
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 2500);
    return () => clearInterval(id);
  }, [refresh]);

  async function toggle(target: "primary" | "secondary" | "stripe", down: boolean) {
    setBusy(target);
    try {
      if (down) await api.forceChaos(target);
      else await api.clearChaos(target);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const modelCalls = parseMetric(metrics, "failsafe_model_calls_total");
  const escalations = parseMetric(metrics, "failsafe_escalations_total");
  const refunds = parseMetric(metrics, "failsafe_refunds_total");

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-base-700 bg-base-900 p-4">
        <h2 className="mb-3 font-mono text-sm font-semibold text-slate-300">Dependency chaos controls</h2>
        <p className="mb-4 text-xs text-slate-500">
          Force a dependency down, then send a chat message on the Chat tab — watch the tier badge change as it
          falls back. Clear it to watch recovery.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(["primary", "secondary", "stripe"] as const).map((target) => (
            <div key={target} className="flex items-center justify-between rounded-lg border border-base-700 bg-base-950 p-3">
              <StatusDot down={status[target]} label={target} />
              <button
                disabled={busy === target}
                onClick={() => toggle(target, !status[target])}
                className={`rounded px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  status[target]
                    ? "bg-signal-ok/15 text-signal-ok hover:bg-signal-ok/25"
                    : "bg-signal-down/15 text-signal-down hover:bg-signal-down/25"
                }`}
              >
                {status[target] ? "Clear" : "Force down"}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard title="Model calls by tier" rows={modelCalls} />
        <MetricCard title="Escalations by reason" rows={escalations} />
        <MetricCard title="Refunds by outcome" rows={refunds} />
      </div>

      <details className="rounded-lg border border-base-700 bg-base-900 p-4">
        <summary className="cursor-pointer font-mono text-sm text-slate-400">Raw Prometheus metrics</summary>
        <pre className="scrollbar-thin mt-3 max-h-64 overflow-auto whitespace-pre-wrap text-xs text-slate-500">
          {metrics || "loading…"}
        </pre>
      </details>
    </div>
  );
}

function MetricCard({ title, rows }: { title: string; rows: { label: string; value: number }[] }) {
  return (
    <div className="rounded-lg border border-base-700 bg-base-900 p-4">
      <h3 className="mb-2 font-mono text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-600">No data yet</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center justify-between text-sm">
              <span className="font-mono text-slate-400">{r.label}</span>
              <span className="font-mono font-semibold text-slate-200">{r.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
