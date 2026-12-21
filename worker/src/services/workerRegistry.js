const { getDB } = require("../config/db");
const { COLLECTIONS, JOB_STATUS, WORKER_STATUS } = require("../config/constants");

async function registerWorker(workerId) {
  const now = new Date();
  await getDB()
    .collection(COLLECTIONS.WORKERS)
    .updateOne(
      { workerId },
      {
        $set: {
          workerId,
          status: WORKER_STATUS.ACTIVE,
          currentJobId: null,
          startedAt: now,
          lastHeartbeatAt: now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );
}

async function setWorkerCurrentJob(workerId, jobId) {
  const now = new Date();
  await getDB()
    .collection(COLLECTIONS.WORKERS)
    .updateOne(
      { workerId },
      {
        $set: {
          currentJobId: jobId,
          lastHeartbeatAt: now,
          updatedAt: now,
        },
      }
    );
}

async function sendHeartbeat({ workerId, activeJob, jobLeaseMs }) {
  const db = getDB();
  const now = new Date();

  const tasks = [
    db.collection(COLLECTIONS.WORKERS).updateOne(
      { workerId },
      {
        $set: {
          status: WORKER_STATUS.ACTIVE,
          lastHeartbeatAt: now,
          currentJobId: activeJob ? activeJob.jobId : null,
          updatedAt: now,
        },
      },
      { upsert: true }
    ),
  ];

  // Fenced lease renewal: only extend if this worker still owns the exact attempt.
  if (activeJob) {
    tasks.push(
      db.collection(COLLECTIONS.JOBS).updateOne(
        {
          _id: activeJob.jobId,
          status: JOB_STATUS.RUNNING,
          workerId,
          attempts: activeJob.attemptNumber,
        },
        {
          $set: {
            leaseExpiresAt: new Date(Date.now() + jobLeaseMs),
            updatedAt: now,
          },
        }
      )
    );
  }

  await Promise.all(tasks);
}

async function markWorkerStopped(workerId) {
  const now = new Date();
  await getDB()
    .collection(COLLECTIONS.WORKERS)
    .updateOne(
      { workerId },
      {
        $set: {
          status: WORKER_STATUS.STOPPED,
          currentJobId: null,
          updatedAt: now,
        },
      }
    );
}

module.exports = {
  registerWorker,
  setWorkerCurrentJob,
  sendHeartbeat,
  markWorkerStopped,
};
