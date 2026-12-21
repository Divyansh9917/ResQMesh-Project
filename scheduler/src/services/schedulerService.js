const { getDB, getClient } = require("../config/db");
const { redisClient } = require("../config/redis");
const {
  COLLECTIONS,
  JOB_STATUS,
  OUTBOX_STATUS,
  OUTBOX_EVENT_TYPES,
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

async function claimJobWithOutbox() {
  const db = getDB();
  const jobs = db.collection(COLLECTIONS.JOBS);
  const outboxEvents = db.collection(COLLECTIONS.OUTBOX_EVENTS);
  const session = getClient().startSession();
  const now = new Date();
  let claimedJob = null;

  try {
    await session.withTransaction(async () => {
      const previous = await jobs.findOneAndUpdate(
        {
          status: { $in: [JOB_STATUS.PENDING, JOB_STATUS.RETRYING] },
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
          returnDocument: "before",
          session,
        }
      );

      if (!previous) return;

      await outboxEvents.insertOne(
        {
          aggregateId: previous._id.toString(),
          eventType: OUTBOX_EVENT_TYPES.JOB_DISPATCH_REQUESTED,
          payload: {
            jobId: previous._id.toString(),
            type: previous.type,
            priority: previous.priority,
            attempt: previous.attempts || 0,
          },
          status: OUTBOX_STATUS.PENDING,
          publishAttempts: 0,
          lastError: null,
          streamId: null,
          createdAt: now,
          publishedAt: null,
        },
        { session }
      );

      claimedJob = {
        ...previous,
        previousStatus: previous.status,
      };
    });

    return claimedJob;
  } finally {
    await session.endSession();
  }
}

async function dispatchBatch(batchSize, maxPendingInflight) {
  let redisPending = 0;
  try {
    redisPending = await getInflightPendingCount();
  } catch (err) {
    console.warn(
      "[Scheduler] Redis unavailable; pausing dispatch until Redis recovers:",
      err.message
    );
    return { dispatched: 0, pausedRedisDown: true };
  }

  const outboxPending = await getDB()
    .collection(COLLECTIONS.OUTBOX_EVENTS)
    .countDocuments({
      status: OUTBOX_STATUS.PENDING,
      eventType: OUTBOX_EVENT_TYPES.JOB_DISPATCH_REQUESTED,
    });

  const totalInflight = redisPending + outboxPending;
  if (totalInflight >= maxPendingInflight) {
    console.warn(
      `[Scheduler] Backpressure active: inflight=${totalInflight} (redisPending=${redisPending}, outboxPending=${outboxPending}) >= max=${maxPendingInflight}. Skipping dispatch tick.`
    );
    return { dispatched: 0, skippedBackpressure: true };
  }

  let dispatched = 0;

  for (let i = 0; i < batchSize; i++) {
    const job = await claimJobWithOutbox();
    if (!job) break;

    dispatched += 1;
    console.log(
      `[Scheduler] Queued job ${job._id} via outbox (type=${job.type}, priority=${job.priority}, prevStatus=${job.previousStatus})`
    );
  }

  return { dispatched, skippedBackpressure: false, pausedRedisDown: false };
}

module.exports = {
  ensureConsumerGroup,
  getInflightPendingCount,
  claimJobWithOutbox,
  dispatchBatch,
};
