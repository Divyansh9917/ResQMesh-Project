const { connectDB, getDB, getClient, closeDB } = require("../config/db");
const { COLLECTIONS, JOB_STATUS, OUTBOX_STATUS } = require("../models/constants");

async function run() {
  await connectDB();
  const db = getDB();
  const jobs = db.collection(COLLECTIONS.JOBS);
  const outboxEvents = db.collection(COLLECTIONS.OUTBOX_EVENTS);
  const session = getClient().startSession();

  const rollbackTestId = `day8-rollback-${Date.now()}`;
  let insertedJobId = null;
  let abortedAsExpected = false;

  try {
    try {
      await session.withTransaction(async () => {
        const now = new Date();
        const insertResult = await jobs.insertOne(
          {
            type: "data_sync",
            payload: { rollbackTestId },
            priority: 3,
            status: JOB_STATUS.PENDING,
            attempts: 0,
            maxAttempts: 3,
            scheduledAt: now,
            workerId: null,
            lastError: null,
            result: null,
            createdAt: now,
            updatedAt: now,
          },
          { session }
        );
        insertedJobId = insertResult.insertedId;

        // Intentionally throw before inserting the outbox event to force abort.
        throw new Error("Simulated failure before outbox insert");
      });
    } catch (err) {
      if (err.message === "Simulated failure before outbox insert") {
        abortedAsExpected = true;
      } else {
        throw err;
      }
    }

    const jobCount = await jobs.countDocuments({
      "payload.rollbackTestId": rollbackTestId,
    });
    const outboxCount = insertedJobId
      ? await outboxEvents.countDocuments({
          aggregateId: insertedJobId.toString(),
          status: OUTBOX_STATUS.PENDING,
        })
      : 0;

    if (abortedAsExpected && jobCount === 0 && outboxCount === 0) {
      console.log(
        `[PASS] Transaction Rollback Verified (aborted=${abortedAsExpected}, jobsCount=${jobCount}, outboxCount=${outboxCount})`
      );
      return;
    }

    console.error(
      `[FAIL] Transaction Rollback Failed (aborted=${abortedAsExpected}, jobsCount=${jobCount}, outboxCount=${outboxCount})`
    );
    process.exitCode = 1;
  } finally {
    await session.endSession();
    await closeDB();
  }
}

run().catch((err) => {
  console.error("[FAIL] testDay8TransactionRollback error:", err);
  process.exit(1);
});
