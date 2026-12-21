const { ALLOWED_JOB_TYPES } = require("../models/constants");

const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validateCreateJobInput(body, headers = {}) {
  const errors = [];

  if (!isPlainObject(body)) {
    return {
      valid: false,
      errors: ["Request body must be a JSON object"],
      data: null,
    };
  }

  // type: required string inside ALLOWED_JOB_TYPES
  const { type, payload, priority, maxAttempts, scheduledAt } = body;
  if (typeof type !== "string" || !ALLOWED_JOB_TYPES.includes(type)) {
    errors.push(
      `type must be one of: ${ALLOWED_JOB_TYPES.join(", ")}`
    );
  }

  // payload: required plain JSON object <= 64 KB
  if (!isPlainObject(payload)) {
    errors.push("payload must be a non-null plain JSON object");
  } else {
    try {
      const sizeBytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
      if (sizeBytes > MAX_PAYLOAD_BYTES) {
        errors.push(`payload size exceeds maximum of ${MAX_PAYLOAD_BYTES} bytes (64 KB)`);
      }
    } catch {
      errors.push("payload must be JSON-serializable");
    }
  }

  // priority: optional integer 1-5 (default 3)
  let resolvedPriority = 3;
  if (priority !== undefined) {
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
      errors.push("priority must be an integer between 1 and 5");
    } else {
      resolvedPriority = priority;
    }
  }

  // maxAttempts: optional integer 1-10 (default 3)
  let resolvedMaxAttempts = 3;
  if (maxAttempts !== undefined) {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
      errors.push("maxAttempts must be an integer between 1 and 10");
    } else {
      resolvedMaxAttempts = maxAttempts;
    }
  }

  // scheduledAt: optional valid ISO date string (default now)
  let resolvedScheduledAt = new Date();
  if (scheduledAt !== undefined) {
    const isoPattern = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;
    if (
      typeof scheduledAt !== "string" ||
      !isoPattern.test(scheduledAt) ||
      Number.isNaN(Date.parse(scheduledAt))
    ) {
      errors.push("scheduledAt must be a valid ISO 8601 date string");
    } else {
      resolvedScheduledAt = new Date(scheduledAt);
    }
  }

  // idempotencyKey: optional non-empty trimmed string (max 128 chars)
  // Accept from either header "idempotency-key" or body.idempotencyKey
  const rawKey =
    headers["idempotency-key"] !== undefined
      ? headers["idempotency-key"]
      : body.idempotencyKey;

  let resolvedIdempotencyKey;
  if (rawKey !== undefined && rawKey !== null) {
    if (typeof rawKey !== "string") {
      errors.push("idempotencyKey must be a string");
    } else {
      const trimmed = rawKey.trim();
      if (trimmed.length === 0) {
        errors.push("idempotencyKey must be a non-empty string when provided");
      } else if (trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
        errors.push(
          `idempotencyKey must not exceed ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`
        );
      } else {
        resolvedIdempotencyKey = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, data: null };
  }

  const data = {
    type,
    payload,
    priority: resolvedPriority,
    maxAttempts: resolvedMaxAttempts,
    scheduledAt: resolvedScheduledAt,
  };

  if (resolvedIdempotencyKey !== undefined) {
    data.idempotencyKey = resolvedIdempotencyKey;
  }

  return { valid: true, errors: [], data };
}

module.exports = {
  validateCreateJobInput,
  MAX_PAYLOAD_BYTES,
  MAX_IDEMPOTENCY_KEY_LENGTH,
};
