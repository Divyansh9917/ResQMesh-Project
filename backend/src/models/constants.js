const COLLECTIONS = {
  JOBS: "jobs",
  WORKERS: "workers",
  JOB_ATTEMPTS: "job_attempts",
  OUTBOX_EVENTS: "outbox_events",
  INCIDENTS: "incidents",
};

const JOB_STATUS = {
  PENDING: "pending",
  QUEUED: "queued",
  RUNNING: "running",
  COMPLETED: "completed",
  RETRYING: "retrying",
  FAILED: "failed",
  CANCELLED: "cancelled",
};

const CANCELLABLE_STATUSES = [
  JOB_STATUS.PENDING,
  JOB_STATUS.QUEUED,
  JOB_STATUS.RETRYING,
];

const ALLOWED_JOB_TYPES = [
  "report_generation",
  "email_send",
  "notification_send",
  "data_sync",
  "file_processing",
  "simulated_failure",
];

const WORKER_STATUS = {
  ACTIVE: "active",
  STALE: "stale",
  STOPPED: "stopped",
};

const OUTBOX_STATUS = {
  PENDING: "pending",
  PUBLISHED: "published",
};

module.exports = {
  COLLECTIONS,
  JOB_STATUS,
  CANCELLABLE_STATUSES,
  ALLOWED_JOB_TYPES,
  WORKER_STATUS,
  OUTBOX_STATUS,
};
