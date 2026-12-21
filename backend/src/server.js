const app = require("./app");
const env = require("./config/env");
const { connectDB, closeDB } = require("./config/db");
const { ensureIndexes } = require("./config/indexes");
const { pingRedis, closeRedis } = require("./config/redis");
const { ensureConsumerGroup } = require("./services/streamService");

let server;

async function start() {
  try {
    await connectDB();
    console.log("Connected to MongoDB");

    await ensureIndexes();

    await pingRedis();
    console.log("Connected to Redis");

    await ensureConsumerGroup();
    console.log("[Redis] Stream and consumer group verified.");

    server = app.listen(env.port, () => {
      console.log(`ResQMesh API listening on port ${env.port}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

async function shutdown(signal) {
  console.log(`${signal} received. Shutting down gracefully...`);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await Promise.allSettled([closeDB(), closeRedis()]);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

start();
