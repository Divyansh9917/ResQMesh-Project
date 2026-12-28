const Redis = require("ioredis");
const env = require("./env");

function buildRedisClient() {
  const baseOptions = {
    maxRetriesPerRequest: 3,
    connectTimeout: 5000,
  };

  if (env.redisUrl) {
    if (env.redisUrl.startsWith("rediss://") || env.redisTls) {
      baseOptions.tls = {};
    }
    return new Redis(env.redisUrl, baseOptions);
  }

  const options = {
    host: env.redisHost,
    port: env.redisPort,
    ...baseOptions,
  };

  if (env.redisUsername) options.username = env.redisUsername;
  if (env.redisPassword) options.password = env.redisPassword;
  if (env.redisTls) options.tls = {};

  return new Redis(options);
}

const redisClient = buildRedisClient();

redisClient.on("error", (err) => {
  console.error("Redis client error:", err.message);
});

async function pingRedis() {
  const response = await redisClient.ping();
  return response === "PONG";
}

async function closeRedis() {
  if (redisClient.status !== "end") {
    await redisClient.quit();
  }
}

module.exports = {
  redisClient,
  pingRedis,
  closeRedis,
};
