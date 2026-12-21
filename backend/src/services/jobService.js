const { ObjectId } = require("mongodb");
const { getDB, getClient } = require("../config/db");
const { redisClient } = require("../config/redis");
const { DLQ_STREAM } = require("../config/streamConstants");
const { parseStreamFields } = require("./streamService");
const {
  COLLECTIONS,
  JOB_STATUS,
  CANCELLABLE_STATUSES,
  ALLOWED_JOB_TYPES,
  OUTBOX_STATUS,
} = require("../models/constants");
const { AppError } = require("../utils/errors");

const VALID_STATUSES = Object.values(JOB_STATUS);
const OBJECT_ID_HEX_RE = /^[0-9a-fA-F]{24}$/;

function parseObjectId(id) {
  if (typeof id !== "string" || !OBJECT_ID_HEX_RE.test(id) || !ObjectId.isValid(id)) {
    throw new AppError("Invalid job ID format", 400);
  }
  return new ObjectId(id);
}

async function createJob(validatedData) {
  const jobs = getDB().collection(COLLECTIONS.JOBS);

  if (validatedData.idempotencyKey) {
    const existing = await jobs.findOne({
      idempotencyKey: validatedData.idempotencyKey,
    });
    if (existing) {
      return { job: existing, created: false };
    }
  }

  const now = new Date();
  const doc = {
    type: validatedData.type,
    payload: validatedData.payload,
    priority: validatedData.priority,
    status: JOB_STATUS.PENDING,
    attempts: 0,
    maxAttempts: validatedData.maxAttempts,
    scheduledAt: validatedData.scheduledAt,
    workerId: null,
    lastError: null,
    result: null,
    createdAt: now,
    updatedAt: now,
  };

  // CRITICAL: Only attach idempotencyKey when provided so the sparse unique
  // index never indexes null/undefined values.
  if (validatedData.idempotencyKey) {
    doc.idempotencyKey = validatedData.idempotencyKey;
  }

  const db = getDB();
  const outboxEvents = db.collection(COLLECTIONS.OUTBOX_EVENTS);
  const session = getClient().startSession();
  let insertedJob = null;

  try {
    await session.withTransaction(async () => {
      const insertResult = await jobs.insertOne(doc, { session });
      insertedJob = { ...doc, _id: insertResult.insertedId };

      await outboxEvents.insertOne(
        {
          aggregateId: insertResult.insertedId.toString(),
          eventType: "JOB_CREATED",
          payload: {
            jobId: insertResult.insertedId.toString(),
            type: insertedJob.type,
            priority: insertedJob.priority,
            scheduledAt: insertedJob.scheduledAt.toISOString(),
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
    });

    return { job: insertedJob, created: true };
  } catch (err) {
    if (err.code === 11000 && validatedData.idempotencyKey) {
      const existing = await jobs.findOne({
        idempotencyKey: validatedData.idempotencyKey,
      });
      if (existing) {
        return { job: existing, created: false };
      }
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

async function listJobs({ status, type, priority, page, limit } = {}) {
  const filter = {};

  if (status !== undefined && status !== "") {
    if (!VALID_STATUSES.includes(status)) {
      throw new AppError(
        `Invalid status filter. Allowed values: ${VALID_STATUSES.join(", ")}`,
        400
      );
    }
    filter.status = status;
  }

  if (type !== undefined && type !== "") {
    if (!ALLOWED_JOB_TYPES.includes(type)) {
      throw new AppError(
        `Invalid type filter. Allowed values: ${ALLOWED_JOB_TYPES.join(", ")}`,
        400
      );
    }
    filter.type = type;
  }

  if (priority !== undefined && priority !== "") {
    const parsedPriority = Number(priority);
    if (!Number.isInteger(parsedPriority) || parsedPriority < 1 || parsedPriority > 5) {
      throw new AppError("Invalid priority filter. Must be an integer between 1 and 5", 400);
    }
    filter.priority = parsedPriority;
  }

  const resolvedPage =
    page !== undefined && page !== "" ? parseInt(page, 10) : 1;
  const resolvedLimit =
    limit !== undefined && limit !== "" ? parseInt(limit, 10) : 20;

  if (!Number.isInteger(resolvedPage) || resolvedPage < 1) {
    throw new AppError("page must be a positive integer", 400);
  }
  if (!Number.isInteger(resolvedLimit) || resolvedLimit < 1) {
    throw new AppError("limit must be a positive integer", 400);
  }

  const safeLimit = Math.min(resolvedLimit, 100);
  const skip = (resolvedPage - 1) * safeLimit;

  const jobs = getDB().collection(COLLECTIONS.JOBS);
  const [items, total] = await Promise.all([
    jobs
      .find(filter)
      .sort({ priority: -1, createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .toArray(),
    jobs.countDocuments(filter),
  ]);

  return {
    jobs: items,
    pagination: {
      page: resolvedPage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

async function getJobById(id) {
  const objectId = parseObjectId(id);
  const job = await getDB().collection(COLLECTIONS.JOBS).findOne({ _id: objectId });
  if (!job) {
    throw new AppError("Job not found", 404);
  }
  return job;
}

async function cancelJob(id) {
  const objectId = parseObjectId(id);
  const jobs = getDB().collection(COLLECTIONS.JOBS);

  const updated = await jobs.findOneAndUpdate(
    { _id: objectId, status: { $in: CANCELLABLE_STATUSES } },
    { $set: { status: JOB_STATUS.CANCELLED, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  if (updated) {
    return updated;
  }

  const existing = await jobs.findOne({ _id: objectId });
  if (!existing) {
    throw new AppError("Job not found", 404);
  }

  throw new AppError(`Cannot cancel job in '${existing.status}' status`, 409);
}

async function getJobAttempts(id) {
  const objectId = parseObjectId(id);
  await getJobById(id);

  return getDB()
    .collection(COLLECTIONS.JOB_ATTEMPTS)
    .find({ jobId: objectId })
    .sort({ attemptNumber: 1 })
    .toArray();
}

async function getDlqEntries({ limit = 50 } = {}) {
  const resolvedLimit =
    limit !== undefined && limit !== "" ? parseInt(limit, 10) : 50;
  if (!Number.isInteger(resolvedLimit) || resolvedLimit < 1) {
    throw new AppError("limit must be a positive integer", 400);
  }
  const safeLimit = Math.min(resolvedLimit, 200);

  const [streamCount, rawEntries, failedJobs] = await Promise.all([
    redisClient.xlen(DLQ_STREAM),
    redisClient.xrevrange(DLQ_STREAM, "+", "-", "COUNT", safeLimit),
    getDB()
      .collection(COLLECTIONS.JOBS)
      .find({ status: JOB_STATUS.FAILED })
      .sort({ updatedAt: -1 })
      .limit(safeLimit)
      .toArray(),
  ]);

  const entries = (rawEntries || []).map(([streamId, fieldsArray]) => {
    const f = parseStreamFields(fieldsArray);
    return {
      streamId,
      jobId: f.jobId || null,
      type: f.type || null,
      attempts: f.attempts !== undefined ? Number(f.attempts) : null,
      maxAttempts: f.maxAttempts !== undefined ? Number(f.maxAttempts) : null,
      reason: f.reason || null,
      error: f.error || null,
      workerId: f.workerId || null,
      failedAt: f.failedAt || null,
    };
  });

  return {
    streamCount: Number(streamCount) || 0,
    entries,
    failedJobs,
  };
}

module.exports = {
  createJob,
  listJobs,
  getJobById,
  cancelJob,
  getJobAttempts,
  getDlqEntries,
};
