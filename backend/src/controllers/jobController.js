const { validateCreateJobInput } = require("../utils/jobValidator");
const { AppError } = require("../utils/errors");
const jobService = require("../services/jobService");

async function createJob(req, res) {
  const { valid, errors, data } = validateCreateJobInput(req.body, req.headers);
  if (!valid) {
    throw new AppError("Validation failed", 400, errors);
  }

  const { job, created } = await jobService.createJob(data);
  if (created) {
    return res.status(201).json({ data: job });
  }

  return res.status(200).json({ data: job, idempotentReplay: true });
}

async function listJobs(req, res) {
  const { status, type, priority, page, limit } = req.query;
  const { jobs, pagination } = await jobService.listJobs({
    status,
    type,
    priority,
    page,
    limit,
  });

  return res.status(200).json({ data: jobs, pagination });
}

async function getJobById(req, res) {
  const job = await jobService.getJobById(req.params.id);
  return res.status(200).json({ data: job });
}

async function cancelJob(req, res) {
  const job = await jobService.cancelJob(req.params.id);
  return res.status(200).json({ data: job });
}

async function getJobAttempts(req, res) {
  const attempts = await jobService.getJobAttempts(req.params.id);
  return res.status(200).json({ data: attempts });
}

async function getDlqEntries(req, res) {
  const result = await jobService.getDlqEntries({ limit: req.query.limit });
  return res.status(200).json({ data: result });
}

async function replayJob(req, res) {
  const options =
    req.body && typeof req.body === "object" && !Array.isArray(req.body)
      ? { ...req.body }
      : {};

  if (
    req.headers["idempotency-key"] !== undefined &&
    options.idempotencyKey === undefined
  ) {
    options.idempotencyKey = req.headers["idempotency-key"];
  }

  const { job, created, originalJobId } = await jobService.replayJob(
    req.params.id,
    options
  );

  if (created) {
    return res
      .status(201)
      .json({ data: job, originalJobId, replayed: true });
  }

  return res
    .status(200)
    .json({ data: job, originalJobId, idempotentReplay: true });
}

module.exports = {
  createJob,
  listJobs,
  getJobById,
  cancelJob,
  getJobAttempts,
  getDlqEntries,
  replayJob,
};
