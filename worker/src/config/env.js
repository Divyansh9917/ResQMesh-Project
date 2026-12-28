const os = require("os");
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
  workerId: process.env.WORKER_ID || `worker-${os.hostname()}`,
  blockMs: parseInt(process.env.BLOCK_MS, 10) || 2000,
  heartbeatIntervalMs: parseInt(process.env.HEARTBEAT_INTERVAL_MS, 10) || 3000,
  jobLeaseMs: parseInt(process.env.JOB_LEASE_MS, 10) || 12000,
  retryBaseDelayMs: parseInt(process.env.RETRY_BASE_DELAY_MS, 10) || 1000,
  retryMaxDelayMs: parseInt(process.env.RETRY_MAX_DELAY_MS, 10) || 10000,
  effectTtlSeconds: parseInt(process.env.EFFECT_TTL_SECONDS, 10) || 86400,
};
