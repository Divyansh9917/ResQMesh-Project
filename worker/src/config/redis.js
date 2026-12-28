const Redis = require("ioredis");
const env = require("./env");

function createRedisClient(label = "default") {
  const baseOptions = {
    maxRetriesPerRequest: 3,
    connectTimeout: 5000,
  };

  let client;
  if (env.redisUrl) {
    if (env.redisUrl.startsWith("rediss://") || env.redisTls) {
      baseOptions.tls = {};
    }
    client = new Redis(env.redisUrl, baseOptions);
  } else {
    const options = {
      host: env.redisHost,
      port: env.redisPort,
      ...baseOptions,
    };

    if (env.redisUsername) options.username = env.redisUsername;
    if (env.redisPassword) options.password = env.redisPassword;
    if (env.redisTls) options.tls = {};

    client = new Redis(options);
  }

  client.on("error", (err) => {
    console.error(`[Redis:${label}] error:`, err.message);
  });

  return client;
}

module.exports = {
  createRedisClient,
};
