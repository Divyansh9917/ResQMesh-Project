"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchHealth } from "../services/api";
import { getSocket } from "../services/socket";

function HealthPill({ label, state }) {
  const isUp = state === "up";
  const isLoading = state === "loading";

  const pillClass = isLoading
    ? "border-slate-200 bg-slate-100 text-slate-500"
    : isUp
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : "border-rose-200 bg-rose-50 text-rose-700";

  const dotClass = isLoading
    ? "bg-slate-400 animate-pulse"
    : isUp
      ? "bg-emerald-500"
      : "bg-rose-500";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${pillClass}`}
      title={`${label}: ${state}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
      <span>{label}</span>
    </span>
  );
}

export default function Navbar({ refreshKey = 0 }) {
  const pathname = usePathname();
  const [services, setServices] = useState({
    api: "loading",
    mongodb: "loading",
    redis: "loading",
  });
  const [socketConnected, setSocketConnected] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await fetchHealth();
        if (!active) return;
        setServices({
          api: data?.services?.api || "down",
          mongodb: data?.services?.mongodb || "down",
          redis: data?.services?.redis || "down",
        });
      } catch {
        if (!active) return;
        setServices({ api: "down", mongodb: "down", redis: "down" });
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    setSocketConnected(socket.connected);

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  const isJobsActive = pathname === "/" || pathname.startsWith("/jobs");
  const isWorkersActive = pathname.startsWith("/workers");
  const isIncidentsActive = pathname.startsWith("/incidents");
  const isDlqActive = pathname.startsWith("/dlq");

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="group flex flex-col">
            <span className="text-base font-bold tracking-tight text-slate-900 group-hover:text-slate-700">
              ResQMesh
            </span>
            <span className="text-[11px] text-slate-500">
              Distributed Job Scheduler
            </span>
          </Link>

          <nav className="flex items-center gap-1 text-sm">
            <Link
              href="/"
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                isJobsActive
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Jobs
            </Link>
            <Link
              href="/workers"
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                isWorkersActive
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Workers
            </Link>
            <Link
              href="/incidents"
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                isIncidentsActive
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Incidents
            </Link>
            <Link
              href="/dlq"
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                isDlqActive
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              DLQ
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              socketConnected
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
            title={
              socketConnected
                ? "Socket.IO connected"
                : "Socket.IO disconnected (reconnecting)"
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                socketConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
              }`}
            />
            {socketConnected ? "Live" : "Offline"}
          </span>
          <HealthPill label="API" state={services.api} />
          <HealthPill label="MongoDB" state={services.mongodb} />
          <HealthPill label="Redis" state={services.redis} />
        </div>
      </div>
    </header>
  );
}
