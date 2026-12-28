const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

module.exports = {
  mongoUri:
    process.env.MONGO_URI ||
    "mongodb://localhost:27017/resqmesh?directConnection=true",
  mongoDbName: process.env.MONGO_DB_NAME || "resqmesh",
  redisUrl: (process.env.REDIS_URL || "").trim(),
  redisHost: process.env.REDIS_HOST || "localhost",
  redisPort: parseInt(process.env.REDIS_PORT, 10) || 6379,
  redisUsername: process.env.REDIS_USERNAME || "",
  redisPassword: process.env.REDIS_PASSWORD || "",
  redisTls: String(process.env.REDIS_TLS || "").toLowerCase() === "true",
  pollIntervalMs: parseInt(process.env.SCHEDULER_POLL_INTERVAL_MS, 10) || 1000,
  batchSize: parseInt(process.env.SCHEDULER_BATCH_SIZE, 10) || 10,
  maxPendingInflight: parseInt(process.env.MAX_PENDING_INFLIGHT, 10) || 100,
  heartbeatTimeoutMs: parseInt(process.env.HEARTBEAT_TIMEOUT_MS, 10) || 10000,
  recoveryIntervalMs: parseInt(process.env.RECOVERY_INTERVAL_MS, 10) || 3000,
  pelClaimIdleMs: parseInt(process.env.PEL_CLAIM_IDLE_MS, 10) || 15000,
  recoveryLockTtlMs: parseInt(process.env.RECOVERY_LOCK_TTL_MS, 10) || 5000,
  outboxPollIntervalMs: parseInt(process.env.OUTBOX_POLL_INTERVAL_MS, 10) || 500,
  outboxBatchSize: parseInt(process.env.OUTBOX_BATCH_SIZE, 10) || 20,
  outboxLockTtlMs: parseInt(process.env.OUTBOX_LOCK_TTL_MS, 10) || 5000,
};
