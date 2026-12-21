const crypto = require("crypto");
const { getDB } = require("../config/db");
const { COLLECTIONS, DLQ_STREAM } = require("../config/constants");

async function pushToDlq({ job, reason, errorMessage, workerId, cmdRedis }) {
  const failedAt = new Date();
  const jobId = job._id.toString();

  const dlqStreamId = await cmdRedis.xadd(
    DLQ_STREAM,
    "*",
    "jobId",
    jobId,
    "type",
    String(job.type),
    "attempts",
    String(job.attempts),
    "maxAttempts",
    String(job.maxAttempts),
    "reason",
    String(reason),
    "error",
    String(errorMessage),
    "workerId",
    String(workerId),
    "failedAt",
    failedAt.toISOString()
  );

  const shortRandom = crypto.randomBytes(3).toString("hex");
  await getDB().collection(COLLECTIONS.INCIDENTS).insertOne({
    incidentId: `INC-${Date.now()}-${shortRandom}`,
    type: "job_failed_dlq",
    severity: "high",
    description: `Job ${jobId} (${job.type}) moved to DLQ (${reason}): ${errorMessage}`,
    status: "open",
    metadata: {
      jobId,
      type: job.type,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      reason,
      error: errorMessage,
      workerId,
      dlqStreamId,
    },
    aiSummary: null,
    recommendations: [],
    createdAt: failedAt,
    updatedAt: failedAt,
  });

  console.warn(
    `[DLQ] Moved job ${job._id} to ${DLQ_STREAM} (reason=${reason}, streamId=${dlqStreamId})`
  );

  return dlqStreamId;
}

module.exports = {
  pushToDlq,
};
