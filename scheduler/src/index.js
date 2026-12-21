const env = require("./config/env");
const { connectDB, closeDB } = require("./config/db");
const { redisClient, closeRedis } = require("./config/redis");
const {
  ensureConsumerGroup,
  dispatchBatch,
} = require("./services/schedulerService");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  let isShuttingDown = false;
  let shutdownPromise = null;

  await connectDB();
  console.log("[Scheduler] Connected to MongoDB");

  await redisClient.ping();
  await ensureConsumerGroup();
  console.log("[Scheduler] Connected to Redis and verified stream group");

  console.log(
    `[Scheduler] Started polling loop (interval=${env.pollIntervalMs}ms, batchSize=${env.batchSize}, maxPendingInflight=${env.maxPendingInflight})`
  );

  // Non-overlapping polling loop (never uses setInterval).
  async function runLoop() {
    while (!isShuttingDown) {
      try {
        await dispatchBatch(env.batchSize, env.maxPendingInflight);
      } catch (err) {
        console.error("[Scheduler] Dispatch tick error:", err.message);
      }

      if (!isShuttingDown) {
        await sleep(env.pollIntervalMs);
      }
    }
  }

  const loopPromise = runLoop();

  async function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    isShuttingDown = true;
    console.log(
      `[Scheduler] Shutdown signal received (${signal}). Finishing active tick...`
    );

    shutdownPromise = (async () => {
      await loopPromise;
      await Promise.allSettled([closeRedis(), closeDB()]);
      console.log("[Scheduler] Graceful shutdown complete.");
      process.exit(0);
    })();

    return shutdownPromise;
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[Scheduler] Fatal startup error:", err);
  process.exit(1);
});
