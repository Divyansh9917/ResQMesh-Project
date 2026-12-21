const env = require("./config/env");
const { connectDB, closeDB } = require("./config/db");
const { redisClient, closeRedis } = require("./config/redis");
const {
  ensureConsumerGroup,
  dispatchBatch,
} = require("./services/schedulerService");
const { runRecoveryCycle } = require("./services/recoveryService");
const { publishPendingOutboxEvents } = require("./services/outboxPublisher");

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
    `[Scheduler] Started dispatch loop (interval=${env.pollIntervalMs}ms, batchSize=${env.batchSize}, maxPendingInflight=${env.maxPendingInflight})`
  );
  console.log(
    `[Outbox] Started publisher loop (interval=${env.outboxPollIntervalMs}ms, batchSize=${env.outboxBatchSize}, lockTtl=${env.outboxLockTtlMs}ms)`
  );
  console.log(
    `[Recovery] Started recovery loop (interval=${env.recoveryIntervalMs}ms, heartbeatTimeout=${env.heartbeatTimeoutMs}ms, pelClaimIdle=${env.pelClaimIdleMs}ms)`
  );

  // 1. Non-overlapping transactional dispatch loop.
  async function runDispatchLoop() {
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

  // 2. Non-overlapping outbox publisher loop.
  async function runOutboxLoop() {
    while (!isShuttingDown) {
      try {
        await publishPendingOutboxEvents(env.outboxBatchSize);
      } catch (err) {
        console.error("[Outbox] Publish tick error:", err.message);
      }

      if (!isShuttingDown) {
        await sleep(env.outboxPollIntervalMs);
      }
    }
  }

  // 3. Non-overlapping self-healing recovery loop.
  async function runRecoveryLoop() {
    while (!isShuttingDown) {
      try {
        await runRecoveryCycle();
      } catch (err) {
        console.error("[Recovery] Cycle error:", err.message);
      }

      if (!isShuttingDown) {
        await sleep(env.recoveryIntervalMs);
      }
    }
  }

  const dispatchPromise = runDispatchLoop();
  const outboxPromise = runOutboxLoop();
  const recoveryPromise = runRecoveryLoop();

  async function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    isShuttingDown = true;
    console.log(
      `[Scheduler] Shutdown signal received (${signal}). Finishing active loops...`
    );

    shutdownPromise = (async () => {
      await Promise.allSettled([
        dispatchPromise,
        outboxPromise,
        recoveryPromise,
      ]);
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
