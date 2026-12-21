$ErrorActionPreference = "Stop"

$ApiUrl = "http://localhost:5000"

function Report-Check {
  param([string]$Name, [bool]$Passed, [string]$Detail)
  $label = if ($Passed) { "PASS" } else { "FAIL" }
  Write-Host "[$label] $Name`: $Detail"
  return $Passed
}

function Invoke-JsonApi {
  param([string]$Method, [string]$Uri, [string]$Body = "")
  $params = @{
    Method          = $Method
    Uri             = $Uri
    UseBasicParsing = $true
  }
  if ($Body.Length -gt 0) {
    $params.ContentType = "application/json"
    $params.Body = $Body
  }
  $resp = Invoke-WebRequest @params
  return ($resp.Content | ConvertFrom-Json)
}

function Wait-ForJobStatus {
  param([string]$JobId, [string]$TargetStatus, [int]$TimeoutSeconds)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $job = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$JobId").data
    if ($job.status -eq $TargetStatus) {
      return $job
    }
    Start-Sleep -Milliseconds 500
  }
  return (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$JobId").data
}

function Get-OutboxEventsForJob {
  param([string]$JobId)
  $script = @'
const dbRef = db.getSiblingDB("resqmesh");
const events = dbRef.outbox_events.find({ aggregateId: "__JOB_ID__" }).sort({ createdAt: 1 }).toArray();
print("OUTBOX_JSON:" + JSON.stringify(events.map(e => ({
  eventType: e.eventType,
  status: e.status,
  streamId: e.streamId || null,
  publishAttempts: e.publishAttempts,
  skippedReason: e.skippedReason || null,
}))));
'@.Replace("__JOB_ID__", $JobId)

  $out = $script | docker exec -i resqmesh-mongodb mongosh --quiet
  $line = ($out | Where-Object { $_ -like "*OUTBOX_JSON:*" } | Select-Object -Last 1)
  $json = $line.Substring($line.IndexOf("OUTBOX_JSON:") + "OUTBOX_JSON:".Length)
  return ($json | ConvertFrom-Json)
}

Write-Host "=== Day 8 Transactional Outbox Pattern Verification ==="
$allOk = $true

# TEST 1: Atomic Happy Path
Write-Host "`n--- Test 1: Atomic Happy Path ---"
$b1 = @{
  type     = "data_sync"
  priority = 4
  payload  = @{ source = "erp-day8"; recordCount = 150 }
} | ConvertTo-Json -Depth 4
$j1 = (Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $b1).data
$j1Final = Wait-ForJobStatus -JobId $j1._id -TargetStatus "completed" -TimeoutSeconds 15
Start-Sleep -Milliseconds 600
$ev1 = Get-OutboxEventsForJob -JobId $j1._id
$createdEv1 = $ev1 | Where-Object { $_.eventType -eq "JOB_CREATED" } | Select-Object -First 1
$dispatchEv1 = $ev1 | Where-Object { $_.eventType -eq "JOB_DISPATCH_REQUESTED" } | Select-Object -First 1

$t1Ok = (
  $j1Final.status -eq "completed" -and
  $null -ne $createdEv1 -and $createdEv1.status -eq "published" -and $null -ne $createdEv1.streamId -and
  $null -ne $dispatchEv1 -and $dispatchEv1.status -eq "published" -and $null -ne $dispatchEv1.streamId
)
$allOk = (Report-Check "Test 1 (Atomic Happy Path)" $t1Ok "jobStatus=$($j1Final.status), JOB_CREATED=$($createdEv1.status)/$($createdEv1.streamId), JOB_DISPATCH_REQUESTED=$($dispatchEv1.status)/$($dispatchEv1.streamId)") -and $allOk

# TEST 2: Redis Outage Durability
Write-Host "`n--- Test 2: Redis Outage Durability ---"
Write-Host "Stopping Redis..."
docker compose stop redis | Out-Null
Start-Sleep -Seconds 1

$b2 = @{
  type     = "email_send"
  priority = 5
  payload  = @{ to = "outage@resqmesh.local"; subject = "Day 8 Redis Outage Test" }
} | ConvertTo-Json -Depth 4
$resp2 = Invoke-WebRequest -Method POST -Uri "$ApiUrl/api/jobs" -ContentType "application/json" -Body $b2 -UseBasicParsing
$httpStatus2 = [int]$resp2.StatusCode
$j2 = ($resp2.Content | ConvertFrom-Json).data

Start-Sleep -Seconds 2
$j2During = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$($j2._id)").data
$ev2During = Get-OutboxEventsForJob -JobId $j2._id
$createdEv2During = $ev2During | Where-Object { $_.eventType -eq "JOB_CREATED" } | Select-Object -First 1
Write-Host "  During outage: HTTP=$httpStatus2, jobStatus=$($j2During.status), JOB_CREATED=$($createdEv2During.status)"

Write-Host "Starting Redis..."
docker compose start redis | Out-Null
$healthDeadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $healthDeadline) {
  $ping = (docker exec resqmesh-redis redis-cli PING 2>$null) | Out-String
  if ($ping.Trim() -eq "PONG") { break }
  Start-Sleep -Milliseconds 500
}
Write-Host "Redis is back (PONG). Waiting for outbox publisher & workers to finish job..."

