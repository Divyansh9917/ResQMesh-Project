const crypto = require("crypto");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { redisClient } = require("../config/redis");
const env = require("../config/env");
const {
  COLLECTIONS,
  JOB_STATUS,
  WORKER_STATUS,
  JOB_STREAM,
  DLQ_STREAM,
  WORKER_GROUP,
  RECOVERY_LOCK_KEY,
} = require("../config/constants");

const RELEASE_LOCK_LUA =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

const OBJECT_ID_HEX_RE = /^[0-9a-fA-F]{24}$/;
const TERMINAL_STATUSES = [
  JOB_STATUS.COMPLETED,
  JOB_STATUS.FAILED,
  JOB_STATUS.CANCELLED,
];

function parseStreamFields(fieldsArray) {
  const result = {};
  if (!Array.isArray(fieldsArray)) return result;
  for (let i = 0; i < fieldsArray.length; i += 2) {
    result[fieldsArray[i]] = fieldsArray[i + 1];
  }
  return result;
}

async function acquireRecoveryLock(token, ttlMs) {
  const res = await redisClient.set(
    RECOVERY_LOCK_KEY,
    token,
    "NX",
    "PX",
    ttlMs
  );
  return res === "OK";
}

async function releaseRecoveryLock(token) {
  return redisClient.eval(RELEASE_LOCK_LUA, 1, RECOVERY_LOCK_KEY, token);
}

async function logIncident({ type, severity, description, metadata = {} }) {
  const now = new Date();
  const shortRandom = crypto.randomBytes(3).toString("hex");
  const incident = {
    incidentId: `INC-${Date.now()}-${shortRandom}`,
    type,
    severity,
    description,
    status: "open",
    metadata,
    aiSummary: null,
    recommendations: [],
    createdAt: now,
    updatedAt: now,
  };

  await getDB().collection(COLLECTIONS.INCIDENTS).insertOne(incident);
  return incident;
}

async function detectStaleWorkers(heartbeatTimeoutMs = env.heartbeatTimeoutMs) {
  const workers = getDB().collection(COLLECTIONS.WORKERS);
  const cutoff = new Date(Date.now() - heartbeatTimeoutMs);
  const staleWorkers = [];

  while (true) {
    const now = new Date();
    const worker = await workers.findOneAndUpdate(
      {
        status: WORKER_STATUS.ACTIVE,
        lastHeartbeatAt: { $lte: cutoff },
      },
      {
        $set: {
          status: WORKER_STATUS.STALE,
          currentJobId: null,
          updatedAt: now,
        },
      },
      { returnDocument: "after" }
    );

    if (!worker) break;

    staleWorkers.push(worker);
    console.warn(`[Recovery] Marked worker ${worker.workerId} as stale`);

    await logIncident({
      type: "worker_failure",
      severity: "high",
      description: `Worker ${worker.workerId} missed heartbeat timeout (${heartbeatTimeoutMs}ms) and was marked stale.`,
      metadata: {
        workerId: worker.workerId,
        lastHeartbeatAt: worker.lastHeartbeatAt,
        heartbeatTimeoutMs,
      },
    });
  }

  return staleWorkers;
}

