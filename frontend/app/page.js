"use client";

import { useCallback, useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

function StatusBadge({ label, state }) {
  const isUp = state === "up";
  const isLoading = state === "loading";

  const colorClasses = isLoading
    ? "bg-slate-800 text-slate-300 border-slate-700"
    : isUp
      ? "bg-emerald-950/70 text-emerald-300 border-emerald-700/60"
      : "bg-rose-950/70 text-rose-300 border-rose-700/60";

  const dotClasses = isLoading
    ? "bg-slate-400 animate-pulse"
    : isUp
      ? "bg-emerald-400"
      : "bg-rose-400";

  return (
    <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-4 py-3">
      <span className="text-sm font-medium text-slate-200">{label}</span>
      <span
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${colorClasses}`}
      >
        <span className={`h-2 w-2 rounded-full ${dotClasses}`} />
        {isLoading ? "checking" : state}
      </span>
    </div>
  );
}

export default function HomePage() {
  const [health, setHealth] = useState({
    status: "loading",
    services: { api: "loading", mongodb: "loading", redis: "loading" },
    timestamp: null,
  });
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);

  const fetchHealth = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/health`, { cache: "no-store" });
      const data = await res.json();
      setHealth({
        status: data.status || (res.ok ? "ok" : "degraded"),
        services: {
          api: data.services?.api || "down",
          mongodb: data.services?.mongodb || "down",
          redis: data.services?.redis || "down",
        },
        timestamp: data.timestamp || new Date().toISOString(),
      });
    } catch (err) {
      setError(`Unable to reach ${API_URL}/health`);
      setHealth({
        status: "down",
        services: { api: "down", mongodb: "down", redis: "down" },
        timestamp: new Date().toISOString(),
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
  }, [fetchHealth]);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-xl">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              ResQMesh
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Platform Infrastructure Status
            </p>
          </div>
          <button
            type="button"
            onClick={fetchHealth}
            disabled={checking}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            {checking ? "Checking..." : "Refresh"}
          </button>
        </div>

        <div className="space-y-3">
          <StatusBadge label="API Server" state={health.services.api} />
          <StatusBadge label="MongoDB (rs0)" state={health.services.mongodb} />
          <StatusBadge label="Redis (AOF)" state={health.services.redis} />
        </div>

        {error && (
          <p className="mt-4 rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">
            {error}
          </p>
        )}

        <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-500">
          <span>Endpoint: {API_URL}/health</span>
          {health.timestamp && (
            <span>{new Date(health.timestamp).toLocaleTimeString()}</span>
          )}
        </div>
      </div>
    </main>
  );
}
