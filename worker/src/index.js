const env = require("./config/env");
const { JOB_STREAM, WORKER_GROUP } = require("./config/constants");
const { connectDB, closeDB } = require("./config/db");
const { createRedisClient } = require("./config/redis");
const {
  registerWorker,
  sendHeartbeat,
  markWorkerStopped,
} = require("./services/workerRegistry");
const { processMessage } = require("./services/jobProcessor");

function parseStreamFields(fieldsArray) {
  const result = {};
  if (!Array.isArray(fieldsArray)) return result;
  for (let i = 0; i < fieldsArray.length; i += 2) {
    result[fieldsArray[i]] = fieldsArray[i + 1];
  }
  return result;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureConsumerGroup(cmdRedis) {
  try {
    await cmdRedis.xgroup("CREATE", JOB_STREAM, WORKER_GROUP, "0", "MKSTREAM");
  } catch (err) {
    if (!err.message || !err.message.includes("BUSYGROUP")) {
      throw err;
    }
  }
}

async function main() {
  const { workerId, blockMs, heartbeatIntervalMs, jobLeaseMs } = env;
  const activeJobRef = { current: null };
  let isShuttingDown = false;
  let shutdownPromise = null;
  let heartbeatTimer = null;
  let heartbeatInFlight = null;

  await connectDB();
  console.log(`[Worker ${workerId}] Connected to MongoDB`);

  const cmdRedis = createRedisClient("cmd");
  const blockingRedis = createRedisClient("blocking");

  await cmdRedis.ping();
  await blockingRedis.ping();
  await ensureConsumerGroup(cmdRedis);
  console.log(`[Worker ${workerId}] Connected to Redis and verified stream group`);

  await registerWorker(workerId);
  console.log(
    `[Worker ${workerId}] Registered as active (heartbeat=${heartbeatIntervalMs}ms, lease=${jobLeaseMs}ms). Waiting for jobs...`
  );

  // Non-overlapping periodic heartbeat & fenced lease renewal loop.
  function scheduleHeartbeat() {
    if (isShuttingDown) return;
    heartbeatTimer = setTimeout(async () => {
      if (isShuttingDown) return;
      heartbeatInFlight = sendHeartbeat({
        workerId,
        activeJob: activeJobRef.current,
        jobLeaseMs,
      }).catch((err) => {
        console.error(`[Worker ${workerId}] Heartbeat error:`, err.message);
      });
      await heartbeatInFlight;
      heartbeatInFlight = null;
      scheduleHeartbeat();
    }, heartbeatIntervalMs);
  }

  scheduleHeartbeat();

  async function runLoop() {
    while (!isShuttingDown) {
      try {
        const response = await blockingRedis.xreadgroup(
          "GROUP",
          WORKER_GROUP,
          workerId,
          "COUNT",
          1,
          "BLOCK",
          blockMs,
          "STREAMS",
          JOB_STREAM,
          ">"
        );

        if (!response) continue;

        for (const [, entries] of response) {
          for (const [messageId, fieldsArray] of entries) {
            const data = parseStreamFields(fieldsArray);
            await processMessage({
              workerId,
              messageId,
              data,
              cmdRedis,
              activeJobRef,
              jobLeaseMs,
            });
          }
        }
      } catch (err) {
        if (isShuttingDown) break;
        console.error(`[Worker ${workerId}] Stream loop error:`, err.message);
        await sleep(500);
      }
    }
  }

  const loopPromise = runLoop();

  async function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    isShuttingDown = true;
    console.log(
      `[Worker ${workerId}] Shutdown signal received (${signal}). Finishing active job...`
    );

    if (heartbeatTimer) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }

    shutdownPromise = (async () => {
      await loopPromise;
      if (heartbeatInFlight) {
        await heartbeatInFlight;
      }

      await markWorkerStopped(workerId).catch((err) => {
        console.error(
          `[Worker ${workerId}] Failed to mark worker stopped:`,
          err.message
        );
      });

      await Promise.allSettled([
        blockingRedis.quit(),
        cmdRedis.quit(),
        closeDB(),
      ]);

      console.log(`[Worker ${workerId}] Graceful shutdown complete.`);
      process.exit(0);
    })();

    return shutdownPromise;
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(`[Worker ${env.workerId}] Fatal startup error:`, err);
  process.exit(1);
});
