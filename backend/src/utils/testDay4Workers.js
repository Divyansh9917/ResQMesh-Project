const { connectDB, getDB, closeDB } = require("../config/db");
const { closeRedis } = require("../config/redis");
const { COLLECTIONS } = require("../models/constants");
const {
  publishJobToStream,
  getPendingSummary,
} = require("../services/streamService");
const { ObjectId } = require("mongodb");

const API_URL = process.env.API_URL || "http://localhost:5000";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function report(label, ok, detail) {
  console.log(`[${ok ? "PASS" : "FAIL"}] ${label}: ${detail}`);
  return ok;
}

async function createJob(body) {
  const res = await fetch(`${API_URL}/api/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`POST /api/jobs failed (${res.status}): ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function run() {
  let allPassed = true;

  try {
    await connectDB();
    const db = getDB();
    const jobsCol = db.collection(COLLECTIONS.JOBS);
    const attemptsCol = db.collection(COLLECTIONS.JOB_ATTEMPTS);

    const specs = [
      {
        type: "report_generation",
        priority: 4,
        payload: { reportId: "day4-ops-report", format: "pdf" },
      },
      {
        type: "email_send",
        priority: 3,
        payload: { to: "team@resqmesh.local", subject: "Day 4 Test" },
      },
      {
        type: "data_sync",
        priority: 5,
        payload: { source: "crm-prod", recordCount: 420 },
      },
      {
        type: "notification_send",
        priority: 2,
        payload: { channel: "slack", message: "Worker test ping" },
      },
      {
        type: "file_processing",
        priority: 3,
        payload: { fileName: "telemetry-batch-04.csv" },
      },
      {
        type: "simulated_failure",
        priority: 4,
        payload: { errorMessage: "Day 4 controlled failure check" },
      },
    ];

    // 1. Create all 6 jobs via the API
    const createdJobs = [];
    for (const spec of specs) {
      const job = await createJob(spec);
      createdJobs.push(job);
    }
    allPassed =
      report("Setup", createdJobs.length === 6, `Created 6 jobs via ${API_URL}/api/jobs`) &&
      allPassed;

    // 2. Publish all 6 jobIds to resqmesh:jobs:stream + 1 duplicate for job[0]
    const publishPromises = createdJobs.map((job) =>
      publishJobToStream({
        jobId: String(job._id),
        type: job.type,
        priority: job.priority,
        attempt: 0,
        traceId: `day4-${job.type}`,
      })
    );
    publishPromises.push(
      publishJobToStream({
        jobId: String(createdJobs[0]._id),
        type: createdJobs[0].type,
        priority: createdJobs[0].priority,
        attempt: 0,
        traceId: "day4-duplicate-test",
      })
    );
    await Promise.all(publishPromises);
    console.log(
      `Published 7 stream messages (6 unique jobs + 1 duplicate for ${createdJobs[0]._id} [${createdJobs[0].type}])`
    );

    // 3. Wait for workers to finish all 6 jobs (up to 20s)
    const jobIds = createdJobs.map((j) => new ObjectId(String(j._id)));
    let finalJobs = [];
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      finalJobs = await jobsCol.find({ _id: { $in: jobIds } }).toArray();
      const pendingOrRunning = finalJobs.filter(
        (j) => j.status === "pending" || j.status === "queued" || j.status === "running"
      );
      if (pendingOrRunning.length === 0) break;
      await sleep(500);
    }

    // Print execution summary table
    console.log("\nJob Execution Summary:");
    for (const j of finalJobs) {
      const attemptCount = await attemptsCol.countDocuments({ jobId: j._id });
      console.log(
        `  - ${j._id} | type=${j.type.padEnd(18)} | status=${j.status.padEnd(9)} | attempts=${j.attempts} (records=${attemptCount}) | worker=${j.workerId}`
      );
    }
    console.log("");

    // Check 1: 5 valid jobs completed with non-null result & attempts === 1
    const validJobs = finalJobs.filter((j) => j.type !== "simulated_failure");
    const validOk =
      validJobs.length === 5 &&
      validJobs.every(
        (j) => j.status === "completed" && j.result !== null && j.attempts === 1
      );
    allPassed =
      report(
        "Check 1 (Valid Jobs)",
        validOk,
        `completed=${validJobs.filter((j) => j.status === "completed").length}/5, duplicate job attempts=${finalJobs.find((j) => String(j._id) === String(createdJobs[0]._id))?.attempts}`
      ) && allPassed;

    // Check 2: simulated_failure failed with lastError & 1 failed attempt record
    const failJob = finalJobs.find((j) => j.type === "simulated_failure");
    const failAttempts = failJob
      ? await attemptsCol.find({ jobId: failJob._id }).toArray()
      : [];
    const failOk =
      Boolean(failJob) &&
      failJob.status === "failed" &&
      typeof failJob.lastError === "string" &&
      failJob.lastError.length > 0 &&
      failAttempts.length === 1 &&
      failAttempts[0].status === "failed";
    allPassed =
      report(
        "Check 2 (Simulated Failure)",
        failOk,
        `status=${failJob?.status}, lastError="${failJob?.lastError}", failedAttempts=${failAttempts.length}`
      ) && allPassed;

    // Check 3: Multiple distinct workers executed jobs
    const distinctWorkers = [...new Set(finalJobs.map((j) => j.workerId).filter(Boolean))];
    allPassed =
      report(
        "Check 3 (Load Distribution)",
        distinctWorkers.length >= 2,
        `distinctWorkers=${distinctWorkers.length} (${distinctWorkers.join(", ")})`
      ) && allPassed;

    // Check 4: XPENDING count is 0
    // Brief wait so the final XACK inside finally settles
    await sleep(300);
    const pendingSummary = await getPendingSummary();
    allPassed =
      report(
        "Check 4 (Stream PEL Empty)",
        pendingSummary.count === 0,
        `XPENDING count=${pendingSummary.count}`
      ) && allPassed;

    if (!allPassed) {
      console.error("\nDAY 4 VERIFICATION FAILED.");
      process.exitCode = 1;
    } else {
      console.log("\nALL DAY 4 WORKER ENGINE CHECKS PASSED.");
    }
  } finally {
    await Promise.allSettled([closeRedis(), closeDB()]);
  }
}

run().catch((err) => {
  console.error("TEST SCRIPT ERROR:", err);
  process.exit(1);
});
