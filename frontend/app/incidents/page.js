"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../../components/Navbar";
import { fetchIncidents } from "../../services/api";
import { formatShortDateTime } from "../../services/constants";

const INCIDENT_TYPES = [
  "worker_failure",
  "job_recovered",
  "job_failed_dlq",
  "job_recovery_exhausted",
];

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

function IncidentStatusBadge({ status }) {
  const isOpen = status === "open";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${
        isOpen
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-emerald-200 bg-emerald-50 text-emerald-700"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isOpen ? "bg-amber-500" : "bg-emerald-500"
        }`}
      />
      {status || "open"}
    </span>
  );
}

function SummaryPill({ label, value, tone = "default" }) {
  const toneClass =
    tone === "warn"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : tone === "success"
        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
        : tone === "info"
          ? "border-sky-200 bg-sky-50 text-sky-800"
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

export default function IncidentsPage() {
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [allIncidents, setAllIncidents] = useState([]);
  const [filtered, setFiltered] = useState({ total: 0, incidents: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allRes, filteredRes] = await Promise.all([
        fetchIncidents({ limit: 200 }),
        statusFilter || typeFilter
          ? fetchIncidents({ status: statusFilter, type: typeFilter, limit: 100 })
          : Promise.resolve(null),
      ]);
      setAllIncidents(allRes.incidents);
      setFiltered(filteredRes || allRes);
    } catch (err) {
      setError(err.message || "Failed to load incidents.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const openCount = allIncidents.filter((i) => i.status === "open").length;
  const resolvedCount = allIncidents.filter((i) => i.status === "resolved").length;
  const analyzedCount = allIncidents.filter((i) => Boolean(i.aiSummary)).length;

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar refreshKey={refreshKey} />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Incidents &amp; AI Copilot
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Evidence-grounded incident analysis, root cause summaries, and resolution tracking.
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
          <SummaryPill label="Total" value={allIncidents.length} />
          <SummaryPill
            label="Open"
            value={openCount}
            tone={openCount > 0 ? "warn" : "default"}
          />
          <SummaryPill
            label="Resolved"
            value={resolvedCount}
            tone={resolvedCount > 0 ? "success" : "default"}
          />
          <SummaryPill
            label="Analyzed"
            value={analyzedCount}
            tone={analyzedCount > 0 ? "info" : "default"}
          />
        </div>

        {error && (
          <div className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label
                  htmlFor="inc-status"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
                >
                  Status
                </label>
                <select
                  id="inc-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                >
                  <option value="">All</option>
                  <option value="open">Open</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="inc-type"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
                >
                  Type
                </label>
                <select
                  id="inc-type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                >
                  <option value="">All types</option>
                  {INCIDENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {(statusFilter || typeFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("");
                    setTypeFilter("");
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear
                </button>
              )}
            </div>

            <span className="font-mono text-xs text-slate-500">
              {filtered.incidents.length} of {filtered.total}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="whitespace-nowrap px-4 py-2.5">Incident ID</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Type</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Severity</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Status</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Copilot</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Created At</th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && filtered.incidents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Loading incidents...
                    </td>
                  </tr>
                ) : filtered.incidents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No incidents match the current filters.
                    </td>
                  </tr>
                ) : (
                  filtered.incidents.map((inc) => (
                    <tr
                      key={inc.incidentId || inc._id}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono">
                        <Link
                          href={`/incidents/${inc.incidentId}`}
                          className="text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                        >
                          {inc.incidentId}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                        {inc.type}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <SeverityBadge severity={inc.severity} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <IncidentStatusBadge status={inc.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {inc.aiSummary ? (
                          <span className="inline-flex rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                            Analyzed
                          </span>
                        ) : (
                          <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="max-w-md break-words px-4 py-2.5 text-slate-700">
                        {inc.description}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600">
                        {formatShortDateTime(inc.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <Link
                          href={`/incidents/${inc.incidentId}`}
                          className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
