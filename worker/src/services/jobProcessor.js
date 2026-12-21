const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const {
  COLLECTIONS,
  JOB_STATUS,
  JOB_STREAM,
  WORKER_GROUP,
} = require("../config/constants");
const { executeHandler } = require("../handlers");
const { setWorkerCurrentJob } = require("./workerRegistry");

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

async function processMessage({ workerId, messageId, data, cmdRedis }) {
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

  // Atomic claim prevents duplicate execution across concurrent workers.
  const claimedJob = await jobs.findOneAndUpdate(
    { _id: jobObjectId, status: { $in: CLAIMABLE_STATUSES } },
    {
      $set: { status: JOB_STATUS.RUNNING, workerId, updatedAt: now },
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

    console.log(
      `[Worker ${workerId}] Executing job ${rawJobId} (type=${claimedJob.type}, attempt=${claimedJob.attempts})`
    );

    const result = await executeHandler(claimedJob);
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startTime.getTime();

    await Promise.all([
      jobs.updateOne(
        { _id: jobObjectId },
        {
          $set: {
            status: JOB_STATUS.COMPLETED,
            result,
            lastError: null,
            updatedAt: finishedAt,
          },
        }
      ),
      attempts.updateOne(
        { _id: attemptId },
        {
          $set: {
            status: JOB_STATUS.COMPLETED,
            finishedAt,
            durationMs,
            error: null,
          },
        }
      ),
    ]);

    console.log(
      `[Worker ${workerId}] Completed job ${rawJobId} in ${durationMs}ms`
    );
    return { status: "completed", jobId: rawJobId, workerId, durationMs };
  } catch (err) {
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startTime.getTime();
    const errorMessage = sanitizeErrorMessage(err);

    // Day 7 hook: retry with exponential backoff & DLQ
    const updates = [
      jobs.updateOne(
        { _id: jobObjectId },
        {
          $set: {
            status: JOB_STATUS.FAILED,
            lastError: errorMessage,
            updatedAt: finishedAt,
          },
        }
      ),
    ];

    if (attemptId) {
      updates.push(
        attempts.updateOne(
          { _id: attemptId },
          {
            $set: {
              status: JOB_STATUS.FAILED,
              finishedAt,
              durationMs,
              error: errorMessage,
            },
          }
        )
      );
    }

    await Promise.all(updates);

    console.error(
      `[Worker ${workerId}] Failed job ${rawJobId} in ${durationMs}ms: ${errorMessage}`
    );
    return { status: "failed", jobId: rawJobId, workerId, error: errorMessage };
  } finally {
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
