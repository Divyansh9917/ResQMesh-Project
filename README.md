# ResQMesh

ResQMesh is a distributed job scheduling, execution, and self-healing platform built with Node.js, MongoDB 7.0 (replica set `rs0`), Redis 7 Streams, Socket.IO, and Next.js. It separates job submission from dispatch via a Transactional Outbox, executes jobs horizontally across stateless worker replicas with heartbeats/leases/fencing checks, recovers automatically from hard worker crashes, routes permanent failures to a Dead Letter Queue (DLQ) with safe transactional replay, and provides an advisory-only AI Incident Copilot backed by correlated MongoDB evidence.

## Architecture

```mermaid
flowchart LR
    UI["Next.js Dashboard\n(App Router + Tailwind)"] -->|REST + Socket.IO| API["Express API + Socket.IO\n(backend/)"]
    API -->|ACID Tx: jobs + outbox_events| MONGO[("MongoDB 7.0\nReplica Set rs0")]
    API -->|Read DLQ / Metrics / XREAD Events| REDIS[("Redis 7 (AOF)\nStreams + Locks + Effects")]
    SCHED["Scheduler Service\n(scheduler/)\nDispatch · Outbox · Recovery"] -->|ACID Tx Claim + Outbox| MONGO
    SCHED -->|XADD / XAUTOCLAIM / Locks| REDIS
    REDIS -->|XREADGROUP resqmesh-workers| W1["Worker Replica 1"]
    REDIS -->|XREADGROUP resqmesh-workers| W2["Worker Replica 2"]
    REDIS -->|XREADGROUP resqmesh-workers| W3["Worker Replica 3"]
    W1 & W2 & W3 -->|Heartbeats · Fenced Updates · Attempts| MONGO
    W1 & W2 & W3 -->|XACK · DLQ · Effect Ledger| REDIS
```

**Redis Streams:**
- `resqmesh:jobs:stream` — job dispatch stream consumed by consumer group `resqmesh-workers`
- `resqmesh:events:stream` — domain event stream (`JOB_CREATED`) relayed live over Socket.IO
- `resqmesh:jobs:dlq` — Dead Letter Queue stream for exhausted or non-retryable failures

## Tech Stack

| Layer | Technology |
| --- | --- |
| Backend API | Node.js (CommonJS), Express `^5.3.0`, Socket.IO |
| Database | MongoDB 7.0 (`rs0` single-node replica set), official `mongodb` driver `^7.10.1` |
| Queue / Broker | Redis 7 Alpine (AOF `appendfsync everysec`), `ioredis` `^6.2.0` |
| Scheduler & Recovery | Independent Node.js CommonJS service (`scheduler/`) |
| Workers | Horizontally scalable Node.js CommonJS service (`worker/`) |
| Frontend | Next.js `15.5.31` (App Router, JavaScript), React 19, Tailwind CSS 3, `socket.io-client` |
| Infrastructure | Docker Compose v5 (`resqmesh-net` bridge network, named volumes) |

## Distributed Systems Guarantees

- **Idempotency Keys & Sparse Unique Index:** `POST /api/jobs` deduplicates via `Idempotency-Key` header or `idempotencyKey` body field (`idx_jobs_idempotencyKey_unique`, `unique: true, sparse: true`). Missing keys omit the field entirely to prevent null collisions.
- **Transactional Outbox (MongoDB ACID):** Both job creation (`jobs` + `JOB_CREATED`) and dispatch claiming (`jobs` → `queued` + `JOB_DISPATCH_REQUESTED`) run inside MongoDB replica-set transactions. Job creation succeeds even during a Redis outage and drains once Redis recovers.
- **Priority / FIFO Dispatch & Backpressure:** Claims eligible `pending`/`retrying` jobs sorted by `{ priority: -1, createdAt: 1 }` and pauses dispatch when `XPENDING + pending outbox dispatches >= MAX_PENDING_INFLIGHT`.
- **Heartbeats, Leases & Fencing Checks:** Workers renew job leases periodically (`HEARTBEAT_INTERVAL_MS` / `JOB_LEASE_MS`) and fence completion/failure writes by `{ _id, status: "running", workerId, attempts }` so a stalled worker cannot overwrite a reclaimed job.
- **Crash Recovery & PEL Sweeping:** Recovery acquires a Redis lock (`NX PX` + Lua release), marks missed-heartbeat workers `stale`, requeues expired-lease jobs, logs incidents (`worker_failure`, `job_recovered`, `job_recovery_exhausted`), and sweeps abandoned PEL entries via `XAUTOCLAIM`.
- **Exponential Backoff, Jitter & DLQ:** Retryable errors reschedule with exponential backoff + 0–25% random jitter; exhausted or non-retryable errors (`err.retryable === false`) route straight to `resqmesh:jobs:dlq` and create `job_failed_dlq` incidents.
- **Idempotent Side-Effect Ledger:** Workers cache successful handler outputs in Redis (`resqmesh:effect:*`, `SET NX EX`) so crash-replayed attempts return the cached result without re-executing the side effect.
- **Safe Transactional DLQ Replay:** `POST /api/jobs/:id/replay` never mutates or deletes the failed job's status, attempts, or DLQ entry. It inserts a new job linked via `replayedFromJobId` plus a `JOB_CREATED` outbox event inside one transaction and updates audit fields (`replayCount`, `lastReplayedJobId`) on the original.
- **Real-Time Observability:** Socket.IO emits live `metrics:update`, `workers:update`, `jobs:refresh`, and `job:event` updates with zero idle polling when no clients are connected.
- **Advisory-Only AI Incident Copilot:** Correlates real job, attempt, worker, and outbox evidence from MongoDB with secret redaction and 2 KB payload capping. Works offline via a deterministic rule engine and optionally upgrades to any OpenAI-compatible chat completions endpoint with strict JSON validation and prompt-injection boundaries.

