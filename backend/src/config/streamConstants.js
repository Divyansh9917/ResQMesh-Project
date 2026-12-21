const JOB_STREAM = "resqmesh:jobs:stream";
const DLQ_STREAM = "resqmesh:jobs:dlq";
const EVENTS_STREAM = "resqmesh:events:stream";
const WORKER_GROUP = "resqmesh-workers";

const DEFAULT_BLOCK_MS = 2000;
const DEFAULT_READ_COUNT = 1;
const DEFAULT_CLAIM_IDLE_MS = 30000;

module.exports = {
  JOB_STREAM,
  DLQ_STREAM,
  EVENTS_STREAM,
  WORKER_GROUP,
  DEFAULT_BLOCK_MS,
  DEFAULT_READ_COUNT,
  DEFAULT_CLAIM_IDLE_MS,
};
