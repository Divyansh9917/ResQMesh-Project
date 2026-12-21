const { getDB } = require("../config/db");
const { redisClient } = require("../config/redis");
const {
  COLLECTIONS,
  JOB_STATUS,
  JOB_STREAM,
  WORKER_GROUP,
} = require("../config/constants");

async function ensureConsumerGroup() {
  try {
    await redisClient.xgroup(
      "CREATE",
      JOB_STREAM,
      WORKER_GROUP,
      "0",
      "MKSTREAM"
    );
  } catch (err) {
    if (!err.message || !err.message.includes("BUSYGROUP")) {
      throw err;
    }
  }
}

async function getInflightPendingCount() {
  const summary = await redisClient.xpending(JOB_STREAM, WORKER_GROUP);
  if (!Array.isArray(summary) || summary.length === 0) return 0;
  return Number(summary[0]) || 0;
}

async function claimNextEligibleJob() {
  const now = new Date();
  return getDB()
    .collection(COLLECTIONS.JOBS)
    .findOneAndUpdate(
      {
        status: JOB_STATUS.PENDING,
        scheduledAt: { $lte: now },
      },
      {
        $set: {
          status: JOB_STATUS.QUEUED,
          queuedAt: now,
          updatedAt: now,
        },
      },
      {
        sort: { priority: -1, createdAt: 1 },
        returnDocument: "after",
      }
    );
}

async function revertJobToPending(jobId) {
  await getDB()
    .collection(COLLECTIONS.JOBS)
    .updateOne(
      { _id: jobId, status: JOB_STATUS.QUEUED },
      {
        $set: { status: JOB_STATUS.PENDING, updatedAt: new Date() },
        $unset: { queuedAt: "" },
      }
    );
}

async function dispatchBatch(batchSize, maxPendingInflight) {
  const inflight = await getInflightPendingCount();
  if (inflight >= maxPendingInflight) {
    console.warn(
      `[Scheduler] Backpressure active: inflight pending=${inflight} >= max=${maxPendingInflight}. Skipping dispatch tick.`
    );
    return { dispatched: 0, skippedBackpressure: true };
  }

  let dispatched = 0;

  for (let i = 0; i < batchSize; i++) {
    const job = await claimNextEligibleJob();
    if (!job) break;

    try {
      const streamId = await redisClient.xadd(
        JOB_STREAM,
        "*",
        "jobId",
        job._id.toString(),
        "type",
        String(job.type),
        "priority",
        String(job.priority),
        "attempt",
        String(job.attempts || 0),
        "publishedAt",
        new Date().toISOString()
      );
      dispatched += 1;
      console.log(
        `[Scheduler] Dispatched job ${job._id} (type=${job.type}, priority=${job.priority}) -> streamId=${streamId}`
      );
    } catch (err) {
      console.error(
        `[Scheduler] Failed to publish job ${job._id} to Redis Stream. Reverting to pending:`,
        err.message
      );
      await revertJobToPending(job._id).catch((revertErr) => {
        console.error(
          `[Scheduler] Failed to revert job ${job._id} to pending:`,
          revertErr.message
        );
      });
      break;
    }
  }

  return { dispatched, skippedBackpressure: false };
}

module.exports = {
  ensureConsumerGroup,
  getInflightPendingCount,
  claimNextEligibleJob,
  revertJobToPending,
  dispatchBatch,
};
