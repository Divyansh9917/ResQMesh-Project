"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Navbar from "../components/Navbar";
import MetricsBar from "../components/MetricsBar";
import JobSubmitForm from "../components/JobSubmitForm";
import JobsTable from "../components/JobsTable";
import { fetchMetrics } from "../services/api";
import { getSocket } from "../services/socket";
import { shortId } from "../services/constants";

export default function DashboardPage() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [silentRefreshKey, setSilentRefreshKey] = useState(0);
  const [showSubmitForm, setShowSubmitForm] = useState(true);
  const [totalJobs, setTotalJobs] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [lastEvent, setLastEvent] = useState(null);
  const debounceTimerRef = useRef(null);

  function handleRefreshAll() {
    setRefreshKey((k) => k + 1);
  }

  useEffect(() => {
    let active = true;
    fetchMetrics()
      .then((data) => {
        if (active && data) setMetrics(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    function triggerSilentRefresh() {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        setSilentRefreshKey((k) => k + 1);
      }, 250);
    }

    const onMetricsUpdate = (data) => {
      if (data) setMetrics(data);
    };

    const onJobsRefresh = () => {
      triggerSilentRefresh();
    };

    const onJobEvent = (event) => {
      if (event && event.eventType === "JOB_CREATED") {
        setLastEvent(event);
      }
      triggerSilentRefresh();
    };

    socket.on("metrics:update", onMetricsUpdate);
    socket.on("jobs:refresh", onJobsRefresh);
    socket.on("job:event", onJobEvent);

    return () => {
      socket.off("metrics:update", onMetricsUpdate);
      socket.off("jobs:refresh", onJobsRefresh);
      socket.off("job:event", onJobEvent);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar refreshKey={refreshKey} />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Jobs
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              {totalJobs === null
                ? "Submit jobs, filter queues, and monitor live execution."
                : `${totalJobs} job${totalJobs === 1 ? "" : "s"} matching current filter.`}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {lastEvent && lastEvent.jobId && (
              <span className="hidden items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>JOB_CREATED:</span>
                <Link
                  href={`/jobs/${lastEvent.jobId}`}
                  className="font-mono text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                >
                  {shortId(lastEvent.jobId)}
                </Link>
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowSubmitForm((prev) => !prev)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              {showSubmitForm ? "Hide Submit Form" : "New Job"}
            </button>
            <button
              type="button"
              onClick={handleRefreshAll}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Refresh All
            </button>
          </div>
        </div>

        <MetricsBar metrics={metrics} />

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <section
            className={`xl:col-span-3 ${showSubmitForm ? "block" : "hidden lg:block"}`}
          >
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="mb-4 border-b border-slate-100 pb-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Submit New Job
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Persisted transactionally via MongoDB outbox.
                </p>
              </div>
              <JobSubmitForm onJobCreated={handleRefreshAll} />
            </div>
          </section>

          <section className="xl:col-span-9">
            <JobsTable
              refreshKey={refreshKey}
              silentRefreshKey={silentRefreshKey}
              onTotalChange={setTotalJobs}
            />
          </section>
        </div>
      </main>
    </div>
  );
}
