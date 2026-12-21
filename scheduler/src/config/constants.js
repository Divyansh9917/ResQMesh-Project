const COLLECTIONS = {
  JOBS: "jobs",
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

const JOB_STREAM = "resqmesh:jobs:stream";
const WORKER_GROUP = "resqmesh-workers";

module.exports = {
  COLLECTIONS,
  JOB_STATUS,
  JOB_STREAM,
  WORKER_GROUP,
};
