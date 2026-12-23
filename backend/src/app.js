const express = require("express");
const cors = require("cors");
const { pingDB } = require("./config/db");
const { pingRedis } = require("./config/redis");
const jobRoutes = require("./routes/jobRoutes");
const systemRoutes = require("./routes/systemRoutes");
const { errorHandler } = require("./middleware/errorHandler");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/health", async (req, res) => {
  let mongoStatus = "down";
  let redisStatus = "down";

  try {
    const ok = await pingDB();
    mongoStatus = ok ? "up" : "down";
  } catch (err) {
    console.error("MongoDB health check failed:", err.message);
  }

  try {
    const ok = await pingRedis();
    redisStatus = ok ? "up" : "down";
  } catch (err) {
    console.error("Redis health check failed:", err.message);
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
