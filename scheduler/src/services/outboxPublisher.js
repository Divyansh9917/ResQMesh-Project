const crypto = require("crypto");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { redisClient } = require("../config/redis");
const env = require("../config/env");
const {
  COLLECTIONS,
  JOB_STATUS,
  OUTBOX_STATUS,
  OUTBOX_EVENT_TYPES,
  JOB_STREAM,
  EVENTS_STREAM,
  OUTBOX_LOCK_KEY,
} = require("../config/constants");

const RELEASE_LOCK_LUA =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

const OBJECT_ID_HEX_RE = /^[0-9a-fA-F]{24}$/;
const TERMINAL_OR_CANCELLED = [
  JOB_STATUS.CANCELLED,
  JOB_STATUS.COMPLETED,
  JOB_STATUS.FAILED,
];

async function acquireOutboxLock(token, ttlMs) {
  const res = await redisClient.set(
    OUTBOX_LOCK_KEY,
    token,
    "NX",
    "PX",
    ttlMs
  );
  return res === "OK";
}

async function releaseOutboxLock(token) {
  return redisClient.eval(RELEASE_LOCK_LUA, 1, OUTBOX_LOCK_KEY, token);
}

async function publishPendingOutboxEvents(batchSize = env.outboxBatchSize) {
  const token = crypto.randomUUID();
  let acquired = false;

  try {
    acquired = await acquireOutboxLock(token, env.outboxLockTtlMs);
  } catch (err) {
    console.warn(
      "[Outbox] Redis unavailable; skipping publish tick:",
      err.message
    );
    return { published: 0, skippedRedisDown: true };
  }

  if (!acquired) {
    return { published: 0, skippedLocked: true };
  }

  let published = 0;

  try {
    const db = getDB();
    const outboxEvents = db.collection(COLLECTIONS.OUTBOX_EVENTS);
    const jobs = db.collection(COLLECTIONS.JOBS);

    const pendingEvents = await outboxEvents
      .find({ status: OUTBOX_STATUS.PENDING })
      .sort({ createdAt: 1 })
      .limit(batchSize)
      .toArray();

    for (const event of pendingEvents) {
      const payload = event.payload || {};

      try {
        let streamId = null;

        if (event.eventType === OUTBOX_EVENT_TYPES.JOB_CREATED) {
          const createdAtIso = event.createdAt
            ? new Date(event.createdAt).toISOString()
            : new Date().toISOString();

          streamId = await redisClient.xadd(
            EVENTS_STREAM,
            "*",
            "eventId",
            event._id.toString(),
            "eventType",
            OUTBOX_EVENT_TYPES.JOB_CREATED,
            "jobId",
            String(payload.jobId || event.aggregateId),
            "type",
            String(payload.type || ""),
            "priority",
            String(payload.priority !== undefined ? payload.priority : 3),
            "scheduledAt",
            String(payload.scheduledAt || createdAtIso),
            "createdAt",
            createdAtIso
          );
        } else if (
          event.eventType === OUTBOX_EVENT_TYPES.JOB_DISPATCH_REQUESTED
        ) {
          const rawJobId = String(payload.jobId || event.aggregateId || "");
          let job = null;
          if (OBJECT_ID_HEX_RE.test(rawJobId) && ObjectId.isValid(rawJobId)) {
            job = await jobs.findOne({ _id: new ObjectId(rawJobId) });
          }

          if (!job || TERMINAL_OR_CANCELLED.includes(job.status)) {
            const skippedReason = `job_${job ? job.status : "missing"}`;
            await outboxEvents.updateOne(
              { _id: event._id, status: OUTBOX_STATUS.PENDING },
              {
                $set: {
                  status: OUTBOX_STATUS.PUBLISHED,
                  skippedReason,
                  publishedAt: new Date(),
                  lastError: null,
                },
              }
            );
            published += 1;
            console.log(
              `[Outbox] Skipped JOB_DISPATCH_REQUESTED ${event._id} (${skippedReason})`
            );
            continue;
          }

          streamId = await redisClient.xadd(
            JOB_STREAM,
            "*",
            "jobId",
            String(payload.jobId),
            "type",
            String(payload.type),
            "priority",
            String(payload.priority),
            "attempt",
            String(payload.attempt || 0),
            "outboxEventId",
            event._id.toString(),
            "publishedAt",
            new Date().toISOString()
          );
        } else {
          // Unknown event type — record error cleanly without crashing loop.
          await outboxEvents.updateOne(
            { _id: event._id, status: OUTBOX_STATUS.PENDING },
            {
              $inc: { publishAttempts: 1 },
              $set: {
                lastError: `Unsupported outbox eventType: ${event.eventType}`.slice(
                  0,
                  500
                ),
              },
            }
          );
          continue;
        }

        await outboxEvents.updateOne(
          { _id: event._id, status: OUTBOX_STATUS.PENDING },
          {
            $set: {
              status: OUTBOX_STATUS.PUBLISHED,
              streamId,
              publishedAt: new Date(),
              lastError: null,
            },
          }
        );

        published += 1;
        console.log(
          `[Outbox] Published ${event.eventType} (${event._id}) -> streamId=${streamId}`
        );
      } catch (err) {
        const errorMessage = String(err && err.message ? err.message : err).slice(
          0,
          500
        );
        console.error(
          `[Outbox] Failed to publish ${event.eventType} (${event._id}):`,
          errorMessage
        );
        await outboxEvents.updateOne(
          { _id: event._id, status: OUTBOX_STATUS.PENDING },
          {
            $inc: { publishAttempts: 1 },
            $set: { lastError: errorMessage },
          }
        );
        break;
      }
    }

    return { published, skippedRedisDown: false };
  } finally {
    await releaseOutboxLock(token).catch((err) => {
      console.warn("[Outbox] Failed to release lock:", err.message);
    });
  }
}

module.exports = {
  acquireOutboxLock,
  releaseOutboxLock,
  publishPendingOutboxEvents,
};
