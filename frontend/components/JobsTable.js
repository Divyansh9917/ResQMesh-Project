"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cancelJob, fetchJobs } from "../services/api";
import {
  ALLOWED_JOB_TYPES,
  CANCELLABLE_STATUSES,
  JOB_STATUSES,
  formatShortDateTime,
  shortId,
} from "../services/constants";
import { PriorityBadge, StatusBadge } from "./StatusBadge";

const PAGE_LIMIT = 15;

export default function JobsTable({
  refreshKey = 0,
  silentRefreshKey = 0,
  onTotalChange,
}) {
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [page, setPage] = useState(1);

  const [jobs, setJobs] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  const loadJobs = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const result = await fetchJobs({
          status: statusFilter,
          type: typeFilter,
          priority: priorityFilter,
          page,
          limit: PAGE_LIMIT,
        });
        setJobs(result.jobs);
        setPagination(result.pagination);
        setError(null);
        if (typeof onTotalChange === "function") {
          onTotalChange(result.pagination.total);
        }
      } catch (err) {
        if (!silent) {
          setError(err.message || "Failed to load jobs.");
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [statusFilter, typeFilter, priorityFilter, page, onTotalChange]
  );

  useEffect(() => {
    loadJobs({ silent: false });
  }, [loadJobs, refreshKey]);

  useEffect(() => {
    if (silentRefreshKey === 0) return;
    loadJobs({ silent: true });
  }, [silentRefreshKey, loadJobs]);

  function handleFilterChange(setter, value) {
    setter(value);
    setPage(1);
    setActionError(null);
  }

  function handleClearFilters() {
    setStatusFilter("");
    setTypeFilter("");
    setPriorityFilter("");
    setPage(1);
    setActionError(null);
  }

  async function handleCancelConfirm(jobId) {
    setCancellingId(jobId);
    setActionError(null);
    try {
      await cancelJob(jobId);
      setConfirmCancelId(null);
      await loadJobs({ silent: false });
    } catch (err) {
      setActionError(err.message || "Unable to cancel job.");
      setConfirmCancelId(null);
    } finally {
      setCancellingId(null);
    }
  }

  const totalPages = pagination.totalPages || 1;

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="filter-status"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
            >
              Status
            </label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(e) => handleFilterChange(setStatusFilter, e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              <option value="">All statuses</option>
              {JOB_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-type"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
            >
              Type
            </label>
            <select
              id="filter-type"
              value={typeFilter}
              onChange={(e) => handleFilterChange(setTypeFilter, e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              <option value="">All types</option>
              {ALLOWED_JOB_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-priority"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
            >
              Priority
            </label>
            <select
              id="filter-priority"
              value={priorityFilter}
              onChange={(e) =>
                handleFilterChange(setPriorityFilter, e.target.value)
              }
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              <option value="">All priorities</option>
              {[5, 4, 3, 2, 1].map((p) => (
                <option key={p} value={p}>
                  P{p}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleClearFilters}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Clear
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadJobs({ silent: false })}
          disabled={loading}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {/* Action or Fetch Error Banners */}
      {actionError && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {actionError}
        </div>
      )}

      {error && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="whitespace-nowrap px-3 py-2.5">Job ID</th>
              <th className="whitespace-nowrap px-3 py-2.5">Type</th>
              <th className="whitespace-nowrap px-2.5 py-2.5">Priority</th>
              <th className="whitespace-nowrap px-3 py-2.5">Status</th>
              <th className="whitespace-nowrap px-2.5 py-2.5">Attempts</th>
              <th className="whitespace-nowrap px-3 py-2.5">Worker</th>
              <th className="whitespace-nowrap px-3 py-2.5">Updated At</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && jobs.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-4 py-8 text-center text-sm text-slate-500"
                >
                  Loading jobs...
                </td>
              </tr>
            ) : jobs.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-4 py-8 text-center text-sm text-slate-500"
                >
                  No jobs match the current filters.
                </td>
              </tr>
            ) : (
              jobs.map((job) => {
                const cancellable = CANCELLABLE_STATUSES.includes(job.status);
                const isConfirming = confirmCancelId === job._id;
                const isCancelling = cancellingId === job._id;

                return (
                  <tr key={job._id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono">
                      <Link
                        href={`/jobs/${job._id}`}
                        className="text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                        title={job._id}
                      >
                        {shortId(job._id)}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                      {job.type}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5">
                      <PriorityBadge priority={job.priority} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <StatusBadge status={job.status} />
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-slate-700">
                      {job.attempts ?? 0} / {job.maxAttempts ?? 3}
                    </td>
                    <td
                      className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600"
                      title={job.workerId || ""}
                    >
                      {job.workerId ? job.workerId.replace(/^worker-/, "w-") : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600">
                      {formatShortDateTime(job.updatedAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/jobs/${job._id}`}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          View
                        </Link>
                        {cancellable &&
                          (isConfirming ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isCancelling}
                                onClick={() => handleCancelConfirm(job._id)}
                                className="rounded border border-rose-300 bg-rose-600 px-2 py-1 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                {isCancelling ? "..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                disabled={isCancelling}
                                onClick={() => setConfirmCancelId(null)}
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(job._id)}
                              className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                            >
                              Cancel
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
        <span>
          Showing {jobs.length} of {pagination.total} jobs
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <span className="font-mono text-slate-700">
            Page {pagination.page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
