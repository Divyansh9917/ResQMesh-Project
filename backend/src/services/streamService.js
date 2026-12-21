const { redisClient } = require("../config/redis");
const {
  JOB_STREAM,
  WORKER_GROUP,
  DEFAULT_BLOCK_MS,
  DEFAULT_READ_COUNT,
  DEFAULT_CLAIM_IDLE_MS,
} = require("../config/streamConstants");

function parseStreamFields(fieldsArray) {
  const result = {};
  if (!Array.isArray(fieldsArray)) return result;

  for (let i = 0; i < fieldsArray.length; i += 2) {
    result[fieldsArray[i]] = fieldsArray[i + 1];
  }

  return result;
}

async function ensureConsumerGroup({
  stream = JOB_STREAM,
  group = WORKER_GROUP,
  startId = "0",
  client = redisClient,
} = {}) {
  try {
    await client.xgroup("CREATE", stream, group, startId, "MKSTREAM");
    return { created: true, stream, group };
  } catch (err) {
    if (err.message && err.message.includes("BUSYGROUP")) {
      return { created: false, stream, group };
    }
    throw err;
  }
}

async function publishJobToStream(
  { jobId, type, priority, attempt = 0, traceId = "" },
  { stream = JOB_STREAM, client = redisClient } = {}
) {
  const publishedAt = new Date().toISOString();

  return client.xadd(
    stream,
    "*",
    "jobId",
    String(jobId),
    "type",
    String(type),
    "priority",
    String(priority),
    "attempt",
    String(attempt),
    "publishedAt",
    publishedAt,
    "traceId",
    String(traceId)
  );
}

/**
 * Reads new messages from a Redis Stream consumer group.
 * NOTE: Always pass a dedicated duplicated connection (`redisClient.duplicate()`)
 * when using `blockMs > 0` so blocking XREADGROUP calls never stall non-blocking
 * commands on the shared `redisClient`.
 */
async function readJobsFromGroup({
  consumerName,
  stream = JOB_STREAM,
  group = WORKER_GROUP,
  count = DEFAULT_READ_COUNT,
  blockMs = DEFAULT_BLOCK_MS,
  client = redisClient,
}) {
  const response = await client.xreadgroup(
    "GROUP",
    group,
    consumerName,
    "COUNT",
    count,
    "BLOCK",
    blockMs,
    "STREAMS",
    stream,
    ">"
  );

  if (!response) return [];

  const messages = [];
  for (const [, entries] of response) {
    for (const [messageId, fieldsArray] of entries) {
      messages.push({
        messageId,
        data: parseStreamFields(fieldsArray),
      });
    }
  }

  return messages;
}

async function acknowledgeMessage({
  messageId,
  stream = JOB_STREAM,
  group = WORKER_GROUP,
  client = redisClient,
}) {
  return client.xack(stream, group, messageId);
}

async function getPendingSummary({
  stream = JOB_STREAM,
  group = WORKER_GROUP,
  client = redisClient,
} = {}) {
  const [count, minId, maxId, rawConsumers] = await client.xpending(
    stream,
    group
  );

  const consumers = Array.isArray(rawConsumers)
    ? rawConsumers.map(([name, pendingCount]) => ({
        name,
        count: Number(pendingCount),
      }))
    : [];

  return {
    count: Number(count),
    minId: minId || null,
    maxId: maxId || null,
    consumers,
  };
}

async function getPendingDetails({
  stream = JOB_STREAM,
  group = WORKER_GROUP,
  count = 20,
  client = redisClient,
} = {}) {
  const entries = await client.xpending(stream, group, "-", "+", count);

  return entries.map(([messageId, consumer, idleTimeMs, deliveryCount]) => ({
    messageId,
    consumer,
    idleTimeMs: Number(idleTimeMs),
    deliveryCount: Number(deliveryCount),
  }));
}

async function claimStaleMessages({
  consumerName,
  minIdleMs = DEFAULT_CLAIM_IDLE_MS,
  count = 10,
  stream = JOB_STREAM,
  group = WORKER_GROUP,
  startId = "0-0",
  client = redisClient,
}) {
  const result = await client.xautoclaim(
    stream,
    group,
    consumerName,
    minIdleMs,
    startId,
    "COUNT",
    count
  );

  const [nextStartId, rawEntries = [], deletedIds = []] = result;

  const messages = rawEntries.map(([messageId, fieldsArray]) => ({
    messageId,
    data: parseStreamFields(fieldsArray),
  }));

  return {
    nextStartId,
    messages,
    deletedIds,
  };
}

module.exports = {
  parseStreamFields,
  ensureConsumerGroup,
  publishJobToStream,
  readJobsFromGroup,
  acknowledgeMessage,
  getPendingSummary,
  getPendingDetails,
  claimStaleMessages,
};