## Quick Start (Windows / PowerShell)

1. **Copy environment templates** (if not already present):
   ```powershell
   Copy-Item .env.example .env
   Copy-Item frontend/.env.example frontend/.env.local
   ```
2. **Start Docker stack with 3 worker replicas:**
   ```powershell
   docker compose up -d --build --scale worker=3
   ```
   *(On first boot, initialize MongoDB replica set `rs0` with member `mongodb:27017` if not yet initialized.)*
3. **Verify health:**
   ```powershell
   Invoke-RestMethod http://localhost:5000/health
   ```
4. **Run the Next.js dashboard:**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
   Open `http://localhost:3000`.
5. **OneDrive `.next` tip:** If `next build` fails on Windows inside OneDrive with `EINVAL: invalid argument, readlink`, clear `.next` first:
   ```powershell
   Remove-Item -Recurse -Force frontend\.next -ErrorAction SilentlyContinue
   cd frontend; npm run build
   ```

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Express / Socket.IO API port |
| `NODE_ENV` | `development` | Runtime mode |
| `FRONTEND_URL` | `http://localhost:3000` | Allowed Socket.IO CORS origin |
| `MONGO_URI` | `mongodb://localhost:27017/resqmesh?directConnection=true` | Host MongoDB URI (Compass / host scripts) |
| `MONGO_URI_DOCKER` | `mongodb://mongodb:27017/resqmesh?replicaSet=rs0` | In-Docker replica-set URI |
| `MONGO_DB_NAME` | `resqmesh` | MongoDB database name |
| `REDIS_HOST` / `REDIS_PORT` | `localhost` / `6379` | Redis host/port (`redis` inside Docker) |
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000` | Frontend API & Socket.IO base URL (`frontend/.env.local`) |
| `AI_PROVIDER` *(optional)* | `auto` | `auto`, `openai_compatible`, or `rule_engine` |
| `AI_API_URL` *(optional)* | *(empty)* | Full chat-completions endpoint URL |
| `AI_API_KEY` *(optional)* | *(empty)* | Bearer token (never committed) |
| `AI_MODEL` *(optional)* | *(empty)* | Model identifier for external endpoint |
| `AI_TIMEOUT_MS` *(optional)* | `8000` | Abort timeout for external LLM requests |

## API Endpoints

### REST API (`http://localhost:5000`)

| Method & Path | Description |
| --- | --- |
| `GET /health` | Pings MongoDB and Redis (`200` healthy, `503` degraded) |
| `POST /api/jobs` | Create job transactionally (`201` new, `200` idempotent replay) |
| `GET /api/jobs` | List jobs with `status`, `type`, `priority`, `page`, `limit` |
| `GET /api/jobs/dlq` | Inspect Redis `resqmesh:jobs:dlq` entries and failed MongoDB jobs |
| `GET /api/jobs/:id` | Fetch single job details |
| `PATCH /api/jobs/:id/cancel` | Atomically cancel `pending`/`queued`/`retrying` job (`409` otherwise) |
| `POST /api/jobs/:id/replay` | Safely replay a `failed` job inside a transaction with optional overrides |
| `GET /api/jobs/:id/attempts` | Execution attempt history sorted by `attemptNumber` |
| `GET /api/workers` | Worker list with `heartbeatAgeMs` and status summary |
| `GET /api/metrics` | Live MongoDB aggregations + Redis stream/PEL/DLQ depths |
| `GET /api/incidents` | List incidents filtered by optional `status`, `type`, `limit` |
| `GET /api/incidents/:id` | Fetch incident with correlated job, attempts, worker, and outbox evidence |
| `POST /api/incidents/:id/analyze` | Run AI Incident Copilot analysis and persist results |
| `PATCH /api/incidents/:id/resolve` | Atomically mark an `open` incident `resolved` with optional note |