async function recoverExpiredLeaseJobs() {
  const db = getDB();
  const jobs = db.collection(COLLECTIONS.JOBS);
  const attempts = db.collection(COLLECTIONS.JOB_ATTEMPTS);
  const now = new Date();

  const expiredCandidates = await jobs
    .find({
      status: JOB_STATUS.RUNNING,
      leaseExpiresAt: { $lte: now },
    })
    .toArray();

  const recoveredJobs = [];

  for (const candidate of expiredCandidates) {
    const maxAttempts =
      typeof candidate.maxAttempts === "number" ? candidate.maxAttempts : 3;
    const exhausted = candidate.attempts >= maxAttempts;
    const updateTime = new Date();

    const updateSet = exhausted
      ? {
          status: JOB_STATUS.FAILED,
          workerId: null,
          leaseExpiresAt: null,
          lastError: "Worker lease expired and max attempts exhausted",
          updatedAt: updateTime,
        }
      : {
          status: JOB_STATUS.PENDING,
          workerId: null,
          leaseExpiresAt: null,
          scheduledAt: updateTime,
          lastError: "Recovered after worker lease expiration",
          updatedAt: updateTime,
        };

    // Atomic fenced claim matching exact worker + attempt prevents double recovery.
    const previousJob = await jobs.findOneAndUpdate(
      {
        _id: candidate._id,
        status: JOB_STATUS.RUNNING,
        workerId: candidate.workerId,
        attempts: candidate.attempts,
        leaseExpiresAt: { $lte: now },
      },
      { $set: updateSet },
      { returnDocument: "before" }
    );

    if (!previousJob) continue;

    const prevWorkerId = previousJob.workerId;

    // Close out the dead worker's unfinished attempt record.
    const activeAttempt = await attempts.findOne({
      jobId: previousJob._id,
      attemptNumber: previousJob.attempts,
      status: JOB_STATUS.RUNNING,
    });

    if (activeAttempt) {
      const startedAt = activeAttempt.startedAt
        ? new Date(activeAttempt.startedAt).getTime()
        : updateTime.getTime();
      await attempts.updateOne(
        { _id: activeAttempt._id },
        {
          $set: {
            status: JOB_STATUS.FAILED,
            finishedAt: updateTime,
            durationMs: Math.max(0, updateTime.getTime() - startedAt),
            error: "Worker heartbeat/lease expired before completion",
          },
        }
      );
    }

    if (exhausted) {
      const dlqReason = "lease_expired_max_attempts_exhausted";
      const errorMessage = "Worker lease expired and max attempts exhausted";
      const dlqStreamId = await redisClient.xadd(
        DLQ_STREAM,
        "*",
        "jobId",
        previousJob._id.toString(),
        "type",
        String(previousJob.type),
        "attempts",
        String(previousJob.attempts),
        "maxAttempts",
        String(maxAttempts),
        "reason",
        dlqReason,
        "error",
        errorMessage,
        "workerId",
        String(prevWorkerId || "unknown"),
        "failedAt",
        updateTime.toISOString()
      );

      await jobs.updateOne(
        { _id: previousJob._id },
        {
          $set: {
            dlqReason,
            dlqStreamId,
            updatedAt: new Date(),
          },
        }
      );

      console.warn(
        `[Recovery] Exhausted job ${previousJob._id} moved to DLQ ${dlqStreamId} (attempt ${previousJob.attempts}/${maxAttempts} expired on ${prevWorkerId})`
      );
      await logIncident({
        type: "job_recovery_exhausted",
        severity: "high",
        description: `Job ${previousJob._id} lease expired on ${prevWorkerId} with max attempts exhausted (${previousJob.attempts}/${maxAttempts}).`,
        metadata: {
          jobId: previousJob._id.toString(),
          previousWorkerId: prevWorkerId,
          attempts: previousJob.attempts,
          maxAttempts,
          dlqReason,
          dlqStreamId,
        },
      });
    } else {
      console.warn(
        `[Recovery] Requeued stuck job ${previousJob._id} (attempt ${previousJob.attempts}/${maxAttempts} expired on ${prevWorkerId})`
      );
      await logIncident({
        type: "job_recovered",
        severity: "medium",
        description: `Stuck job ${previousJob._id} requeued after lease expiration on ${prevWorkerId} (attempt ${previousJob.attempts}/${maxAttempts}).`,
        metadata: {
          jobId: previousJob._id.toString(),
          previousWorkerId: prevWorkerId,
          attempts: previousJob.attempts,
          maxAttempts,
        },
      });
    }

    recoveredJobs.push({
      jobId: previousJob._id.toString(),
      previousWorkerId: prevWorkerId,
      exhausted,
    });
  }

  return recoveredJobs;
}

