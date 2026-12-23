"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../../components/Navbar";
import { fetchIncidents, fetchWorkers } from "../../services/api";
import { getSocket } from "../../services/socket";
import { formatAge, formatDateTime, shortId } from "../../services/constants";

function WorkerStatusBadge({ status }) {
  const styles =
    status === "active"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "stale"
        ? "border-rose-200 bg-rose-50 text-rose-700"
        : "border-slate-300 bg-slate-100 text-slate-600";

  const dot =
    status === "active"
      ? "bg-emerald-500 animate-pulse"
      : status === "stale"
        ? "bg-rose-500"
        : "bg-slate-400";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${styles}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {status}
    </span>
  );
}

function SeverityBadge({ severity }) {
  const styles =
    severity === "high"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : severity === "medium"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-slate-200 bg-slate-100 text-slate-700";

  return (
    <span
      className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium capitalize ${styles}`}
    >
      {severity || "low"}
    </span>
  );
}

function SummaryPill({ label, value, tone = "default" }) {
  const toneClass =
    tone === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : tone === "danger"
        ? "border-rose-200 bg-rose-50 text-rose-800"
        : "border-slate-200 bg-white text-slate-800";

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs ${toneClass}`}
    >
      <span className="font-medium opacity-75">{label}</span>
      <span className="font-mono font-bold">{value}</span>
    </div>
  );
}

export default function WorkersPage() {
  const [workerData, setWorkerData] = useState({
    summary: { total: 0, active: 0, stale: 0, stopped: 0 },
    workers: [],
  });
  const [incidentData, setIncidentData] = useState({
    total: 0,
    incidents: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showStopped, setShowStopped] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [workersRes, incidentsRes] = await Promise.all([
        fetchWorkers(),
        fetchIncidents({ limit: 15 }),
      ]);
      setWorkerData(workersRes);
      setIncidentData(incidentsRes);
    } catch (err) {
      setError(err.message || "Failed to load workers and incidents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const onWorkersUpdate = (payload) => {
      if (payload && payload.summary && Array.isArray(payload.workers)) {
        setWorkerData(payload);
      }
    };

    socket.on("workers:update", onWorkersUpdate);
    return () => {
      socket.off("workers:update", onWorkersUpdate);
    };
  }, []);

  const { summary, workers } = workerData;
  const visibleWorkers = showStopped
    ? workers
    : workers.filter((w) => w.status !== "stopped");

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar refreshKey={refreshKey} />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Workers &amp; Incidents
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Live worker heartbeats, active job ownership, and self-healing incident history.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2.5">
          <SummaryPill label="Total" value={summary.total} />
          <SummaryPill
            label="Active"
            value={summary.active}
            tone={summary.active > 0 ? "success" : "default"}
          />
          <SummaryPill
            label="Stale"
            value={summary.stale}
            tone={summary.stale > 0 ? "danger" : "default"}
          />
          <SummaryPill label="Stopped" value={summary.stopped} />
        </div>

        {error && (
          <div className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-6">
          {/* Workers Table */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Registered Workers
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowStopped((prev) => !prev)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {showStopped
                    ? `Hide Stopped (${summary.stopped})`
                    : `Show Stopped (${summary.stopped})`}
                </button>
                <span className="font-mono text-xs text-slate-500">
                  {visibleWorkers.length} shown
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="whitespace-nowrap px-4 py-2.5">Worker ID</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Status</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Current Job</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Heartbeat Age</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Last Heartbeat</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Started At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && visibleWorkers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Loading workers...
                      </td>
                    </tr>
                  ) : visibleWorkers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        {showStopped
                          ? "No workers registered yet."
                          : "No active or stale workers right now. Toggle 'Show Stopped' to view history."}
                      </td>
                    </tr>
                  ) : (
                    visibleWorkers.map((w) => (
                      <tr key={w.workerId} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-slate-900">
                          {w.workerId}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <WorkerStatusBadge status={w.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono">
                          {w.currentJobId ? (
                            <Link
                              href={`/jobs/${w.currentJobId}`}
                              className="text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                              title={w.currentJobId}
                            >
                              {shortId(w.currentJobId)}
                            </Link>
                          ) : (
                            <span className="text-slate-400">Idle</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                          {formatAge(w.heartbeatAgeMs)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {formatDateTime(w.lastHeartbeatAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {formatDateTime(w.startedAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Recent Incidents Table */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Recent Incidents
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {incidentData.incidents.length} of {incidentData.total}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="whitespace-nowrap px-4 py-2.5">Incident ID</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Type</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Severity</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Description</th>
                    <th className="whitespace-nowrap px-4 py-2.5">Created At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && incidentData.incidents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Loading incidents...
                      </td>
                    </tr>
                  ) : incidentData.incidents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No incidents recorded.
                      </td>
                    </tr>
                  ) : (
                    incidentData.incidents.map((inc) => (
                      <tr key={inc.incidentId || inc._id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-900">
                          {inc.incidentId}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                          {inc.type}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <SeverityBadge severity={inc.severity} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                            {inc.status}
                          </span>
                        </td>
                        <td className="max-w-md break-words px-4 py-2.5 text-slate-700">
                          {inc.description}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {formatDateTime(inc.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
