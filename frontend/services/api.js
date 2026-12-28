const BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

async function request(path, options = {}) {
  const { headers, ...rest } = options;
  let response;

  try {
    response = await fetch(`${BASE_URL}${path}`, {
      cache: "no-store",
      ...rest,
      headers: {
        ...(rest.body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
    });
  } catch {
    const err = new Error(`Unable to reach API at ${BASE_URL}`);
    err.status = 0;
    err.details = null;
    throw err;
  }

  let body = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    body = await response.json();
  }

  if (!response.ok && path !== "/health") {
    const err = new Error(
      (body && body.error) || `Request failed with status ${response.status}`
    );
    err.status = response.status;
    err.details = body && Array.isArray(body.details) ? body.details : null;
    throw err;
  }

  return { status: response.status, data: body };
}

export async function fetchHealth() {
  const { status, data } = await request("/health");
  return { status, ...data };
}

export async function createJob(payload, idempotencyKey = "") {
  const headers = {};
  const trimmedKey = typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
  if (trimmedKey.length > 0) {
    headers["Idempotency-Key"] = trimmedKey;
  }

  const { status, data } = await request("/api/jobs", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  return {
    status,
    job: data?.data || null,
    idempotentReplay: Boolean(data?.idempotentReplay),
  };
}

export async function fetchJobs({ status, type, priority, page = 1, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (type) params.set("type", type);
  if (priority) params.set("priority", String(priority));
  if (page) params.set("page", String(page));
  if (limit) params.set("limit", String(limit));

  const query = params.toString();
  const { data } = await request(`/api/jobs${query ? `?${query}` : ""}`);
  return {
    jobs: Array.isArray(data?.data) ? data.data : [],
    pagination: data?.pagination || {
      page: Number(page) || 1,
      limit: Number(limit) || 20,
      total: 0,
      totalPages: 0,
    },
  };
}

export async function fetchDlq(limit = 50) {
  const { data } = await request(`/api/jobs/dlq?limit=${encodeURIComponent(limit)}`);
  return {
    streamCount: data?.data?.streamCount ?? 0,
    entries: Array.isArray(data?.data?.entries) ? data.data.entries : [],
    failedJobs: Array.isArray(data?.data?.failedJobs) ? data.data.failedJobs : [],
  };
}

export async function fetchJobById(id) {
  const { data } = await request(`/api/jobs/${encodeURIComponent(id)}`);
  return data?.data || null;
}

export async function fetchJobAttempts(id) {
  const { data } = await request(`/api/jobs/${encodeURIComponent(id)}/attempts`);
  return Array.isArray(data?.data) ? data.data : [];
}

export async function cancelJob(id) {
  const { data } = await request(`/api/jobs/${encodeURIComponent(id)}/cancel`, {
    method: "PATCH",
  });
  return data?.data || null;
}

export async function replayJob(id, overrides = {}) {
  const hasBody =
    overrides && typeof overrides === "object" && Object.keys(overrides).length > 0;
  const { status, data } = await request(
    `/api/jobs/${encodeURIComponent(id)}/replay`,
    {
      method: "POST",
      body: JSON.stringify(hasBody ? overrides : {}),
    }
  );
  return {
    status,
    job: data?.data || null,
    originalJobId: data?.originalJobId || id,
    replayed: Boolean(data?.replayed),
    idempotentReplay: Boolean(data?.idempotentReplay),
  };
}

export async function fetchWorkers() {
  const { data } = await request("/api/workers");
  return {
    summary: data?.data?.summary || { total: 0, active: 0, stale: 0, stopped: 0 },
    workers: Array.isArray(data?.data?.workers) ? data.data.workers : [],
  };
}

export async function fetchMetrics() {
  const { data } = await request("/api/metrics");
  return data?.data || null;
}

export async function fetchIncidents({ status, type, limit = 50 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (type) params.set("type", type);
  if (limit) params.set("limit", String(limit));

  const query = params.toString();
  const { data } = await request(`/api/incidents${query ? `?${query}` : ""}`);
  return {
    total: data?.data?.total ?? 0,
    incidents: Array.isArray(data?.data?.incidents) ? data.data.incidents : [],
  };
}

export async function fetchIncidentById(id) {
  const { data } = await request(`/api/incidents/${encodeURIComponent(id)}`);
  return {
    incident: data?.data?.incident || null,
    evidence: data?.data?.evidence || {
      job: null,
      attempts: [],
      worker: null,
      outboxEvents: [],
    },
  };
}

export async function analyzeIncident(id) {
  const { data } = await request(
    `/api/incidents/${encodeURIComponent(id)}/analyze`,
    { method: "POST" }
  );
  return {
    incident: data?.data?.incident || null,
    evidence: data?.data?.evidence || {
      job: null,
      attempts: [],
      worker: null,
      outboxEvents: [],
    },
  };
}

export async function resolveIncident(id, resolutionNote = "") {
  const { data } = await request(
    `/api/incidents/${encodeURIComponent(id)}/resolve`,
    {
      method: "PATCH",
      body: JSON.stringify({ resolutionNote }),
    }
  );
  return data?.data || null;
}
