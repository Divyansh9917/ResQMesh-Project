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

const JOB_STREAM = "resqmesh:jobs:stream";
const WORKER_GROUP = "resqmesh-workers";

module.exports = {
  COLLECTIONS,
  JOB_STATUS,
  WORKER_STATUS,
  JOB_STREAM,
  WORKER_GROUP,
};
