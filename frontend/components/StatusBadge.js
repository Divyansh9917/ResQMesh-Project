const STATUS_STYLES = {
  pending: "bg-slate-100 text-slate-700 border-slate-300",
  queued: "bg-sky-50 text-sky-700 border-sky-200",
  running: "bg-indigo-50 text-indigo-700 border-indigo-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  retrying: "bg-amber-50 text-amber-800 border-amber-200",
  failed: "bg-rose-50 text-rose-700 border-rose-200",
  cancelled: "bg-zinc-100 text-zinc-600 border-zinc-300",
};

const DOT_STYLES = {
  pending: "bg-slate-400",
  queued: "bg-sky-500",
  running: "bg-indigo-500 animate-pulse",
  completed: "bg-emerald-500",
  retrying: "bg-amber-500",
  failed: "bg-rose-500",
  cancelled: "bg-zinc-400",
};

export function StatusBadge({ status }) {
  const key = status || "pending";
  const badgeStyle =
    STATUS_STYLES[key] || "bg-slate-100 text-slate-700 border-slate-300";
  const dotStyle = DOT_STYLES[key] || "bg-slate-400";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${badgeStyle}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
      {key}
    </span>
  );
}

export function PriorityBadge({ priority }) {
  const p = Number(priority) || 3;
  const styles =
    p >= 5
      ? "bg-rose-50 text-rose-700 border-rose-200 font-semibold"
      : p === 4
        ? "bg-amber-50 text-amber-800 border-amber-200 font-semibold"
        : "bg-slate-100 text-slate-600 border-slate-200 font-medium";

  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-xs ${styles}`}
    >
      P{p}
    </span>
  );
}
