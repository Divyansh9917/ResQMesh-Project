const { redisClient, closeRedis } = require("../config/redis");
const { WORKER_GROUP } = require("../config/streamConstants");
const {
  ensureConsumerGroup,
  publishJobToStream,
  readJobsFromGroup,
  acknowledgeMessage,
  getPendingSummary,
  getPendingDetails,
  claimStaleMessages,
} = require("../services/streamService");

const TEST_STREAM = "resqmesh:test:day3";
const TEST_GROUP = WORKER_GROUP;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function report(step, ok, detail) {
  const label = ok ? "PASS" : "FAIL";
  console.log(`[${label}] Step ${step}: ${detail}`);
  if (!ok) {
    throw new Error(`Step ${step} failed: ${detail}`);
  }
}

async function run() {
  const consumerClient = redisClient.duplicate();

  try {
    // Ensure clean starting state for the test stream
    await redisClient.del(TEST_STREAM);

    // 1. Create consumer group and verify idempotency (BUSYGROUP ignored)
    const firstGroup = await ensureConsumerGroup({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    const secondGroup = await ensureConsumerGroup({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    report(
      1,
      firstGroup.created === true && secondGroup.created === false,
      `ensureConsumerGroup created=${firstGroup.created}, idempotentReplay=${!secondGroup.created}`
    );

    // 2. Publish 2 jobs
    const msgId1 = await publishJobToStream(
      {
        jobId: "test-job-1",
        type: "report_generation",
        priority: 4,
        attempt: 1,
        traceId: "trace-1",
      },
      { stream: TEST_STREAM, client: redisClient }
    );
    const msgId2 = await publishJobToStream(
      {
        jobId: "test-job-2",
        type: "email_send",
        priority: 2,
        attempt: 1,
        traceId: "trace-2",
      },
      { stream: TEST_STREAM, client: redisClient }
    );
    const validIds =
      typeof msgId1 === "string" &&
      msgId1.includes("-") &&
      typeof msgId2 === "string" &&
      msgId2.includes("-") &&
      msgId1 !== msgId2;
    report(2, validIds, `published msgId1=${msgId1}, msgId2=${msgId2}`);

    // 3. Consume 1 message as worker-A and 1 as worker-B using duplicated client
    const msgsA = await readJobsFromGroup({
      consumerName: "worker-A",
      stream: TEST_STREAM,
      group: TEST_GROUP,
      count: 1,
      blockMs: 1000,
      client: consumerClient,
    });
    const msgsB = await readJobsFromGroup({
      consumerName: "worker-B",
      stream: TEST_STREAM,
      group: TEST_GROUP,
      count: 1,
      blockMs: 1000,
      client: consumerClient,
    });
    const distributed =
      msgsA.length === 1 &&
      msgsB.length === 1 &&
      msgsA[0].messageId !== msgsB[0].messageId &&
      msgsA[0].data.jobId !== msgsB[0].data.jobId;
    report(
      3,
      distributed,
      `worker-A got ${msgsA[0]?.data.jobId} (${msgsA[0]?.messageId}), worker-B got ${msgsB[0]?.data.jobId} (${msgsB[0]?.messageId})`
    );

    const jobAMsgId = msgsA[0].messageId;
    const jobBMsgId = msgsB[0].messageId;

    // 4. Verify 2 pending messages in PEL
    const summaryBefore = await getPendingSummary({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    const detailsBefore = await getPendingDetails({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    report(
      4,
      summaryBefore.count === 2 && detailsBefore.length === 2,
      `PEL count=${summaryBefore.count}, details=${JSON.stringify(detailsBefore)}`
    );

    // 5. Acknowledge worker-B's message -> pending drops from 2 to 1
    const ackB = await acknowledgeMessage({
      messageId: jobBMsgId,
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    const summaryAfterAckB = await getPendingSummary({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    report(
      5,
      ackB === 1 && summaryAfterAckB.count === 1,
      `ack worker-B=${ackB}, remaining pending=${summaryAfterAckB.count}`
    );

    // 6. Simulate worker-A crash: wait 150ms, reclaim with worker-B (minIdleMs=100)
    await sleep(150);
    const claimed = await claimStaleMessages({
      consumerName: "worker-B",
      minIdleMs: 100,
      count: 10,
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    const detailsAfterClaim = await getPendingDetails({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    const reclaimedEntry = detailsAfterClaim.find(
      (entry) => entry.messageId === jobAMsgId
    );
    const claimOk =
      claimed.messages.length === 1 &&
      claimed.messages[0].messageId === jobAMsgId &&
      reclaimedEntry &&
      reclaimedEntry.consumer === "worker-B" &&
      reclaimedEntry.deliveryCount === 2;
    report(
      6,
      claimOk,
      `reclaimed=${claimed.messages[0]?.messageId} by ${reclaimedEntry?.consumer}, deliveryCount=${reclaimedEntry?.deliveryCount}`
    );

    // 7. Acknowledge reclaimed message as worker-B -> pending drops to 0
    const ackReclaimed = await acknowledgeMessage({
      messageId: jobAMsgId,
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    const summaryFinal = await getPendingSummary({
      stream: TEST_STREAM,
      group: TEST_GROUP,
      client: redisClient,
    });
    report(
      7,
      ackReclaimed === 1 && summaryFinal.count === 0,
      `ack reclaimed=${ackReclaimed}, final pending=${summaryFinal.count}`
    );

    // 8. Clean up test stream
    const deleted = await redisClient.del(TEST_STREAM);
    report(8, deleted === 1, `deleted ${TEST_STREAM} (count=${deleted})`);

    console.log("\nALL DAY 3 REDIS STREAMS TESTS PASSED.");
  } finally {
    await redisClient.del(TEST_STREAM).catch(() => {});
    if (consumerClient.status !== "end") {
      await consumerClient.quit().catch(() => {});
    }
    await closeRedis().catch(() => {});
  }
}

run().catch((err) => {
  console.error("\nTEST HARNESS FAILED:", err.message);
  process.exit(1);
});
