interface BadgeProps {
  tone: "ok" | "warn" | "down" | "info" | "neutral";
  children: React.ReactNode;
}

const TONE_CLASSES: Record<BadgeProps["tone"], string> = {
  ok: "bg-signal-ok/15 text-signal-ok border-signal-ok/30",
  warn: "bg-signal-warn/15 text-signal-warn border-signal-warn/30",
  down: "bg-signal-down/15 text-signal-down border-signal-down/30",
  info: "bg-signal-info/15 text-signal-info border-signal-info/30",
  neutral: "bg-base-700 text-slate-300 border-base-600",
};

export function Badge({ tone, children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium font-mono ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
