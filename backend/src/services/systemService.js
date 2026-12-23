const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { redisClient } = require("../config/redis");
const {
  JOB_STREAM,
  EVENTS_STREAM,
  DLQ_STREAM,
  WORKER_GROUP,
} = require("../config/streamConstants");
const {
  COLLECTIONS,
  JOB_STATUS,
  WORKER_STATUS,
  OUTBOX_STATUS,
} = require("../models/constants");
const { AppError } = require("../utils/errors");
const {
  buildIncidentEvidence,
  analyzeIncident,
} = require("./incidentCopilotService");

const OBJECT_ID_HEX_RE = /^[0-9a-fA-F]{24}$/;

function findIncidentQuery(identifier) {
  const str = String(identifier || "").trim();
  if (OBJECT_ID_HEX_RE.test(str) && ObjectId.isValid(str)) {
    return { _id: new ObjectId(str) };
  }
  return { incidentId: str };
}

async function getWorkers() {
  const docs = await getDB()
    .collection(COLLECTIONS.WORKERS)
    .find({})
    .sort({ status: 1, lastHeartbeatAt: -1 })
    .toArray();

  const now = Date.now();
  const summary = {
    total: docs.length,
    active: 0,
    stale: 0,
    stopped: 0,
  };

  const workers = docs.map((w) => {
    if (w.status === WORKER_STATUS.ACTIVE) summary.active += 1;
    else if (w.status === WORKER_STATUS.STALE) summary.stale += 1;
    else if (w.status === WORKER_STATUS.STOPPED) summary.stopped += 1;

    const lastHeartbeatMs = w.lastHeartbeatAt
      ? new Date(w.lastHeartbeatAt).getTime()
      : null;

    return {
      _id: w._id,
      workerId: w.workerId,
      status: w.status,
      currentJobId: w.currentJobId ? String(w.currentJobId) : null,
      startedAt: w.startedAt || null,
      lastHeartbeatAt: w.lastHeartbeatAt || null,
      updatedAt: w.updatedAt || null,
      heartbeatAgeMs:
        lastHeartbeatMs !== null && !Number.isNaN(lastHeartbeatMs)
          ? Math.max(0, now - lastHeartbeatMs)
          : null,
    };
  });

  return { summary, workers };
}

async function getIncidents({ status, type, limit = 50 } = {}) {
  const resolvedLimit =
    limit !== undefined && limit !== "" ? parseInt(limit, 10) : 50;
  if (!Number.isInteger(resolvedLimit) || resolvedLimit < 1) {
    throw new AppError("limit must be a positive integer", 400);
  }
  const safeLimit = Math.min(resolvedLimit, 200);

  const filter = {};
  if (status !== undefined && status !== "") {
    filter.status = String(status);
  }
  if (type !== undefined && type !== "") {
    filter.type = String(type);
  }

  const col = getDB().collection(COLLECTIONS.INCIDENTS);
  const [total, incidents] = await Promise.all([
    col.countDocuments(filter),
    col.find(filter).sort({ createdAt: -1 }).limit(safeLimit).toArray(),
  ]);

  return { total, incidents };
}

async function getIncidentById(identifier) {
  const query = findIncidentQuery(identifier);
  const incident = await getDB().collection(COLLECTIONS.INCIDENTS).findOne(query);
  if (!incident) {
    throw new AppError("Incident not found", 404);
  }

  const evidence = await buildIncidentEvidence(incident);
  return { incident, evidence };
}

async function analyzeIncidentById(identifier) {
  const query = findIncidentQuery(identifier);
  const col = getDB().collection(COLLECTIONS.INCIDENTS);
  const incident = await col.findOne(query);
  if (!incident) {
    throw new AppError("Incident not found", 404);
  }

  const evidence = await buildIncidentEvidence(incident);
  const analysis = await analyzeIncident(incident, evidence);

  const updated = await col.findOneAndUpdate(
    { _id: incident._id },
    {
      $set: {
        aiSummary: analysis.summary,
        rootCause: analysis.rootCause,
        confidence: analysis.confidence,
        recommendations: analysis.recommendations,
        analysisSource: analysis.analysisSource,
        analysisModel: analysis.model,
        fallbackUsed: Boolean(analysis.fallbackUsed),
        analyzedAt: analysis.analyzedAt,
        updatedAt: analysis.analyzedAt,
      },
    },
    { returnDocument: "after" }
  );

  return { incident: updated, evidence };
}

