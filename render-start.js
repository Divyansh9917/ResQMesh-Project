const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ROOT_DIR = __dirname;
const SHUTDOWN_TIMEOUT_MS = 10000;

function resolveStartEntrypoint(serviceFolder) {
  const pkgPath = path.join(ROOT_DIR, serviceFolder, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const startScript = pkg.scripts && pkg.scripts.start;

  if (typeof startScript !== "string" || startScript.trim().length === 0) {
    throw new Error(`Missing scripts.start in ${serviceFolder}/package.json`);
  }

  const parts = startScript.trim().split(/\s+/);
  if (parts[0] === "node" && parts[1]) {
    return parts.slice(1);
  }

  throw new Error(
    `Unsupported start script in ${serviceFolder}/package.json: "${startScript}"`
  );
}

function attachPrefixedStream(stream, prefix, target) {
  let buffer = "";

  stream.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    for (const line of lines) {
      target.write(`${prefix} ${line}\n`);
    }
  });

  stream.on("end", () => {
    if (buffer.length > 0) {
      target.write(`${prefix} ${buffer}\n`);
      buffer = "";
    }
  });
}

function parseWorkerCount() {
  const raw = process.env.EMBED_WORKER_COUNT;
  if (raw === undefined || raw === "") return 1;
  const parsed = parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    console.warn(
      `[supervisor] Invalid EMBED_WORKER_COUNT="${raw}", defaulting to 1`
    );
    return 1;
  }
  return parsed;
}

const workerCount = parseWorkerCount();
const apiArgs = resolveStartEntrypoint("backend");
const schedulerArgs = resolveStartEntrypoint("scheduler");
const workerArgs = resolveStartEntrypoint("worker");

const processSpecs = [
  {
    name: "api",
    folder: "backend",
    args: apiArgs,
    critical: true,
    env: { ...process.env },
  },
  {
    name: "scheduler",
    folder: "scheduler",
    args: schedulerArgs,
    critical: false,
    env: { ...process.env },
  },
];

const baseWorkerId = process.env.WORKER_ID || `worker-${os.hostname()}`;
for (let i = 1; i <= workerCount; i += 1) {
  const name = workerCount === 1 ? "worker" : `worker-${i}`;
  const workerId = workerCount === 1 ? baseWorkerId : `${baseWorkerId}-${i}`;
  processSpecs.push({
    name,
    folder: "worker",
    args: workerArgs,
    critical: false,
    env: { ...process.env, WORKER_ID: workerId },
  });
}

const children = new Map();
let isShuttingDown = false;
let forceExitTimer = null;

function shutdownAll(reason, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[supervisor] Shutting down children (${reason})...`);

  const alive = [];
  for (const [name, child] of children.entries()) {
    if (child.exitCode === null && !child.killed) {
      alive.push(name);
      child.kill("SIGTERM");
    }
  }

  if (alive.length === 0) {
    process.exit(exitCode);
    return;
  }

  forceExitTimer = setTimeout(() => {
    for (const [name, child] of children.entries()) {
      if (child.exitCode === null) {
        console.warn(`[supervisor] Force-killing ${name} (SIGKILL)`);
        child.kill("SIGKILL");
      }
    }
    process.exit(exitCode);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  let remaining = alive.length;
  for (const name of alive) {
    const child = children.get(name);
    child.once("exit", () => {
      remaining -= 1;
      if (remaining === 0) {
        if (forceExitTimer) clearTimeout(forceExitTimer);
        process.exit(exitCode);
      }
    });
  }
}

console.log(
  `[supervisor] Starting ResQMesh single-service stack (api + scheduler + ${workerCount} worker${workerCount === 1 ? "" : "s"})`
);

for (const spec of processSpecs) {
  const cwd = path.join(ROOT_DIR, spec.folder);
  const child = spawn(process.execPath, spec.args, {
    cwd,
    env: spec.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  children.set(spec.name, child);
  const prefix = `[${spec.name}]`;

  attachPrefixedStream(child.stdout, prefix, process.stdout);
  attachPrefixedStream(child.stderr, prefix, process.stderr);

  child.on("error", (err) => {
    console.error(`[supervisor] Failed to spawn ${spec.name}: ${err.message}`);
    if (spec.critical && !isShuttingDown) {
      shutdownAll(`${spec.name} spawn error`, 1);
    }
  });

  child.on("exit", (code, signal) => {
    if (isShuttingDown) return;
    const exitInfo = signal ? `signal=${signal}` : `code=${code}`;
    if (spec.critical) {
      console.error(
        `[supervisor] Critical service "${spec.name}" exited unexpectedly (${exitInfo})`
      );
      shutdownAll(`${spec.name} exited`, code && code !== 0 ? code : 1);
    } else {
      console.error(
        `[supervisor] Service "${spec.name}" exited (${exitInfo}). API remains running.`
      );
    }
  });
}

process.on("SIGTERM", () => shutdownAll("SIGTERM", 0));
process.on("SIGINT", () => shutdownAll("SIGINT", 0));
