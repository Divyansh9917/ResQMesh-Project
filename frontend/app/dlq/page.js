"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../../components/Navbar";
import { StatusBadge } from "../../components/StatusBadge";
import { fetchDlq, replayJob } from "../../services/api";
import { formatDateTime, shortId } from "../../services/constants";

export default function DlqPage() {
  const [dlq, setDlq] = useState({
    streamCount: 0,
    entries: [],
    failedJobs: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [replayingId, setReplayingId] = useState(null);
  const [replayFeedback, setReplayFeedback] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadDlq = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDlq(50);
      setDlq(data);
    } catch (err) {
      setError(err.message || "Failed to load Dead Letter Queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDlq();
  }, [loadDlq, refreshKey]);

  async function handleReplay(jobId) {
    if (!jobId) return;
    setReplayingId(jobId);
    setReplayFeedback(null);
    try {
      const res = await replayJob(jobId);
      setReplayFeedback({
        kind: "success",
        message: `Replayed job ${shortId(jobId)} as new job ${res.job?._id}`,
        newJobId: res.job?._id || null,
      });
      await loadDlq();
    } catch (err) {
      setReplayFeedback({
        kind: "error",
        message: err.message || "Failed to replay job.",
        newJobId: null,
      });
    } finally {
      setReplayingId(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar refreshKey={refreshKey} />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Dead Letter Queue
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Redis stream <span className="font-mono text-xs">resqmesh:jobs:dlq</span>{" "}
              count:{" "}
              <span className="font-mono font-semibold text-slate-900">
                {dlq.streamCount}
              </span>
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

        {replayFeedback && (
          <div
            className={`mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-xs ${
              replayFeedback.kind === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            <span className="font-medium break-all">{replayFeedback.message}</span>
            {replayFeedback.newJobId && (
              <Link
                href={`/jobs/${replayFeedback.newJobId}`}
                className="font-semibold underline whitespace-nowrap"
              >
                Inspect replayed job →
              </Link>
            )}
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-6">
          {/* Redis DLQ Stream Entries */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Redis DLQ Stream Entries
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {dlq.entries.length} shown
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="whitespace-nowrap px-4 py-2.5">Stream ID</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Job ID</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Type</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Attempts</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Reason</th>
                    <th className="px-3 py-2.5">Error</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Worker</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Failed At</th>
                    <th className="whitespace-nowrap px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && dlq.entries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Loading DLQ stream entries...
                      </td>
                    </tr>
                  ) : dlq.entries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No entries in resqmesh:jobs:dlq.
                      </td>
                    </tr>
                  ) : (
                    dlq.entries.map((entry) => (
                      <tr key={entry.streamId} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {entry.streamId}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono">
                          {entry.jobId ? (
                            <Link
                              href={`/jobs/${entry.jobId}`}
                              className="text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                              title={entry.jobId}
                            >
                              {shortId(entry.jobId)}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                          {entry.type || "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                          {entry.attempts ?? "—"} / {entry.maxAttempts ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span className="inline-flex rounded border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[11px] text-rose-700">
                            {entry.reason || "—"}
                          </span>
                        </td>
                        <td className="max-w-xs break-words px-3 py-2.5 font-mono text-rose-700">
                          {entry.error || "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600">
                          {entry.workerId || "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600">
                          {formatDateTime(entry.failedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {entry.jobId && (
                            <button
                              type="button"
                              disabled={replayingId === entry.jobId}
                              onClick={() => handleReplay(entry.jobId)}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                            >
                              {replayingId === entry.jobId ? "Replaying..." : "Replay"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Failed Jobs (MongoDB) */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Failed Jobs (MongoDB)
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {dlq.failedJobs.length} shown
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="whitespace-nowrap px-4 py-2.5">Job ID</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Type</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Status</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Attempts</th>
                    <th className="whitespace-nowrap px-3 py-2.5">DLQ Reason</th>
                    <th className="px-3 py-2.5">Last Error</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Updated At</th>
                    <th className="whitespace-nowrap px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && dlq.failedJobs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Loading failed jobs...
                      </td>
                    </tr>
                  ) : dlq.failedJobs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No failed jobs found in MongoDB.
                      </td>
                    </tr>
                  ) : (
                    dlq.failedJobs.map((job) => (
                      <tr key={job._id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/jobs/${job._id}`}
                              className="text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                              title={job._id}
                            >
                              {shortId(job._id)}
                            </Link>
                            {job.replayCount > 0 && job.lastReplayedJobId && (
                              <Link
                                href={`/jobs/${job.lastReplayedJobId}`}
                                className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 hover:bg-sky-100"
                                title={`Last replayed as ${job.lastReplayedJobId}`}
                              >
                                Replayed x{job.replayCount}
                              </Link>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                          {job.type}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <StatusBadge status={job.status} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                          {job.attempts ?? 0} / {job.maxAttempts ?? 3}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                          {job.dlqReason || "—"}
                        </td>
                        <td className="max-w-xs break-words px-3 py-2.5 font-mono text-rose-700">
                          {job.lastError || "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600">
                          {formatDateTime(job.updatedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={replayingId === job._id}
                            onClick={() => handleReplay(job._id)}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                          >
                            {replayingId === job._id ? "Replaying..." : "Replay"}
                          </button>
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
