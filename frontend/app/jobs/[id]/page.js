"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../../../components/Navbar";
import { PriorityBadge, StatusBadge } from "../../../components/StatusBadge";
import {
  cancelJob,
  fetchJobAttempts,
  fetchJobById,
  replayJob,
} from "../../../services/api";
import {
  CANCELLABLE_STATUSES,
  formatDateTime,
  formatDuration,
  shortId,
} from "../../../services/constants";

function MetadataItem({ label, value, mono = false }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2.5">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd
        className={`mt-1 break-all text-xs text-slate-900 ${
          mono ? "font-mono" : "font-medium"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export default function JobDetailPage() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";

  const [job, setJob] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [replaySuccess, setReplaySuccess] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [showReplayOverride, setShowReplayOverride] = useState(false);
  const [overridePayloadText, setOverridePayloadText] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const loadJob = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    setActionError(null);
    try {
      const [jobData, attemptsData] = await Promise.all([
        fetchJobById(id),
        fetchJobAttempts(id),
      ]);
      setJob(jobData);
      setAttempts(attemptsData);
      if (jobData) {
        setOverridePayloadText(JSON.stringify(jobData.payload ?? {}, null, 2));
      }
    } catch (err) {
      setError({
        status: err.status || 0,
        message: err.message || "Failed to load job details.",
      });
      setJob(null);
      setAttempts([]);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadJob();
  }, [loadJob, refreshKey]);

  async function handleCancel() {
    if (!job) return;
    setCancelling(true);
    setActionError(null);
    try {
      await cancelJob(job._id);
      await loadJob();
    } catch (err) {
      setActionError(err.message || "Failed to cancel job.");
    } finally {
      setCancelling(false);
    }
  }

  async function handleReplay() {
    if (!job) return;
    setActionError(null);
    setReplaySuccess(null);

    const overrides = {};
    if (showReplayOverride) {
      let parsed;
      try {
        parsed = JSON.parse(overridePayloadText);
      } catch {
        setActionError("Override payload must be valid JSON.");
        return;
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        setActionError("Override payload must be a plain JSON object.");
        return;
      }
      overrides.payload = parsed;
    }

    setReplaying(true);
    try {
      const res = await replayJob(job._id, overrides);
      setReplaySuccess(res.job);
      setShowReplayOverride(false);
      await loadJob();
    } catch (err) {
      setActionError(err.message || "Failed to replay job.");
    } finally {
      setReplaying(false);
    }
  }

  const cancellable = job && CANCELLABLE_STATUSES.includes(job.status);
  const replayable = job && job.status === "failed";
  const hasFailureInfo =
    job && (job.lastError || job.dlqReason || job.dlqStreamId);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar refreshKey={refreshKey} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            ← Back to Jobs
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

        {loading && !job ? (
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
            Loading job details...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-6 py-8">
            <h1 className="text-base font-semibold text-rose-900">
              {error.status === 400
                ? "Invalid Job ID"
                : error.status === 404
                  ? "Job Not Found"
                  : "Unable to Load Job"}
            </h1>
            <p className="mt-1 text-sm text-rose-700">{error.message}</p>
            <Link
              href="/"
              className="mt-4 inline-block rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100"
            >
              Return to Jobs
            </Link>
          </div>
        ) : job ? (
          <div className="space-y-6">
            {/* Header Card */}
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Job ID
                  </p>
                  <h1 className="mt-0.5 break-all font-mono text-lg font-bold text-slate-900">
                    {job._id}
                  </h1>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      {job.type}
                    </span>
                    <StatusBadge status={job.status} />
                    <PriorityBadge priority={job.priority} />
                  </div>

                  {(job.replayedFromJobId || job.lastReplayedJobId) && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      {job.replayedFromJobId && (
                        <span>
                          Replayed from{" "}
                          <Link
                            href={`/jobs/${job.replayedFromJobId}`}
                            className="font-mono text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                          >
                            {shortId(job.replayedFromJobId)}
                          </Link>
                        </span>
                      )}
                      {job.lastReplayedJobId && (
                        <span>
                          Last replayed as{" "}
                          <Link
                            href={`/jobs/${job.lastReplayedJobId}`}
                            className="font-mono text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                          >
                            {shortId(job.lastReplayedJobId)}
                          </Link>
                          {job.replayCount
                            ? ` (${job.replayCount} time${job.replayCount === 1 ? "" : "s"})`
                            : ""}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {cancellable && (
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={handleCancel}
                      className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      {cancelling ? "Cancelling..." : "Cancel Job"}
                    </button>
                  )}
                  {replayable && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowReplayOverride((prev) => !prev)}
                        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {showReplayOverride ? "Hide Override" : "Edit Payload & Replay"}
                      </button>
                      <button
                        type="button"
                        disabled={replaying}
                        onClick={handleReplay}
                        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {replaying ? "Replaying..." : "Replay Job"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {showReplayOverride && replayable && (
                <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3">
                  <label
                    htmlFor="override-payload"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Payload Override (JSON) — applied to the new replayed job only
                  </label>
                  <textarea
                    id="override-payload"
                    rows={5}
                    value={overridePayloadText}
                    onChange={(e) => setOverridePayloadText(e.target.value)}
                    spellCheck={false}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                  />
                </div>
              )}

              {replaySuccess && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <span className="font-medium break-all">
                    Created replayed job: {replaySuccess._id}
                  </span>
                  <Link
                    href={`/jobs/${replaySuccess._id}`}
                    className="font-semibold underline whitespace-nowrap"
                  >
                    Open replayed job →
                  </Link>
                </div>
              )}

              {actionError && (
                <div className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {actionError}
                </div>
              )}

              <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <MetadataItem
                  label="Attempts"
                  value={`${job.attempts ?? 0} / ${job.maxAttempts ?? 3}`}
                  mono
                />
                <MetadataItem
                  label="Worker ID"
                  value={job.workerId || "—"}
                  mono
                />
                <MetadataItem
                  label="Idempotency Key"
                  value={job.idempotencyKey || "None"}
                  mono
                />
                <MetadataItem
                  label="Created At"
                  value={formatDateTime(job.createdAt)}
                  mono
                />
                <MetadataItem
                  label="Scheduled At"
                  value={formatDateTime(job.scheduledAt)}
                  mono
                />
                <MetadataItem
                  label="Queued At"
                  value={formatDateTime(job.queuedAt)}
                  mono
                />
                <MetadataItem
                  label="Next Retry At"
                  value={formatDateTime(job.nextRetryAt)}
                  mono
                />
                <MetadataItem
                  label="Last Backoff"
                  value={formatDuration(job.lastBackoffMs)}
                  mono
                />
                <MetadataItem
                  label="Updated At"
                  value={formatDateTime(job.updatedAt)}
                  mono
                />
              </dl>
            </section>

            {/* Failure / DLQ Alert */}
            {hasFailureInfo && (
              <section
                className={`rounded-lg border p-4 ${
                  job.dlqReason || job.dlqStreamId
                    ? "border-rose-200 bg-rose-50 text-rose-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
              >
                <h2 className="text-xs font-semibold uppercase tracking-wide">
                  {job.dlqReason || job.dlqStreamId
                    ? "Failure & Dead Letter Queue Details"
                    : "Last Failure Details"}
                </h2>
                <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  {job.lastError && (
                    <div className="sm:col-span-2">
                      <dt className="font-medium opacity-75">Last Error</dt>
                      <dd className="mt-0.5 font-mono break-words">
                        {job.lastError}
                      </dd>
                    </div>
                  )}
                  {job.dlqReason && (
                    <div>
                      <dt className="font-medium opacity-75">DLQ Reason</dt>
                      <dd className="mt-0.5 font-mono">{job.dlqReason}</dd>
                    </div>
                  )}
                  {job.dlqStreamId && (
                    <div>
                      <dt className="font-medium opacity-75">DLQ Stream ID</dt>
                      <dd className="mt-0.5 font-mono">{job.dlqStreamId}</dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            {/* JSON Panels */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Payload
                </h2>
                <pre className="max-h-80 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                  {JSON.stringify(job.payload ?? {}, null, 2)}
                </pre>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Result
                </h2>
                {job.result !== null && job.result !== undefined ? (
                  <pre className="max-h-80 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                    {JSON.stringify(job.result, null, 2)}
                  </pre>
                ) : (
                  <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">
                    No result yet
                  </div>
                )}
              </div>
            </section>

            {/* Execution Attempts History */}
            <section className="rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Execution Attempts History
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="whitespace-nowrap px-4 py-2.5">Attempt #</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Worker</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Status</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Started At</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Duration (ms)</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Backoff (ms)</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Retry At</th>
                      <th className="px-4 py-2.5">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attempts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="px-4 py-6 text-center text-slate-500"
                        >
                          No execution attempts recorded yet.
                        </td>
                      </tr>
                    ) : (
                      attempts.map((attempt) => (
                        <tr key={attempt._id || attempt.attemptNumber}>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {attempt.attemptNumber}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                            {attempt.workerId || "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <StatusBadge status={attempt.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                            {formatDateTime(attempt.startedAt)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                            {attempt.durationMs ?? "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                            {attempt.backoffMs ?? "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                            {formatDateTime(attempt.retryScheduledAt)}
                          </td>
                          <td className="max-w-xs break-words px-4 py-2.5 font-mono text-rose-700">
                            {attempt.error || "—"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
