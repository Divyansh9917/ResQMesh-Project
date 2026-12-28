const { Server } = require("socket.io");
const env = require("../config/env");
const { redisClient } = require("../config/redis");
const { EVENTS_STREAM } = require("../config/streamConstants");
const { parseStreamFields } = require("./streamService");
const { getSystemMetrics, getWorkers } = require("./systemService");

let io = null;
let eventRedis = null;
let isStopping = false;
let relayPromise = null;
let snapshotTimer = null;
let snapshotInFlight = null;
let lastJobSignature = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildJobSignature(metrics) {
  return [
    metrics.pending,
    metrics.queued,
    metrics.running,
    metrics.retrying,
    metrics.completed,
    metrics.failed,
    metrics.cancelled,
    metrics.totalJobs,
  ].join(":");
}

async function runEventStreamRelay() {
  let lastId = "$";

  while (!isStopping) {
    try {
      const response = await eventRedis.xread(
        "BLOCK",
        2000,
        "STREAMS",
        EVENTS_STREAM,
        lastId
      );

      if (!response || !io) continue;

      for (const [, entries] of response) {
        for (const [messageId, fieldsArray] of entries) {
          lastId = messageId;
          const parsed = parseStreamFields(fieldsArray);
          io.emit("job:event", {
            streamId: messageId,
            ...parsed,
          });
        }
      }
    } catch (err) {
      if (isStopping) break;
      console.warn("[Realtime] Redis event stream relay error:", err.message);
      await sleep(2000);
    }
  }
}

function scheduleSnapshot() {
  if (isStopping) return;

  snapshotTimer = setTimeout(async () => {
    if (isStopping) return;

    snapshotInFlight = (async () => {
      if (!io || io.engine.clientsCount === 0) {
        return;
      }

      try {
        const [metrics, workers] = await Promise.all([
          getSystemMetrics(),
          getWorkers(),
        ]);

        io.emit("metrics:update", metrics);
        io.emit("workers:update", workers);

        const nextSig = buildJobSignature(metrics);
        if (lastJobSignature !== null && nextSig !== lastJobSignature) {
          io.emit("jobs:refresh", { generatedAt: metrics.generatedAt });
        }
        lastJobSignature = nextSig;
      } catch (err) {
        console.warn("[Realtime] Snapshot broadcast error:", err.message);
      }
    })();

    await snapshotInFlight;
    snapshotInFlight = null;
    scheduleSnapshot();
  }, 2000);
}

function initRealtime(httpServer) {
  isStopping = false;
  lastJobSignature = null;

  io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, "");
        if (env.corsOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ["GET", "POST", "PATCH"],
    },
  });

  io.on("connection", async (socket) => {
    try {
      const [metrics, workers] = await Promise.all([
        getSystemMetrics(),
        getWorkers(),
      ]);
      lastJobSignature = buildJobSignature(metrics);
      socket.emit("metrics:update", metrics);
      socket.emit("workers:update", workers);
    } catch (err) {
      console.warn(
        "[Realtime] Failed to send initial snapshot to client:",
        err.message
      );
    }
  });

  eventRedis = redisClient.duplicate();
  eventRedis.on("error", (err) => {
    console.warn("[Realtime Redis] error:", err.message);
  });

  relayPromise = runEventStreamRelay();
  scheduleSnapshot();

  console.log("[Realtime] Socket.IO realtime server initialized.");
  return io;
}

async function stopRealtime() {
  isStopping = true;

  if (snapshotTimer) {
    clearTimeout(snapshotTimer);
    snapshotTimer = null;
  }

  if (snapshotInFlight) {
    await snapshotInFlight.catch(() => {});
  }

  if (eventRedis && eventRedis.status !== "end") {
    await eventRedis.quit().catch(() => {
      eventRedis.disconnect();
    });
    eventRedis = null;
  }

  if (relayPromise) {
    await relayPromise.catch(() => {});
    relayPromise = null;
  }

  if (io) {
    await new Promise((resolve) => io.close(() => resolve()));
    io = null;
  }
}

module.exports = {
  initRealtime,
  stopRealtime,
};