async function sweepStalePendingStreamMessages(
  pelClaimIdleMs = env.pelClaimIdleMs
) {
  const jobs = getDB().collection(COLLECTIONS.JOBS);

  // Snapshot original owners before XAUTOCLAIM reassigns them to recovery-sweeper.
  const pendingDetails = await redisClient.xpending(
    JOB_STREAM,
    WORKER_GROUP,
    "-",
    "+",
    50
  );
  const originalConsumerByMsgId = new Map();
  for (const entry of pendingDetails || []) {
    originalConsumerByMsgId.set(entry[0], entry[1]);
  }

  const claimResult = await redisClient.xautoclaim(
    JOB_STREAM,
    WORKER_GROUP,
    "recovery-sweeper",
    pelClaimIdleMs,
    "0-0",
    "COUNT",
    20
  );

  const rawEntries = Array.isArray(claimResult) ? claimResult[1] || [] : [];
  let ackedCount = 0;

  for (const [messageId, fieldsArray] of rawEntries) {
    const data = parseStreamFields(fieldsArray);
    const rawJobId = data.jobId;
    const originalConsumer = originalConsumerByMsgId.get(messageId) || null;

    if (
      typeof rawJobId !== "string" ||
      !OBJECT_ID_HEX_RE.test(rawJobId) ||
      !ObjectId.isValid(rawJobId)
    ) {
      await redisClient.xack(JOB_STREAM, WORKER_GROUP, messageId);
      ackedCount += 1;
      continue;
    }

    const jobObjectId = new ObjectId(rawJobId);
    const job = await jobs.findOne({ _id: jobObjectId });

    if (!job || TERMINAL_STATUSES.includes(job.status)) {
      await redisClient.xack(JOB_STREAM, WORKER_GROUP, messageId);
      ackedCount += 1;
      continue;
    }

    if (job.status === JOB_STATUS.QUEUED) {
      const now = new Date();
      await jobs.updateOne(
        { _id: jobObjectId, status: JOB_STATUS.QUEUED },
        {
          $set: { status: JOB_STATUS.PENDING, updatedAt: now },
          $unset: { queuedAt: "" },
        }
      );
      await redisClient.xack(JOB_STREAM, WORKER_GROUP, messageId);
      ackedCount += 1;
      console.warn(
        `[Recovery] Reset stale queued job ${rawJobId} -> pending and ACKed msg ${messageId}`
      );
      continue;
    }

    if (job.status === JOB_STATUS.PENDING) {
      await redisClient.xack(JOB_STREAM, WORKER_GROUP, messageId);
      ackedCount += 1;
      console.log(
        `[Recovery] ACKed stale PEL msg ${messageId} for already-requeued job ${rawJobId}`
      );
      continue;
    }

    if (job.status === JOB_STATUS.RUNNING) {
      const now = new Date();
      const leaseExpired = !job.leaseExpiresAt || job.leaseExpiresAt <= now;
      const ownedByDifferentWorker =
        Boolean(job.workerId) &&
        Boolean(originalConsumer) &&
        job.workerId !== originalConsumer;

      if (leaseExpired || ownedByDifferentWorker) {
        await redisClient.xack(JOB_STREAM, WORKER_GROUP, messageId);
        ackedCount += 1;
        console.log(
          `[Recovery] ACKed stale PEL msg ${messageId} for job ${rawJobId} (leaseExpired=${leaseExpired}, reassigned=${ownedByDifferentWorker})`
        );
      }
    }
  }

  return { claimed: rawEntries.length, acked: ackedCount };
}

async function runRecoveryCycle() {
  const token = crypto.randomUUID();
  let acquired = false;
  try {
    acquired = await acquireRecoveryLock(token, env.recoveryLockTtlMs);
  } catch (err) {
    console.warn(
      "[Recovery] Redis unavailable; skipping recovery cycle:",
      err.message
    );
    return { skipped: true, reason: "redis_unavailable" };
  }

  if (!acquired) {
    return { skipped: true };
  }

  try {
    const staleWorkers = await detectStaleWorkers(env.heartbeatTimeoutMs);
    const recoveredJobs = await recoverExpiredLeaseJobs();
    let pelSweep = { claimed: 0, acked: 0 };
    try {
      pelSweep = await sweepStalePendingStreamMessages(env.pelClaimIdleMs);
    } catch (err) {
      console.warn(
        "[Recovery] Redis PEL sweep unavailable this cycle:",
        err.message
      );
    }

    return {
      skipped: false,
      staleWorkers: staleWorkers.length,
      recoveredJobs: recoveredJobs.length,
      pelSweep,
    };
  } finally {
    await releaseRecoveryLock(token).catch((err) => {
      console.error("[Recovery] Failed to release lock:", err.message);
    });
  }
}

module.exports = {
  acquireRecoveryLock,
  releaseRecoveryLock,
  logIncident,
  detectStaleWorkers,
  recoverExpiredLeaseJobs,
  sweepStalePendingStreamMessages,
  runRecoveryCycle,
};
