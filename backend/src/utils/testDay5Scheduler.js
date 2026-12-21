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

async function getJob(id) {
  const res = await fetch(`${API_URL}/api/jobs/${id}`);
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`GET /api/jobs/${id} failed (${res.status}): ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function cancelJob(id) {
  const res = await fetch(`${API_URL}/api/jobs/${id}/cancel`, {
    method: "PATCH",
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`PATCH /api/jobs/${id}/cancel failed (${res.status}): ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function waitForStatus(ids, targetStatus, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const jobs = await Promise.all(ids.map((id) => getJob(id)));
    if (jobs.every((j) => j.status === targetStatus)) {
      return jobs;
    }
    await sleep(400);
  }
  return Promise.all(ids.map((id) => getJob(id)));
}

async function run() {
  let allPassed = true;

  // TEST 1: Priority Ordering (zero manual XADD)
  console.log("=== Test 1: Priority Ordering ===");
  const t1ScheduledAt = new Date(Date.now() + 2000).toISOString();
  const priorities = [1, 2, 5, 1, 4];
  const t1Created = [];
  for (let i = 0; i < priorities.length; i++) {
    const p = priorities[i];
    const job = await createJob({
      type: "notification_send",
      priority: p,
      scheduledAt: t1ScheduledAt,
      payload: { channel: "push", tag: `day5-prio-${p}-${i}` },
    });
    t1Created.push(job);
  }

  const t1Ids = t1Created.map((j) => j._id);
  const t1Final = await waitForStatus(t1Ids, "completed", 15000);
  t1Final.sort((a, b) => new Date(a.queuedAt) - new Date(b.queuedAt));

  for (const j of t1Final) {
    console.log(
      `  - ${j._id} | priority=${j.priority} | queuedAt=${j.queuedAt} | status=${j.status} | attempts=${j.attempts} | worker=${j.workerId}`
    );
  }

  const allCompletedOnce = t1Final.every(
    (j) => j.status === "completed" && j.attempts === 1 && Boolean(j.queuedAt)
  );
  const highPrioQueued = t1Final
    .filter((j) => j.priority === 5 || j.priority === 4)
    .map((j) => new Date(j.queuedAt).getTime());
  const lowPrioQueued = t1Final
    .filter((j) => j.priority === 1)
    .map((j) => new Date(j.queuedAt).getTime());
  const maxHighQueued = Math.max(...highPrioQueued);
  const minLowQueued = Math.min(...lowPrioQueued);
  const priorityOrderOk = maxHighQueued <= minLowQueued;

  allPassed =
    report(
      "Test 1 (Priority Ordering)",
      allCompletedOnce && priorityOrderOk,
      `allCompletedOnce=${allCompletedOnce}, maxHighPrioQueuedAt=${new Date(maxHighQueued).toISOString()} <= minLowPrioQueuedAt=${new Date(minLowQueued).toISOString()} (${priorityOrderOk})`
    ) && allPassed;

  // TEST 2: Delayed / Scheduled Job
  console.log("\n=== Test 2: Delayed / Scheduled Job ===");
  const t2ScheduledAt = new Date(Date.now() + 4000).toISOString();
  const t2Job = await createJob({
    type: "email_send",
    priority: 3,
    scheduledAt: t2ScheduledAt,
    payload: { to: "delayed@resqmesh.local", subject: "Day 5 Delayed Job" },
  });
  await sleep(1000);
  const t2EarlyCheck = await getJob(t2Job._id);
  const stillPendingEarly = t2EarlyCheck.status === "pending";
  const [t2Final] = await waitForStatus([t2Job._id], "completed", 12000);
  console.log(
    `  - ${t2Final._id} | earlyStatus=${t2EarlyCheck.status} | finalStatus=${t2Final.status} | queuedAt=${t2Final.queuedAt} | worker=${t2Final.workerId}`
  );
  allPassed =
    report(
      "Test 2 (Delayed Job)",
      stillPendingEarly && t2Final.status === "completed",
      `earlyStatus=${t2EarlyCheck.status}, finalStatus=${t2Final.status}`
    ) && allPassed;

  // TEST 3: Cancelled Job Not Dispatched
  console.log("\n=== Test 3: Cancelled Job Not Dispatched ===");
  const t3ScheduledAt = new Date(Date.now() + 3000).toISOString();
  const t3Job = await createJob({
    type: "report_generation",
    priority: 5,
    scheduledAt: t3ScheduledAt,
    payload: { reportId: "day5-cancelled", format: "pdf" },
  });
  await cancelJob(t3Job._id);
  await sleep(5000);
  const t3Final = await getJob(t3Job._id);
  console.log(
    `  - ${t3Final._id} | priority=${t3Final.priority} | status=${t3Final.status} | attempts=${t3Final.attempts} | worker=${t3Final.workerId}`
  );
  allPassed =
    report(
      "Test 3 (Cancelled Job)",
      t3Final.status === "cancelled" && t3Final.attempts === 0,
      `status=${t3Final.status}, attempts=${t3Final.attempts}`
    ) && allPassed;

  if (!allPassed) {
    console.error("\nDAY 5 SCHEDULER VERIFICATION FAILED.");
    process.exitCode = 1;
  } else {
    console.log("\nALL DAY 5 SCHEDULER END-TO-END TESTS PASSED.");
  }
}

run().catch((err) => {
  console.error("TEST SCRIPT ERROR:", err);
  process.exit(1);
});
