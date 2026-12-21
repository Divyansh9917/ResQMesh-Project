const { getDB } = require("../config/db");
const { COLLECTIONS, WORKER_STATUS } = require("../config/constants");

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
  markWorkerStopped,
};