$j2Final = Wait-ForJobStatus -JobId $j2._id -TargetStatus "completed" -TimeoutSeconds 25
Start-Sleep -Milliseconds 800
$ev2After = Get-OutboxEventsForJob -JobId $j2._id
$createdEv2After = $ev2After | Where-Object { $_.eventType -eq "JOB_CREATED" } | Select-Object -First 1
$dispatchEv2After = $ev2After | Where-Object { $_.eventType -eq "JOB_DISPATCH_REQUESTED" } | Select-Object -First 1

$t2Ok = (
  $httpStatus2 -eq 201 -and
  $j2During.status -eq "pending" -and
  $createdEv2During.status -eq "pending" -and
  $j2Final.status -eq "completed" -and
  $createdEv2After.status -eq "published" -and
  $null -ne $createdEv2After.streamId -and
  $dispatchEv2After.status -eq "published" -and
  $null -ne $dispatchEv2After.streamId
)
$allOk = (Report-Check "Test 2 (Redis Outage Durability)" $t2Ok "http=$httpStatus2, during=$($j2During.status)/$($createdEv2During.status), after=$($j2Final.status), createdEv=$($createdEv2After.status), dispatchEv=$($dispatchEv2After.status)") -and $allOk

# TEST 3: Simulated Scheduler Crash Recovery via Outbox
Write-Host "`n--- Test 3: Simulated Scheduler Crash (Outbox Relay) ---"
$insertCrashScript = @'
const dbRef = db.getSiblingDB("resqmesh");
const now = new Date();
const jobInsert = dbRef.jobs.insertOne({
  type: "notification_send",
  payload: { channel: "sms", tag: "day8-crash-sim" },
  priority: 4,
  status: "queued",
  attempts: 0,
  maxAttempts: 3,
  scheduledAt: now,
  queuedAt: now,
  workerId: null,
  lastError: null,
  result: null,
  createdAt: now,
  updatedAt: now,
});
const jobId = jobInsert.insertedId.toString();
dbRef.outbox_events.insertOne({
  aggregateId: jobId,
  eventType: "JOB_DISPATCH_REQUESTED",
  payload: {
    jobId,
    type: "notification_send",
    priority: 4,
    attempt: 0,
  },
  status: "pending",
  publishAttempts: 0,
  lastError: null,
  streamId: null,
  createdAt: now,
  publishedAt: null,
});
print("CRASH_JOB_ID:" + jobId);
'@
$crashOut = $insertCrashScript | docker exec -i resqmesh-mongodb mongosh --quiet
$crashLine = ($crashOut | Where-Object { $_ -like "*CRASH_JOB_ID:*" } | Select-Object -Last 1)
$crashJobId = $crashLine.Substring($crashLine.IndexOf("CRASH_JOB_ID:") + "CRASH_JOB_ID:".Length).Trim()

$j3Final = Wait-ForJobStatus -JobId $crashJobId -TargetStatus "completed" -TimeoutSeconds 15
$ev3 = Get-OutboxEventsForJob -JobId $crashJobId
$dispatchEv3 = $ev3 | Where-Object { $_.eventType -eq "JOB_DISPATCH_REQUESTED" } | Select-Object -First 1

$t3Ok = (
  $j3Final.status -eq "completed" -and
  $j3Final.attempts -eq 1 -and
  $null -ne $dispatchEv3 -and
  $dispatchEv3.status -eq "published" -and
  $null -ne $dispatchEv3.streamId
)
$allOk = (Report-Check "Test 3 (Simulated Scheduler Crash)" $t3Ok "jobId=$crashJobId, status=$($j3Final.status), attempts=$($j3Final.attempts), dispatchEv=$($dispatchEv3.status)/$($dispatchEv3.streamId)") -and $allOk

# TEST 4: MongoDB Transaction Rollback
Write-Host "`n--- Test 4: MongoDB Transaction Rollback ---"
$rbOut = docker exec resqmesh-api node src/utils/testDay8TransactionRollback.js
Write-Host "  $rbOut"
$t4Ok = ($LASTEXITCODE -eq 0 -and ($rbOut -match "\[PASS\] Transaction Rollback Verified"))
$allOk = (Report-Check "Test 4 (Transaction Rollback)" $t4Ok "$rbOut") -and $allOk

# Check Redis Stream PEL is 0
Start-Sleep -Milliseconds 500
$rawPending = docker exec resqmesh-redis redis-cli --raw XPENDING resqmesh:jobs:stream resqmesh-workers
$pelCount = [int](($rawPending | Select-Object -First 1).Trim())
$pelOk = ($pelCount -eq 0)
$allOk = (Report-Check "Redis Stream PEL Empty" $pelOk "XPENDING count=$pelCount") -and $allOk

# Check all 7 containers are running
$runningLines = (docker compose ps --status running --services) | Where-Object { $_.Trim().Length -gt 0 }
$containerCount = (docker compose ps --status running -q | Measure-Object).Count
$cOk = ($containerCount -eq 7)
$allOk = (Report-Check "All 7 Containers Running" $cOk "runningCount=$containerCount") -and $allOk

if ($allOk) {
  Write-Host "`nALL DAY 8 TRANSACTIONAL OUTBOX CHECKS PASSED."
  exit 0
} else {
  Write-Host "`nDAY 8 CHECKS FAILED."
  exit 1
}
