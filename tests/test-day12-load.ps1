$ErrorActionPreference = "Stop"

$ApiUrl = "http://localhost:5000"

function Report-Check {
  param([string]$Name, [bool]$Passed, [string]$Detail)
  $label = if ($Passed) { "PASS" } else { "FAIL" }
  Write-Host "[$label] $Name`: $Detail"
  return $Passed
}

function Invoke-JsonApi {
  param([string]$Method, [string]$Uri, [string]$Body = "", [hashtable]$Headers = @{})
  $params = @{
    Method          = $Method
    Uri             = $Uri
    UseBasicParsing = $true
  }
  if ($Headers.Count -gt 0) {
    $params.Headers = $Headers
  }
  if ($Body.Length -gt 0) {
    $params.ContentType = "application/json"
    $params.Body = $Body
  }
  $resp = Invoke-WebRequest @params
  return [pscustomobject]@{
    Status = [int]$resp.StatusCode
    Data   = ($resp.Content | ConvertFrom-Json)
  }
}

Write-Host "=== Day 12 Concurrency, Load & Safe DLQ Replay Test ==="
$allOk = $true
$tag = "load-" + [guid]::NewGuid().ToString("N").Substring(0, 8)
$types = @("report_generation", "email_send", "notification_send", "data_sync", "file_processing")

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$submittedIds = New-Object System.Collections.Generic.List[string]

Write-Host "Submitting 25 mixed jobs (tag=$tag)..."
for ($i = 0; $i -lt 25; $i++) {
  $type = $types[$i % $types.Count]
  $priority = (($i * 2) % 5) + 1
  $payload = switch ($type) {
    "report_generation" { @{ reportId = "$tag-rpt-$i"; format = "pdf" } }
    "email_send"        { @{ to = "load$i@resqmesh.local"; subject = "Load $tag #$i" } }
    "notification_send" { @{ channel = "push"; tag = "$tag-n-$i" } }
    "data_sync"         { @{ source = "load-src"; recordCount = 100 + $i } }
    "file_processing"   { @{ fileName = "$tag-file-$i.csv" } }
  }
  $body = @{ type = $type; priority = $priority; maxAttempts = 3; payload = $payload } | ConvertTo-Json -Depth 4
  $res = Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $body
  $submittedIds.Add($res.Data.data._id)
}

# Submit 3 duplicate requests sharing the same Idempotency-Key
$dupKey = "$tag-dup"
$dupBody = @{
  type     = "notification_send"
  priority = 3
  payload  = @{ channel = "email"; tag = $dupKey }
} | ConvertTo-Json -Depth 4

$dupIds = @()
$dupStatuses = @()
for ($d = 0; $d -lt 3; $d++) {
  $dupRes = Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $dupBody -Headers @{ "Idempotency-Key" = $dupKey }
  $dupIds += $dupRes.Data.data._id
  $dupStatuses += $dupRes.Status
}
$uniqueDupIds = @($dupIds | Select-Object -Unique)
$dupOk = ($uniqueDupIds.Count -eq 1 -and $dupStatuses[0] -eq 201 -and $dupStatuses[1] -eq 200 -and $dupStatuses[2] -eq 200)
$submittedIds.Add($uniqueDupIds[0])

Write-Host "Submitted 25 mixed jobs + 3 duplicate idempotent requests (unique total=$($submittedIds.Count)). Waiting for completion..."

# Poll MongoDB for completion of all 26 unique jobs (25 mixed + 1 deduplicated)
$idsJson = ($submittedIds | ConvertTo-Json -Compress)
$deadline = (Get-Date).AddSeconds(60)
$finalStats = $null

while ((Get-Date) -lt $deadline) {
  $checkScript = @'
const dbRef = db.getSiblingDB("resqmesh");
const ids = __IDS__.map(id => ObjectId(id));
const jobs = dbRef.jobs.find({ _id: { $in: ids } }).toArray();
const completed = jobs.filter(j => j.status === "completed").length;
const failed = jobs.filter(j => j.status === "failed").length;
const workerCounts = {};
for (const j of jobs) {
  if (j.workerId) {
    workerCounts[j.workerId] = (workerCounts[j.workerId] || 0) + 1;
  }
}
const pendingOutbox = dbRef.outbox_events.countDocuments({ status: "pending" });
print("LOAD_STATS:" + JSON.stringify({ total: jobs.length, completed, failed, workerCounts, pendingOutbox }));
'@.Replace("__IDS__", $idsJson)

  $out = $checkScript | docker exec -i resqmesh-mongodb mongosh --quiet
  $line = ($out | Where-Object { $_ -like "*LOAD_STATS:*" } | Select-Object -Last 1)
  $json = $line.Substring($line.IndexOf("LOAD_STATS:") + "LOAD_STATS:".Length)
  $finalStats = $json | ConvertFrom-Json

  if (($finalStats.completed + $finalStats.failed) -ge $submittedIds.Count) {
    break
  }
  Start-Sleep -Milliseconds 500
}

