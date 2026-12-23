export const ALLOWED_JOB_TYPES = [
  "report_generation",
  "email_send",
  "notification_send",
  "data_sync",
  "file_processing",
  "simulated_failure",
];

export const JOB_STATUSES = [
  "pending",
  "queued",
  "running",
  "completed",
  "retrying",
  "failed",
  "cancelled",
];

export const CANCELLABLE_STATUSES = ["pending", "queued", "retrying"];

export const DEFAULT_PAYLOADS = {
  report_generation: { reportId: "RPT-201", format: "pdf" },
  email_send: { to: "dev@resqmesh.local", subject: "Hello from ResQMesh" },
  notification_send: { channel: "push", message: "System notification check" },
  data_sync: { source: "crm-primary", recordCount: 250 },
  file_processing: { fileName: "batch-export.csv" },
  simulated_failure: { errorMessage: "Transient error test", failUntilAttempt: 2 },
};

export function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return "—";
  const num = Number(ms);
  if (num < 1000) return `${num} ms`;
  return `${(num / 1000).toFixed(2)} s`;
}

export function shortId(id) {
  if (!id) return "—";
  const str = String(id);
  if (str.length <= 12) return str;
  return `${str.slice(0, 8)}…${str.slice(-4)}`;
}

export function formatShortDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatAge(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return "—";
  const num = Number(ms);
  if (num < 1000) return `${Math.round(num)}ms ago`;
  const seconds = num / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}