async function resolveIncidentById(identifier, resolutionNote = "") {
  const query = findIncidentQuery(identifier);
  const col = getDB().collection(COLLECTIONS.INCIDENTS);
  const now = new Date();
  const safeNote = String(resolutionNote || "").trim().slice(0, 500);

  const updated = await col.findOneAndUpdate(
    { ...query, status: "open" },
    {
      $set: {
        status: "resolved",
        resolvedAt: now,
        resolutionNote: safeNote,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (updated) {
    return updated;
  }

  const existing = await col.findOne(query);
  if (!existing) {
    throw new AppError("Incident not found", 404);
  }

  throw new AppError("Incident is already resolved", 409);
}

async function getSystemMetrics() {
  const db = getDB();

  const [
    jobStatusAgg,
    attemptDurationAgg,
    workerStatusAgg,
    openIncidents,
    pendingOutbox,
  ] = await Promise.all([
    db
      .collection(COLLECTIONS.JOBS)
      .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    db
      .collection(COLLECTIONS.JOB_ATTEMPTS)
      .aggregate([
        { $match: { status: JOB_STATUS.COMPLETED, durationMs: { $ne: null } } },
        { $group: { _id: null, avgDurationMs: { $avg: "$durationMs" } } },
      ])
      .toArray(),
    db
      .collection(COLLECTIONS.WORKERS)
      .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    db.collection(COLLECTIONS.INCIDENTS).countDocuments({ status: "open" }),
    db
      .collection(COLLECTIONS.OUTBOX_EVENTS)
      .countDocuments({ status: OUTBOX_STATUS.PENDING }),
  ]);

  const statusCounts = {
    pending: 0,
    queued: 0,
    running: 0,
    retrying: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  let totalJobs = 0;

  for (const row of jobStatusAgg) {
    if (Object.prototype.hasOwnProperty.call(statusCounts, row._id)) {
      statusCounts[row._id] = row.count;
    }
    totalJobs += row.count;
  }

  const terminalDenom = statusCounts.completed + statusCounts.failed;
  const successRatePercent =
    terminalDenom > 0
      ? Math.round((statusCounts.completed / terminalDenom) * 1000) / 10
      : null;

  const avgExecutionMs =
    attemptDurationAgg.length > 0 &&
    typeof attemptDurationAgg[0].avgDurationMs === "number"
      ? Math.round(attemptDurationAgg[0].avgDurationMs)
      : null;

  const workers = {
    total: 0,
    active: 0,
    stale: 0,
    stopped: 0,
  };
  for (const row of workerStatusAgg) {
    if (row._id === WORKER_STATUS.ACTIVE) workers.active = row.count;
    else if (row._id === WORKER_STATUS.STALE) workers.stale = row.count;
    else if (row._id === WORKER_STATUS.STOPPED) workers.stopped = row.count;
    workers.total += row.count;
  }

  let streamLength = null;
  let eventsStreamLength = null;
  let dlqDepth = null;
  let streamPendingCount = null;

  try {
    const [jLen, eLen, dLen, pendingSummary] = await Promise.all([
      redisClient.xlen(JOB_STREAM),
      redisClient.xlen(EVENTS_STREAM),
      redisClient.xlen(DLQ_STREAM),
      redisClient.xpending(JOB_STREAM, WORKER_GROUP),
    ]);
    streamLength = Number(jLen) || 0;
    eventsStreamLength = Number(eLen) || 0;
    dlqDepth = Number(dLen) || 0;
    streamPendingCount =
      Array.isArray(pendingSummary) && pendingSummary.length > 0
        ? Number(pendingSummary[0]) || 0
        : 0;
  } catch (err) {
    console.warn("[Metrics] Redis metrics unavailable:", err.message);
  }

  return {
    ...statusCounts,
    totalJobs,
    successRatePercent,
    avgExecutionMs,
    workers,
    openIncidents,
    pendingOutbox,
    streamLength,
    eventsStreamLength,
    dlqDepth,
    streamPendingCount,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  getWorkers,
  getIncidents,
  getIncidentById,
  analyzeIncidentById,
  resolveIncidentById,
  getSystemMetrics,
};