$sw.Stop()
$elapsedSec = [math]::Round($sw.Elapsed.TotalSeconds, 2)
$throughput = if ($elapsedSec -gt 0) { [math]::Round($finalStats.completed / $elapsedSec, 2) } else { 0 }

# Wait briefly for final XACK and outbox event publish
Start-Sleep -Milliseconds 1000
$rawPending = docker exec resqmesh-redis redis-cli --raw XPENDING resqmesh:jobs:stream resqmesh-workers
$pelCount = [int](($rawPending | Select-Object -First 1).Trim())

$outboxCheckScript = @'
const dbRef = db.getSiblingDB("resqmesh");
print("OUTBOX_PENDING:" + dbRef.outbox_events.countDocuments({ status: "pending" }));
'@
$outboxOut = $outboxCheckScript | docker exec -i resqmesh-mongodb mongosh --quiet
$outboxLine = ($outboxOut | Where-Object { $_ -like "*OUTBOX_PENDING:*" } | Select-Object -Last 1)
$pendingOutbox = [int]($outboxLine.Substring($outboxLine.IndexOf("OUTBOX_PENDING:") + "OUTBOX_PENDING:".Length).Trim())

$workerProps = $finalStats.workerCounts.PSObject.Properties
$workerSummary = ($workerProps | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ", "
$distinctWorkerCount = @($workerProps).Count

Write-Host "`n=== Load Test Results ==="
Write-Host "Elapsed Time: ${elapsedSec}s | Throughput: $throughput jobs/sec"
Write-Host "Worker Distribution ($distinctWorkerCount workers): $workerSummary"

$allOk = (Report-Check "25+1 Unique Jobs Completed" ($finalStats.completed -eq $submittedIds.Count) "completed=$($finalStats.completed)/$($submittedIds.Count), failed=$($finalStats.failed)") -and $allOk
$allOk = (Report-Check "Idempotency Burst (3 dupes)" $dupOk "statuses=$($dupStatuses -join ','), uniqueIds=$($uniqueDupIds.Count) ($($uniqueDupIds[0]))") -and $allOk
$allOk = (Report-Check "Horizontal Scaling" ($distinctWorkerCount -ge 2) "distinctWorkers=$distinctWorkerCount ($workerSummary)") -and $allOk
$allOk = (Report-Check "Redis Stream PEL Empty" ($pelCount -eq 0) "XPENDING count=$pelCount") -and $allOk
$allOk = (Report-Check "Pending Outbox Empty" ($pendingOutbox -eq 0) "pendingOutbox=$pendingOutbox") -and $allOk

# Test Safe Transactional DLQ Replay
Write-Host "`n=== DLQ Safe Replay Test ==="
$failBody = @{
  type        = "simulated_failure"
  priority    = 5
  maxAttempts = 1
  payload     = @{ nonRetryable = $true; errorMessage = "Day 12 replay test" }
} | ConvertTo-Json -Depth 4
$origCreated = (Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $failBody).Data.data

$failDeadline = (Get-Date).AddSeconds(15)
$origFailed = $null
while ((Get-Date) -lt $failDeadline) {
  $curr = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$($origCreated._id)").Data.data
  if ($curr.status -eq "failed") {
    $origFailed = $curr
    break
  }
  Start-Sleep -Milliseconds 400
}

$replayOverrideBody = @{ payload = @{ failUntilAttempt = 0 } } | ConvertTo-Json -Depth 4
$replayRes = Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs/$($origFailed._id)/replay" -Body $replayOverrideBody
$replayedJobId = $replayRes.Data.data._id

$replayDeadline = (Get-Date).AddSeconds(15)
$replayedFinal = $null
while ((Get-Date) -lt $replayDeadline) {
  $curr = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$replayedJobId").Data.data
  if ($curr.status -eq "completed") {
    $replayedFinal = $curr
    break
  }
  Start-Sleep -Milliseconds 400
}

$origAfterReplay = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$($origFailed._id)").Data.data
$replayOk = (
  $replayRes.Status -eq 201 -and
  $origAfterReplay.status -eq "failed" -and
  $origAfterReplay.replayCount -eq 1 -and
  $origAfterReplay.lastReplayedJobId -eq $replayedJobId -and
  $replayedFinal.replayedFromJobId -eq $origFailed._id -and
  $replayedFinal.status -eq "completed"
)
$allOk = (Report-Check "Safe DLQ Replay" $replayOk "orig=$($origAfterReplay._id) status=$($origAfterReplay.status) replayCount=$($origAfterReplay.replayCount) | new=$replayedJobId status=$($replayedFinal.status) replayedFrom=$($replayedFinal.replayedFromJobId)") -and $allOk

# Final metrics snapshot
$metricsRes = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/metrics").Data.data
Write-Host "`n=== Live /api/metrics Snapshot ==="
Write-Host ($metricsRes | ConvertTo-Json -Compress)

if ($allOk) {
  Write-Host "`nALL DAY 12 LOAD & REPLAY CHECKS PASSED."
  exit 0
} else {
  Write-Host "`nDAY 12 CHECKS FAILED."
  exit 1
}
