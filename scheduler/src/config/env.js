const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

module.exports = {
  mongoUri:
    process.env.MONGO_URI ||
    "mongodb://localhost:27017/resqmesh?directConnection=true",
  mongoDbName: process.env.MONGO_DB_NAME || "resqmesh",
  redisHost: process.env.REDIS_HOST || "localhost",
  redisPort: parseInt(process.env.REDIS_PORT, 10) || 6379,
  pollIntervalMs: parseInt(process.env.SCHEDULER_POLL_INTERVAL_MS, 10) || 1000,
  batchSize: parseInt(process.env.SCHEDULER_BATCH_SIZE, 10) || 10,
  maxPendingInflight: parseInt(process.env.MAX_PENDING_INFLIGHT, 10) || 100,
};
