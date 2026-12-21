const Redis = require("ioredis");
const env = require("./env");

const redisClient = new Redis({
  host: env.redisHost,
  port: env.redisPort,
  maxRetriesPerRequest: 3,
  connectTimeout: 5000,
});

redisClient.on("error", (err) => {
  console.error("[Scheduler Redis] error:", err.message);
});

async function closeRedis() {
  if (redisClient.status !== "end") {
    await redisClient.quit();
  }
}

module.exports = {
  redisClient,
  closeRedis,
};
