"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../../../components/Navbar";
import { StatusBadge } from "../../../components/StatusBadge";
import {
  analyzeIncident,
  fetchIncidentById,
  resolveIncident,
} from "../../../services/api";
import {
  formatAge,
  formatDateTime,
  shortId,
} from "../../../services/constants";

function SeverityBadge({ severity }) {
  const styles =
    severity === "high"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : severity === "medium"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-slate-200 bg-slate-100 text-slate-700";

  return (
    <span
      className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium capitalize ${styles}`}
    >
      {severity || "low"}
    </span>
  );
}

function ConfidenceBadge({ confidence }) {
  const styles =
    confidence === "high"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : confidence === "medium"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-slate-200 bg-slate-100 text-slate-700";

  return (
    <span
      className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold capitalize ${styles}`}
    >
      Confidence: {confidence || "low"}
    </span>
  );
}

export default function IncidentDetailPage() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";

  const [incident, setIncident] = useState(null);
  const [evidence, setEvidence] = useState({
    job: null,
    attempts: [],
    worker: null,
    outboxEvents: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolutionNote, setResolutionNote] = useState("");
  const [actionMessage, setActionMessage] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadIncident = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchIncidentById(id);
      setIncident(data.incident);
      setEvidence(data.evidence);
    } catch (err) {
      setError({
        status: err.status || 0,
        message: err.message || "Failed to load incident.",
      });
      setIncident(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadIncident();
  }, [loadIncident, refreshKey]);

  async function handleAnalyze() {
    if (!incident) return;
    setAnalyzing(true);
    setActionMessage(null);
    try {
      const data = await analyzeIncident(incident.incidentId);
      setIncident(data.incident);
      setEvidence(data.evidence);
      setActionMessage({
        kind: "success",
        text: "Incident analyzed successfully from correlated MongoDB evidence.",
      });
    } catch (err) {
      setActionMessage({
        kind: "error",
        text: err.message || "Copilot analysis failed.",
      });
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleResolve(e) {
    e.preventDefault();
    if (!incident) return;
    setResolving(true);
    setActionMessage(null);
    try {
      const updated = await resolveIncident(incident.incidentId, resolutionNote);
      setIncident(updated);
      setResolutionNote("");
      setActionMessage({
        kind: "success",
        text: "Incident marked as resolved.",
      });
    } catch (err) {
      setActionMessage({
        kind: "error",
        text: err.message || "Unable to resolve incident.",
      });
    } finally {
      setResolving(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar refreshKey={refreshKey} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/incidents"
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            ← Back to Incidents
          </Link>
          <button
            type="button"
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {loading && !incident ? (
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
            Loading incident details...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-6 py-8">
            <h1 className="text-base font-semibold text-rose-900">
              {error.status === 404 ? "Incident Not Found" : "Unable to Load Incident"}
            </h1>
            <p className="mt-1 text-sm text-rose-700">{error.message}</p>
            <Link
              href="/incidents"
              className="mt-4 inline-block rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100"
            >
              Return to Incidents
            </Link>
          </div>
        ) : incident ? (
          <div className="space-y-6">
            {/* Header Card */}
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-3xl">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Incident ID
                  </p>
                  <h1 className="mt-0.5 break-all font-mono text-lg font-bold text-slate-900">
                    {incident.incidentId}
                  </h1>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      {incident.type}
                    </span>
                    <SeverityBadge severity={incident.severity} />
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${
                        incident.status === "open"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          incident.status === "open"
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                      />
                      {incident.status}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-slate-700">
                    {incident.description}
                  </p>
                  <p className="mt-1.5 font-mono text-xs text-slate-500">
                    Created: {formatDateTime(incident.createdAt)}
                    {incident.resolvedAt
                      ? ` • Resolved: ${formatDateTime(incident.resolvedAt)}`
                      : ""}
                  </p>
                  {incident.resolutionNote && (
                    <p className="mt-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                      <span className="font-semibold">Resolution Note:</span>{" "}
                      {incident.resolutionNote}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleAnalyze}
                  className="rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {analyzing
                    ? "Analyzing..."
                    : incident.aiSummary
                      ? "Re-analyze"
                      : "Analyze with Copilot"}
                </button>
              </div>

              {actionMessage && (
                <div
                  className={`mt-4 rounded-md border px-3 py-2 text-xs ${
                    actionMessage.kind === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {actionMessage.text}
                </div>
              )}

              {incident.status === "open" && (
                <form
                  onSubmit={handleResolve}
                  className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4"
                >
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="Optional resolution note..."
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    className="min-w-[240px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={resolving}
                    className="rounded-md border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {resolving ? "Resolving..." : "Mark Resolved"}
                  </button>
                </form>
              )}
            </section>

            {/* AI Incident Copilot Panel */}
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    AI Incident Copilot
                  </h2>
                  <p className="text-xs text-slate-500">
                    Advisory-only root cause analysis grounded in correlated MongoDB evidence.
                  </p>
                </div>
                {incident.aiSummary && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                      {incident.analysisSource === "llm"
                        ? `LLM${incident.analysisModel ? ` (${incident.analysisModel})` : ""}`
                        : "Rule Engine"}
                    </span>
                    <ConfidenceBadge confidence={incident.confidence} />
                  </div>
                )}
              </div>

              {!incident.aiSummary ? (
                <div className="mt-4 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    No Copilot analysis yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Click &ldquo;Analyze with Copilot&rdquo; to inspect correlated job, attempt, worker, and outbox evidence.
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {incident.fallbackUsed && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      External LLM call was unavailable or invalid; deterministic rule-engine fallback was used.
                    </div>
                  )}

                  <div>
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Summary
                    </h3>
                    <p className="mt-1 text-sm text-slate-800">
                      {incident.aiSummary}
                    </p>
                  </div>

                  {incident.rootCause && (
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Probable Root Cause
                      </h3>
                      <p className="mt-1 text-sm text-slate-800">
                        {incident.rootCause}
                      </p>
                    </div>
                  )}

                  {Array.isArray(incident.recommendations) &&
                    incident.recommendations.length > 0 && (
                      <div>
                        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Recommendations
                        </h3>
                        <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm text-slate-800">
                          {incident.recommendations.map((rec, idx) => (
                            <li key={idx}>{rec}</li>
                          ))}
                        </ol>
                      </div>
                    )}

                  {incident.analyzedAt && (
                    <p className="font-mono text-[11px] text-slate-400">
                      Analyzed at: {formatDateTime(incident.analyzedAt)}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Correlated Evidence Section */}
            <div className="space-y-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Correlated Evidence
              </h2>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* Linked Job Card */}
                {evidence.job && (
                  <section className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Linked Job
                      </h3>
                      <Link
                        href={`/jobs/${evidence.job._id}`}
                        className="font-mono text-xs text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                      >
                        {shortId(evidence.job._id)} →
                      </Link>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Type</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {evidence.job.type}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Status</dt>
                        <dd className="mt-0.5">
                          <StatusBadge status={evidence.job.status} />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Attempts</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {evidence.job.attempts ?? 0} / {evidence.job.maxAttempts ?? 3}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">DLQ Reason</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {evidence.job.dlqReason || "—"}
                        </dd>
                      </div>
                      {evidence.job.lastError && (
                        <div className="col-span-2">
                          <dt className="text-slate-500">Last Error</dt>
                          <dd className="mt-0.5 break-words font-mono text-rose-700">
                            {evidence.job.lastError}
                          </dd>
                        </div>
                      )}
                      {evidence.job.dlqStreamId && (
                        <div className="col-span-2">
                          <dt className="text-slate-500">DLQ Stream ID</dt>
                          <dd className="mt-0.5 font-mono text-slate-800">
                            {evidence.job.dlqStreamId}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </section>
                )}

                {/* Linked Worker Card */}
                {evidence.worker && (
                  <section className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Linked Worker
                      </h3>
                      <Link
                        href="/workers"
                        className="text-xs text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                      >
                        Workers →
                      </Link>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                      <div className="col-span-2">
                        <dt className="text-slate-500">Worker ID</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {evidence.worker.workerId}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Status</dt>
                        <dd className="mt-0.5 capitalize font-medium text-slate-900">
                          {evidence.worker.status}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Heartbeat Age</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {formatAge(evidence.worker.heartbeatAgeMs)}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-500">Last Heartbeat</dt>
                        <dd className="mt-0.5 font-mono text-slate-700">
                          {formatDateTime(evidence.worker.lastHeartbeatAt)}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-500">Current Job</dt>
                        <dd className="mt-0.5 font-mono text-slate-700">
                          {evidence.worker.currentJobId ? (
                            <Link
                              href={`/jobs/${evidence.worker.currentJobId}`}
                              className="underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                            >
                              {evidence.worker.currentJobId}
                            </Link>
                          ) : (
                            "Idle"
                          )}
                        </dd>
                      </div>
                    </dl>
                  </section>
                )}
              </div>

              {/* Attempts Timeline Table */}
              {evidence.attempts && evidence.attempts.length > 0 && (
                <section className="rounded-lg border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-4 py-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Attempts Timeline
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="whitespace-nowrap px-4 py-2.5">#</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Worker</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Status</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Duration</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Backoff</th>
                          <th className="px-4 py-2.5">Error</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {evidence.attempts.map((a) => (
                          <tr key={a._id || a.attemptNumber}>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">
                              {a.attemptNumber}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                              {a.workerId || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <StatusBadge status={a.status} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                              {a.durationMs !== null && a.durationMs !== undefined
                                ? `${a.durationMs} ms`
                                : "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                              {a.backoffMs !== null && a.backoffMs !== undefined
                                ? `${a.backoffMs} ms`
                                : "—"}
                            </td>
                            <td className="max-w-md break-words px-4 py-2.5 font-mono text-rose-700">
                              {a.error || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Outbox Events Table */}
              {evidence.outboxEvents && evidence.outboxEvents.length > 0 && (
                <section className="rounded-lg border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-4 py-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Outbox Events
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="whitespace-nowrap px-4 py-2.5">Event Type</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Status</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Stream ID</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Created At</th>
                          <th className="whitespace-nowrap px-4 py-2.5">Published At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {evidence.outboxEvents.map((ev) => (
                          <tr key={ev._id}>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-900">
                              {ev.eventType}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                                {ev.status}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                              {ev.streamId || ev.skippedReason || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                              {formatDateTime(ev.createdAt)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                              {formatDateTime(ev.publishedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {!evidence.job &&
                !evidence.worker &&
                (!evidence.attempts || evidence.attempts.length === 0) &&
                (!evidence.outboxEvents || evidence.outboxEvents.length === 0) && (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-xs text-slate-500">
                    No correlated job, worker, attempt, or outbox records found for this incident.
                  </div>
                )}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