### Socket.IO Events

- `metrics:update` — live metrics snapshot every 2s (when clients are connected)
- `workers:update` — live worker registry & heartbeat ages every 2s
- `jobs:refresh` — emitted when aggregate job status counters change
- `job:event` — live `JOB_CREATED` events relayed from `resqmesh:events:stream`

### Frontend Routes

- `/` — Live KPI bar, transactional job submission form, filterable paginated jobs table
- `/jobs/[id]` — Job metadata, replay linkage, payload/result JSON, cancel/replay (with payload override), attempts history
- `/workers` — Active/stale worker monitoring (with `Show Stopped` toggle) and recent incidents
- `/incidents` — Filterable incidents list with Copilot analysis status
- `/incidents/[id]` — AI Copilot panel, resolve action, and correlated evidence views
- `/dlq` — Redis DLQ stream entries and failed MongoDB jobs with one-click Replay

## Verification Scripts

| Script | What It Tests |
| --- | --- |
| `tests/test-day6-crash-recovery.ps1` | Hard-kills (`SIGKILL`) an active worker mid-job, verifies stale detection, failover completion on a different worker, attempt records, incidents, and PEL cleanup |
| `tests/test-day7-retry-dlq.ps1` | Exponential backoff recovery, max-attempts DLQ routing, non-retryable immediate DLQ routing, and Redis idempotent side-effect guard |
| `tests/test-day8-outbox.ps1` | Atomic happy path, real Redis stop/start outage durability, simulated scheduler crash relay, and MongoDB transaction rollback |
| `tests/test-day12-load.ps1` | 25 mixed jobs + 3 duplicate idempotent burst, horizontal worker distribution, throughput, PEL/outbox drain, and safe DLQ replay |

## Measured Verification Results (`tests/test-day12-load.ps1`)

Run against Docker Compose stack with 3 worker replicas:

- **Jobs Completed:** `26 / 26` unique jobs (`25` mixed + `1` deduplicated from `3` burst requests with same `Idempotency-Key`), `failed=0`
- **Idempotency Burst:** HTTP statuses `201, 200, 200`, `uniqueIds=1` (`6b2944d0667cc800dcfe40cd`)
- **Elapsed Time:** `7.68s`
- **Throughput:** `3.39 jobs/sec`
- **Worker Distribution (3 replicas):** `worker-960319479d0c=9`, `worker-c35d337e55b6=9`, `worker-09319de92a91=8`
- **Stream PEL (`XPENDING`):** `0`
- **Pending Outbox Events:** `0`
- **Safe DLQ Replay:** Original job `6b2944d9667cc800dcfe40cf` preserved (`status=failed`, `replayCount=1`); new job `6b2944da667cc800dcfe40d1` completed (`replayedFromJobId=6b2944d9667cc800dcfe40cf`)
- **Live `/api/metrics` Snapshot:** `totalJobs=78`, `completed=65`, `failed=8`, `cancelled=4`, `successRatePercent=89`, `avgExecutionMs=854`, `openIncidents=8`, `dlqDepth=5`, `streamPendingCount=0`, `pendingOutbox=0`

## Known Limitations & Future Hardening

- **Single Scheduler Instance:** `resqmesh-scheduler` runs as a single container; multi-scheduler high availability would require leader election (e.g., MongoDB lease or Redis Raft/lock fencing).
- **Single-API Socket.IO State:** Socket.IO currently uses the default in-memory adapter; scaling `api` horizontally requires `@socket.io/redis-adapter`.
- **Single-Node Replica Set:** Local development uses a single-node MongoDB `rs0` replica set for ACID transaction support; production requires a 3-node replica set across failure domains.
- **Advisory-Only Copilot:** Incident analysis is intentionally read-only/advisory and never executes remediation actions automatically.
- **Authentication / RBAC:** API endpoints are currently unauthenticated for local development; production deployments should add auth, rate limiting, and TLS.
