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

const WORKER_STATUS = {
  ACTIVE: "active",
  STALE: "stale",
  STOPPED: "stopped",
};

const OUTBOX_STATUS = {
  PENDING: "pending",
  PUBLISHED: "published",
};

const OUTBOX_EVENT_TYPES = {
  JOB_CREATED: "JOB_CREATED",
  JOB_DISPATCH_REQUESTED: "JOB_DISPATCH_REQUESTED",
};

const JOB_STREAM = "resqmesh:jobs:stream";
const DLQ_STREAM = "resqmesh:jobs:dlq";
const EVENTS_STREAM = "resqmesh:events:stream";
const WORKER_GROUP = "resqmesh-workers";
const RECOVERY_LOCK_KEY = "resqmesh:lock:recovery";
const OUTBOX_LOCK_KEY = "resqmesh:lock:outbox";

module.exports = {
  COLLECTIONS,
  JOB_STATUS,
  WORKER_STATUS,
  OUTBOX_STATUS,
  OUTBOX_EVENT_TYPES,
  JOB_STREAM,
  DLQ_STREAM,
  EVENTS_STREAM,
  WORKER_GROUP,
  RECOVERY_LOCK_KEY,
  OUTBOX_LOCK_KEY,
};
