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
const DLQ_STREAM = "resqmesh:jobs:dlq";
const WORKER_GROUP = "resqmesh-workers";
const EFFECT_KEY_PREFIX = "resqmesh:effect:";

module.exports = {
  COLLECTIONS,
  JOB_STATUS,
  WORKER_STATUS,
  JOB_STREAM,
  DLQ_STREAM,
  WORKER_GROUP,
  EFFECT_KEY_PREFIX,
};
