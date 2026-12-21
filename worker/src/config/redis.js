const Redis = require("ioredis");
const env = require("./env");

function createRedisClient(label = "default") {
  const client = new Redis({
    host: env.redisHost,
    port: env.redisPort,
    maxRetriesPerRequest: 3,
    connectTimeout: 5000,
  });

  client.on("error", (err) => {
    console.error(`[Redis:${label}] error:`, err.message);
  });

  return client;
}

module.exports = {
  createRedisClient,
};
