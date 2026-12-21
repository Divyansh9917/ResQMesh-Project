const { getDB } = require("./db");
const { COLLECTIONS } = require("../models/constants");

async function ensureIndexes() {
  const db = getDB();

  await db.collection(COLLECTIONS.JOBS).createIndexes([
    {
      key: { status: 1, priority: -1, createdAt: 1 },
      name: "idx_jobs_status_priority_createdAt",
    },
    {
      key: { status: 1, scheduledAt: 1 },
      name: "idx_jobs_status_scheduledAt",
    },
    {
      key: { status: 1, leaseExpiresAt: 1 },
      name: "idx_jobs_status_leaseExpiresAt",
    },
    {
      key: { idempotencyKey: 1 },
      name: "idx_jobs_idempotencyKey_unique",
      unique: true,
      sparse: true,
    },
  ]);

  await db.collection(COLLECTIONS.WORKERS).createIndexes([
    {
      key: { workerId: 1 },
      name: "idx_workers_workerId_unique",
      unique: true,
    },
    {
      key: { status: 1, lastHeartbeatAt: 1 },
      name: "idx_workers_status_lastHeartbeatAt",
    },
  ]);

  await db.collection(COLLECTIONS.JOB_ATTEMPTS).createIndexes([
    {
      key: { jobId: 1, attemptNumber: 1 },
      name: "idx_attempts_jobId_attemptNumber",
      unique: true,
    },
    {
      key: { jobId: 1, startedAt: -1 },
      name: "idx_attempts_jobId_startedAt",
    },
  ]);

  await db.collection(COLLECTIONS.OUTBOX_EVENTS).createIndexes([
    {
      key: { status: 1, createdAt: 1 },
      name: "idx_outbox_status_createdAt",
    },
    {
      key: { aggregateId: 1, createdAt: 1 },
      name: "idx_outbox_aggregateId_createdAt",
    },
  ]);

  await db.collection(COLLECTIONS.INCIDENTS).createIndexes([
    {
      key: { incidentId: 1 },
      name: "idx_incidents_incidentId_unique",
      unique: true,
    },
    {
      key: { status: 1, createdAt: -1 },
      name: "idx_incidents_status_createdAt",
    },
  ]);

  console.log("[MongoDB] All collections and indexes verified.");
}

module.exports = { ensureIndexes };
