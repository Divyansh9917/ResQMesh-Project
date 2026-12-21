function calculateBackoffMs(attemptNumber, baseDelayMs = 1000, maxDelayMs = 10000) {
  const exponent = Math.max(attemptNumber - 1, 0);
  const raw = Math.min(baseDelayMs * (2 ** exponent), maxDelayMs);
  const jitter = Math.floor(Math.random() * Math.floor(raw * 0.25));
  return {
    delayMs: raw + jitter,
    baseBackoffMs: raw,
    jitterMs: jitter,
  };
}

function isRetryableError(err) {
  if (err && err.retryable === false) {
    return false;
  }
  return true;
}

module.exports = {
  calculateBackoffMs,
  isRetryableError,
};
