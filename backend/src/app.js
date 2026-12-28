const express = require("express");
const cors = require("cors");
const env = require("./config/env");
const { pingDB } = require("./config/db");
const { pingRedis } = require("./config/redis");
const jobRoutes = require("./routes/jobRoutes");
const systemRoutes = require("./routes/systemRoutes");
const { errorHandler } = require("./middleware/errorHandler");

const app = express();

function corsOrigin(origin, callback) {
  // Allow non-browser requests (health pings, curl, server-to-server)
  if (!origin) return callback(null, true);
  const normalized = origin.replace(/\/+$/, "");
  if (env.corsOrigins.includes(normalized)) {
    return callback(null, true);
  }
  return callback(null, false);
}

app.use(
  cors({
    origin: corsOrigin,
    methods: ["GET", "POST", "PATCH", "OPTIONS"],
  })
);
app.use(express.json({ limit: "1mb" }));

app.get("/health", async (req, res) => {
  const [mongoCheck, redisCheck] = await Promise.allSettled([
    pingDB(),
    pingRedis(),
  ]);

  let mongoStatus = "down";
  if (mongoCheck.status === "fulfilled" && mongoCheck.value) {
    mongoStatus = "up";
  } else if (mongoCheck.status === "rejected") {
    console.error("MongoDB health check failed:", mongoCheck.reason?.message);
  }

  let redisStatus = "down";
  if (redisCheck.status === "fulfilled" && redisCheck.value) {
    redisStatus = "up";
  } else if (redisCheck.status === "rejected") {
    console.error("Redis health check failed:", redisCheck.reason?.message);
  }

  const allUp = mongoStatus === "up" && redisStatus === "up";
  const statusCode = allUp ? 200 : 503;

  res.status(statusCode).json({
    status: allUp ? "ok" : "degraded",
    services: {
      api: "up",
      mongodb: mongoStatus,
      redis: redisStatus,
    },
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/jobs", jobRoutes);
app.use("/api", systemRoutes);

app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.use(errorHandler);

module.exports = app;
