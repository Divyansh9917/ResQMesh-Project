const { ObjectId } = require("mongodb");
const env = require("../config/env");
const { getDB } = require("../config/db");
const {
  COLLECTIONS,
  JOB_STATUS,
  JOB_STREAM,
  WORKER_GROUP,
  EFFECT_KEY_PREFIX,
} = require("../config/constants");
const { executeHandler } = require("../handlers");
const { setWorkerCurrentJob } = require("./workerRegistry");
const {
  calculateBackoffMs,
  isRetryableError,
} = require("../utils/retryPolicy");
const { pushToDlq } = require("./dlqService");

const CLAIMABLE_STATUSES = [
  JOB_STATUS.PENDING,
  JOB_STATUS.QUEUED,
  JOB_STATUS.RETRYING,
];

const OBJECT_ID_HEX_RE = /^[0-9a-fA-F]{24}$/;

function sanitizeErrorMessage(err) {
  const raw = err && err.message ? String(err.message) : "Unknown execution error";
  return raw.slice(0, 500);
}

async function ackMessage(cmdRedis, messageId) {
  await cmdRedis.xack(JOB_STREAM, WORKER_GROUP, messageId);
}

async function processMessage({
  workerId,
  messageId,
  data,
  cmdRedis,
  activeJobRef = { current: null },
  jobLeaseMs = env.jobLeaseMs,
}) {
  const rawJobId = data ? data.jobId : null;

  if (
    typeof rawJobId !== "string" ||
    !OBJECT_ID_HEX_RE.test(rawJobId) ||
    !ObjectId.isValid(rawJobId)
  ) {
    console.warn(
      `[Worker ${workerId}] Poison message ${messageId} with invalid jobId="${rawJobId}". Acknowledging and skipping.`
    );
    await ackMessage(cmdRedis, messageId);
    return { status: "poison", messageId };
  }

  const jobObjectId = new ObjectId(rawJobId);
  const db = getDB();
  const jobs = db.collection(COLLECTIONS.JOBS);
  const attempts = db.collection(COLLECTIONS.JOB_ATTEMPTS);
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + jobLeaseMs);

  // Atomic claim with lease prevents duplicate execution across concurrent workers.
  const claimedJob = await jobs.findOneAndUpdate(
    { _id: jobObjectId, status: { $in: CLAIMABLE_STATUSES } },
    {
      $set: {
        status: JOB_STATUS.RUNNING,
        workerId,
        leaseExpiresAt,
        updatedAt: now,
      },
      $inc: { attempts: 1 },
    },
    { returnDocument: "after" }
  );

  if (!claimedJob) {
    console.log(
      `[Worker ${workerId}] Duplicate or non-claimable job ${rawJobId} (msg ${messageId}). Acknowledging and skipping.`
    );
    await ackMessage(cmdRedis, messageId);
    return { status: "skipped", jobId: rawJobId, messageId };
  }

  activeJobRef.current = {
    jobId: jobObjectId,
    attemptNumber: claimedJob.attempts,
  };

  const effectKey = claimedJob.idempotencyKey
    ? `key:${claimedJob.idempotencyKey}`
    : `job:${jobObjectId.toString()}`;
  const effectRedisKey = `${EFFECT_KEY_PREFIX}${effectKey}`;

  const startTime = new Date();
  let attemptId = null;

  try {
    const attemptInsert = await attempts.insertOne({
      jobId: jobObjectId,
      workerId,
      attemptNumber: claimedJob.attempts,
      status: JOB_STATUS.RUNNING,
      startedAt: startTime,
      finishedAt: null,
      durationMs: null,
      error: null,
    });
    attemptId = attemptInsert.insertedId;

    await setWorkerCurrentJob(workerId, jobObjectId);

    // Idempotent side-effect guard: check if this effect was already executed.
    let result = null;
    const cachedRaw = await cmdRedis.get(effectRedisKey);
    if (cachedRaw) {
      result = JSON.parse(cachedRaw);
      console.log(
        `[Worker ${workerId}] Idempotent effect hit for ${effectKey}; skipping duplicate side effect`
      );
    } else {
      console.log(
        `[Worker ${workerId}] Executing job ${rawJobId} (type=${claimedJob.type}, attempt=${claimedJob.attempts}/${claimedJob.maxAttempts})`
      );

      result = await executeHandler(claimedJob, {
        attemptNumber: claimedJob.attempts,
        effectKey,
      });

      // Persist successful effect result once (NX + TTL) — never cache failures.
      await cmdRedis.set(
        effectRedisKey,
        JSON.stringify(result),
        "NX",
        "EX",
        env.effectTtlSeconds
      );
    }

    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startTime.getTime();

    // Fencing check: only finalize if this worker still holds this exact attempt.
    const updateResult = await jobs.updateOne(
      {
        _id: jobObjectId,
        status: JOB_STATUS.RUNNING,
        workerId,
        attempts: claimedJob.attempts,
      },
      {
        $set: {
          status: JOB_STATUS.COMPLETED,
          result,
          lastError: null,
          nextRetryAt: null,
          leaseExpiresAt: null,
          updatedAt: finishedAt,
        },
      }
    );

    if (updateResult.matchedCount === 0) {
      console.warn(
        `[Worker ${workerId}] Fencing check rejected stale write for job ${jobObjectId} (already reclaimed)`
      );
      return { status: "fenced", jobId: rawJobId, workerId };
    }

    await attempts.updateOne(
      { _id: attemptId },
      {
        $set: {
          status: JOB_STATUS.COMPLETED,
          finishedAt,
          durationMs,
          error: null,
        },
      }
    );

    console.log(
      `[Worker ${workerId}] Completed job ${rawJobId} in ${durationMs}ms`
    );
    return { status: "completed", jobId: rawJobId, workerId, durationMs };
  } catch (err) {
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startTime.getTime();
    const errorMessage = sanitizeErrorMessage(err);
    const retryable = isRetryableError(err);
    const maxAttempts =
      typeof claimedJob.maxAttempts === "number" ? claimedJob.maxAttempts : 3;
    const hasAttemptsLeft = claimedJob.attempts < maxAttempts;

    if (retryable && hasAttemptsLeft) {
      // Case A: Retryable & attempts remain -> exponential backoff with jitter.
      const { delayMs } = calculateBackoffMs(
        claimedJob.attempts,
        env.retryBaseDelayMs,
        env.retryMaxDelayMs
      );
      const nextRetryAt = new Date(finishedAt.getTime() + delayMs);

      const updateResult = await jobs.updateOne(
        {
          _id: jobObjectId,
          status: JOB_STATUS.RUNNING,
          workerId,
          attempts: claimedJob.attempts,
        },
        {
          $set: {
            status: JOB_STATUS.RETRYING,
            scheduledAt: nextRetryAt,
            nextRetryAt,
            lastError: errorMessage,
            lastBackoffMs: delayMs,
            workerId: null,
            leaseExpiresAt: null,
            updatedAt: finishedAt,
          },
        }
      );

      if (updateResult.matchedCount === 0) {
        console.warn(
          `[Worker ${workerId}] Fencing check rejected stale retry write for job ${jobObjectId} (already reclaimed)`
        );
        return { status: "fenced", jobId: rawJobId, workerId };
      }

      if (attemptId) {
        await attempts.updateOne(
          { _id: attemptId },
          {
            $set: {
              status: JOB_STATUS.FAILED,
              finishedAt,
              durationMs,
              error: errorMessage,
              retryScheduledAt: nextRetryAt,
              backoffMs: delayMs,
            },
          }
        );
      }

      console.warn(
        `[Worker ${workerId}] Job ${jobObjectId} failed (attempt ${claimedJob.attempts}/${maxAttempts}). Retrying in ${delayMs}ms`
      );
      return {
        status: "retrying",
        jobId: rawJobId,
        workerId,
        error: errorMessage,
        delayMs,
      };
    }

    // Case B: Exhausted OR non-retryable -> terminal failed + Dead Letter Queue.
    const reason = retryable ? "max_attempts_exhausted" : "non_retryable_error";

    const updateResult = await jobs.updateOne(
      {
        _id: jobObjectId,
        status: JOB_STATUS.RUNNING,
        workerId,
        attempts: claimedJob.attempts,
      },
      {
        $set: {
          status: JOB_STATUS.FAILED,
          lastError: errorMessage,
          dlqReason: reason,
          nextRetryAt: null,
          leaseExpiresAt: null,
          updatedAt: finishedAt,
        },
      }
    );

    if (updateResult.matchedCount === 0) {
      console.warn(
        `[Worker ${workerId}] Fencing check rejected stale failure write for job ${jobObjectId} (already reclaimed)`
      );
      return { status: "fenced", jobId: rawJobId, workerId };
    }

    if (attemptId) {
      await attempts.updateOne(
        { _id: attemptId },
        {
          $set: {
            status: JOB_STATUS.FAILED,
            finishedAt,
            durationMs,
            error: errorMessage,
          },
        }
      );
    }

    const dlqStreamId = await pushToDlq({
      job: claimedJob,
      reason,
      errorMessage,
      workerId,
      cmdRedis,
    });

    if (dlqStreamId) {
      await jobs.updateOne(
        { _id: jobObjectId },
        { $set: { dlqStreamId, updatedAt: new Date() } }
      );
    }

    console.error(
      `[Worker ${workerId}] Permanently failed job ${rawJobId} in ${durationMs}ms (${reason}): ${errorMessage}`
    );
    return {
      status: "failed",
      jobId: rawJobId,
      workerId,
      reason,
      error: errorMessage,
    };
  } finally {
    activeJobRef.current = null;
    await setWorkerCurrentJob(workerId, null).catch((err) => {
      console.error(
        `[Worker ${workerId}] Failed to clear currentJobId:`,
        err.message
      );
    });
    await ackMessage(cmdRedis, messageId);
  }
}

module.exports = {
  processMessage,
};
