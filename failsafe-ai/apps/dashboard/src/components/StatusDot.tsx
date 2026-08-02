interface DotProps {
  down: boolean;
  label: string;
}

export function StatusDot({ down, label }: DotProps) {
  return (
    <div className="flex items-center gap-2">
      <span className="relative flex h-2.5 w-2.5">
        {!down && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-signal-ok opacity-60" />
        )}
        <span
          className={`relative inline-flex h-2.5 w-2.5 rounded-full ${down ? "bg-signal-down" : "bg-signal-ok"}`}
        />
      </span>
      <span className="text-sm font-mono text-slate-300">{label}</span>
      <span className={`text-xs font-mono ${down ? "text-signal-down" : "text-signal-ok"}`}>
        {down ? "DOWN" : "UP"}
      </span>
    </div>
  );
}
