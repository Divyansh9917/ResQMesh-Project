const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

function parseOrigins(rawValue) {
  const defaults = ["http://localhost:3000", "http://127.0.0.1:3000"];
  const configured = String(rawValue || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  return Array.from(new Set([...configured, ...defaults]));
}

const frontendUrlRaw = (process.env.FRONTEND_URL || "http://localhost:3000").trim();
const corsOrigins = parseOrigins(frontendUrlRaw);

module.exports = {
  port: parseInt(process.env.PORT, 10) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongoUri: process.env.MONGO_URI || "mongodb://localhost:27017/resqmesh?directConnection=true",
  mongoDbName: process.env.MONGO_DB_NAME || "resqmesh",
  redisUrl: (process.env.REDIS_URL || "").trim(),
  redisHost: process.env.REDIS_HOST || "localhost",
  redisPort: parseInt(process.env.REDIS_PORT, 10) || 6379,
  redisUsername: process.env.REDIS_USERNAME || "",
  redisPassword: process.env.REDIS_PASSWORD || "",
  redisTls: String(process.env.REDIS_TLS || "").toLowerCase() === "true",
  frontendUrl: corsOrigins[0] || "http://localhost:3000",
  corsOrigins,
  aiProvider: process.env.AI_PROVIDER || "auto",
  aiApiUrl: (process.env.AI_API_URL || "").trim(),
  aiApiKey: (process.env.AI_API_KEY || "").trim(),
  aiModel: (process.env.AI_MODEL || "").trim(),
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS) || 8000,
};
