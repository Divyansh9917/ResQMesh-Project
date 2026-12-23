const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

module.exports = {
  port: parseInt(process.env.PORT, 10) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongoUri: process.env.MONGO_URI || "mongodb://localhost:27017/resqmesh?directConnection=true",
  mongoDbName: process.env.MONGO_DB_NAME || "resqmesh",
  redisHost: process.env.REDIS_HOST || "localhost",
  redisPort: parseInt(process.env.REDIS_PORT, 10) || 6379,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  aiProvider: process.env.AI_PROVIDER || "auto",
  aiApiUrl: (process.env.AI_API_URL || "").trim(),
  aiApiKey: (process.env.AI_API_KEY || "").trim(),
  aiModel: (process.env.AI_MODEL || "").trim(),
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS) || 8000,
};
