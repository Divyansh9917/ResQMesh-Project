"use client";

import Link from "next/link";

function MetricCard({ label, value, subtitle, tone = "default", href = null }) {
  const valueTone =
    tone === "danger"
      ? "text-rose-700"
      : tone === "warn"
        ? "text-amber-700"
        : tone === "success"
          ? "text-emerald-700"
          : "text-slate-900";

  const content = (
    <div
      className={`h-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 transition ${
        href ? "hover:border-slate-300 hover:bg-slate-50/70" : ""
      }`}
    >
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className={`mt-1 font-mono text-xl font-bold tracking-tight ${valueTone}`}>
        {value}
      </p>
      {subtitle && (
        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
          {subtitle}
        </p>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block">
        {content}
      </Link>
    );
  }

  return content;
}

export default function MetricsBar({ metrics }) {
  if (!metrics) {
    return (
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {[
          "Total Jobs",
          "Success Rate",
          "Active Workers",
          "Avg Duration",
          "Queue / PEL",
          "DLQ Depth",
          "Open Incidents",
        ].map((label) => (
          <MetricCard key={label} label={label} value="—" subtitle="Loading..." />
        ))}
      </div>
    );
  }

  const workers = metrics.workers || { total: 0, active: 0, stale: 0, stopped: 0 };
  const successRate =
    metrics.successRatePercent !== null && metrics.successRatePercent !== undefined
      ? `${metrics.successRatePercent}%`
      : "—";
  const avgDuration =
    metrics.avgExecutionMs !== null && metrics.avgExecutionMs !== undefined
      ? `${metrics.avgExecutionMs} ms`
      : "—";

  const dlqDepth = metrics.dlqDepth ?? "—";
  const pel = metrics.streamPendingCount ?? "—";
  const pendingOutbox = metrics.pendingOutbox ?? 0;
  const openIncidents = metrics.openIncidents ?? 0;

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
      <MetricCard
        label="Total Jobs"
        value={metrics.totalJobs ?? 0}
        subtitle={`${metrics.pending ?? 0}P / ${metrics.running ?? 0}R / ${metrics.retrying ?? 0}RT`}
      />
      <MetricCard
        label="Success Rate"
        value={successRate}
        subtitle={`${metrics.completed ?? 0} ok / ${metrics.failed ?? 0} fail`}
        tone={
          metrics.successRatePercent === null
            ? "default"
            : metrics.successRatePercent >= 90
              ? "success"
              : metrics.successRatePercent >= 70
                ? "warn"
                : "danger"
        }
      />
      <MetricCard
        label="Active Workers"
        value={`${workers.active} / ${workers.total}`}
        subtitle={
          workers.stale > 0
            ? `${workers.stale} stale, ${workers.stopped} stopped`
            : `${workers.stopped} stopped`
        }
        tone={workers.stale > 0 ? "danger" : workers.active > 0 ? "success" : "warn"}
        href="/workers"
      />
      <MetricCard
        label="Avg Duration"
        value={avgDuration}
        subtitle="completed attempts"
      />
      <MetricCard
        label="Queue / PEL"
        value={pel}
        subtitle={`outbox: ${pendingOutbox}`}
        tone={pendingOutbox > 0 ? "warn" : "default"}
      />
      <MetricCard
        label="DLQ Depth"
        value={dlqDepth}
        subtitle="resqmesh:jobs:dlq"
        tone={typeof dlqDepth === "number" && dlqDepth > 0 ? "danger" : "default"}
        href="/dlq"
      />
      <MetricCard
        label="Open Incidents"
        value={openIncidents}
        subtitle="click to inspect"
        tone={openIncidents > 0 ? "warn" : "default"}
        href="/incidents"
      />
    </div>
  );
}
