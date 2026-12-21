const crypto = require("crypto");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(minMs = 400, maxMs = 1200) {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

// Explicit allowlisted handler registry.
// Workers never execute arbitrary code or shell commands from job payloads.
const HANDLERS = {
  async report_generation(payload = {}) {
    await sleep(randomDelay(500, 1100));
    const reportId = payload.reportId || payload.report || "rpt-default";
    const format = payload.format || "pdf";
    return {
      reportId,
      format,
      fileSizeKb: Math.floor(Math.random() * 900) + 100,
      generatedAt: new Date().toISOString(),
    };
  },

  async email_send(payload = {}) {
    await sleep(randomDelay(400, 900));
    return {
      delivered: true,
      recipient: payload.to || "unknown@example.com",
      messageId: `msg-${crypto.randomUUID()}`,
    };
  },

  async notification_send(payload = {}) {
    await sleep(randomDelay(400, 800));
    return {
      notified: true,
      channel: payload.channel || "push",
    };
  },

  async data_sync(payload = {}) {
    await sleep(randomDelay(600, 1200));
    return {
      syncedRecords:
        typeof payload.recordCount === "number" ? payload.recordCount : 250,
      source: payload.source || "primary-db",
      syncedAt: new Date().toISOString(),
    };
  },

  async file_processing(payload = {}) {
    await sleep(randomDelay(500, 1000));
    return {
      processed: true,
      fileName: payload.fileName || "unnamed-file.dat",
    };
  },

  async simulated_failure(payload = {}) {
    await sleep(randomDelay(400, 700));
    throw new Error(payload.errorMessage || "Simulated job execution failure");
  },
};

async function executeHandler(job) {
  const handler = Object.prototype.hasOwnProperty.call(HANDLERS, job.type)
    ? HANDLERS[job.type]
    : null;

  if (!handler) {
    throw new Error(`Unsupported job type: ${job.type}`);
  }

  return handler(job.payload || {});
}

module.exports = {
  executeHandler,
  ALLOWED_HANDLERS: Object.keys(HANDLERS),
};
