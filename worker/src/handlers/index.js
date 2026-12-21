const crypto = require("crypto");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(minMs = 400, maxMs = 1200) {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

function clampSimulatedDelay(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(Math.max(Math.floor(num), 0), 30000);
}

// Explicit allowlisted handler registry.
// Workers never execute arbitrary code or shell commands from job payloads.
const HANDLERS = {
  async report_generation(payload = {}, context = {}) {
    const customDelay = clampSimulatedDelay(payload.simulateDelayMs);
    await sleep(customDelay !== null ? customDelay : randomDelay(500, 1100));
    const reportId = payload.reportId || payload.report || "rpt-default";
    const format = payload.format || "pdf";
    return {
      reportId,
      format,
      fileSizeKb: Math.floor(Math.random() * 900) + 100,
      generatedAt: new Date().toISOString(),
      effectKey: context.effectKey || null,
    };
  },

  async email_send(payload = {}, context = {}) {
    await sleep(randomDelay(400, 900));
    return {
      delivered: true,
      recipient: payload.to || "unknown@example.com",
      messageId: `msg-${crypto.randomUUID()}`,
      effectKey: context.effectKey || null,
    };
  },

  async notification_send(payload = {}, context = {}) {
    await sleep(randomDelay(400, 800));
    return {
      notified: true,
      channel: payload.channel || "push",
      effectKey: context.effectKey || null,
    };
  },

  async data_sync(payload = {}, context = {}) {
    await sleep(randomDelay(600, 1200));
    return {
      syncedRecords:
        typeof payload.recordCount === "number" ? payload.recordCount : 250,
      source: payload.source || "primary-db",
      syncedAt: new Date().toISOString(),
      effectKey: context.effectKey || null,
    };
  },

  async file_processing(payload = {}, context = {}) {
    const customDelay = clampSimulatedDelay(payload.simulateDelayMs);
    await sleep(customDelay !== null ? customDelay : randomDelay(500, 1000));
    return {
      processed: true,
      fileName: payload.fileName || "unnamed-file.dat",
      effectKey: context.effectKey || null,
    };
  },

  async simulated_failure(payload = {}, context = {}) {
    await sleep(randomDelay(300, 600));

    if (payload.nonRetryable === true) {
      const err = new Error(
        payload.errorMessage || "Non-retryable simulated failure"
      );
      err.retryable = false;
      throw err;
    }

    if (typeof payload.failUntilAttempt === "number") {
      const attemptNumber = context.attemptNumber || 1;
      if (attemptNumber <= payload.failUntilAttempt) {
        throw new Error(
          `Transient failure on attempt ${attemptNumber} (configured failUntilAttempt=${payload.failUntilAttempt})`
        );
      }
      return {
        recoveredAfterRetries: true,
        attemptNumber,
        completedAt: new Date().toISOString(),
        effectKey: context.effectKey || null,
      };
    }

    throw new Error(payload.errorMessage || "Simulated job execution failure");
  },
};

async function executeHandler(job, context = {}) {
  const handler = Object.prototype.hasOwnProperty.call(HANDLERS, job.type)
    ? HANDLERS[job.type]
    : null;

  if (!handler) {
    const err = new Error(`Unsupported job type: ${job.type}`);
    err.retryable = false;
    throw err;
  }

  return handler(job.payload || {}, context);
}

module.exports = {
  executeHandler,
  ALLOWED_HANDLERS: Object.keys(HANDLERS),
};
