const http = require("http");
const app = require("./app");
const env = require("./config/env");
const { connectDB, closeDB } = require("./config/db");
const { ensureIndexes } = require("./config/indexes");
const { pingRedis, closeRedis } = require("./config/redis");
const { ensureConsumerGroup } = require("./services/streamService");
const { initRealtime, stopRealtime } = require("./services/realtimeService");

let server;
let shuttingDown = false;

async function start() {
  try {
    await connectDB();
    console.log("Connected to MongoDB");

    await ensureIndexes();

    await pingRedis();
    console.log("Connected to Redis");

    await ensureConsumerGroup();
    console.log("[Redis] Stream and consumer group verified.");

    server = http.createServer(app);
    initRealtime(server);

    server.listen(env.port, "0.0.0.0", () => {
      console.log(`ResQMesh API listening on 0.0.0.0:${env.port}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received. Shutting down gracefully...`);

  await stopRealtime().catch((err) => {
    console.error("Error stopping realtime service:", err.message);
  });

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  await Promise.allSettled([closeDB(), closeRedis()]);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

start();
