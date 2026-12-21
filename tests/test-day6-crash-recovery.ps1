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

Write-Host "=== Day 6 Real Worker Crash & Self-Healing Test ==="

# 1. Submit report_generation job with simulateDelayMs=12000
$jobBody = @{
  type        = "report_generation"
  priority    = 5
  maxAttempts = 3
  payload     = @{
    reportId        = "RPT-CRASH-TEST"
    format          = "pdf"
    simulateDelayMs = 12000
  }
} | ConvertTo-Json -Depth 4

$created = Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $jobBody
$jobId = $created.data._id
Write-Host "Created job: $jobId (reportId=RPT-CRASH-TEST, simulateDelayMs=12000)"

# 2. Poll every 500ms until status === "running" and capture workerId
$killedWorkerId = $null
$startPoll = Get-Date
while (((Get-Date) - $startPoll).TotalSeconds -lt 15) {
  $current = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$jobId").data
  if ($current.status -eq "running" -and $current.workerId) {
    $killedWorkerId = $current.workerId
    break
  }
  Start-Sleep -Milliseconds 500
}

if (-not $killedWorkerId) {
  throw "Timed out waiting for job $jobId to enter running state."
}

# 3. Extract Docker container ID prefix from workerId and hard-kill (SIGKILL)
$containerId = $killedWorkerId -replace "^worker-", ""
Write-Host "Job is running on $killedWorkerId (container=$containerId). Killing container with SIGKILL..."
docker kill $containerId | Out-Null
$killTime = Get-Date
Write-Host "Killed worker $killedWorkerId at $($killTime.ToUniversalTime().ToString('o')). Waiting for self-healing recovery and failover..."

# 4. Poll until job reaches completed (up to 45s)
$finalJob = $null
$recoveryDeadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $recoveryDeadline) {
  $current = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$jobId").data
  if ($current.status -eq "completed") {
    $finalJob = $current
    break
  }
  Start-Sleep -Milliseconds 1000
}

if (-not $finalJob) {
  $finalJob = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$jobId").data
}

$elapsedSec = [math]::Round(((Get-Date) - $killTime).TotalSeconds, 1)
Write-Host "Post-kill wait ended after ${elapsedSec}s: status=$($finalJob.status), attempts=$($finalJob.attempts), workerId=$($finalJob.workerId)"

# 5. Fetch attempts
$attempts = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$jobId/attempts").data
Write-Host "`nJob Attempts:"
foreach ($a in $attempts) {
  Write-Host "  - attempt=$($a.attemptNumber) | status=$($a.status) | worker=$($a.workerId) | durationMs=$($a.durationMs) | error=$($a.error)"
}

# Query MongoDB workers & incidents collections
$mongoScript = @"
const dbRef = db.getSiblingDB("resqmesh");
const workerDoc = dbRef.workers.findOne({ workerId: "$killedWorkerId" });
const workerFailureInc = dbRef.incidents.find({
  type: "worker_failure",
  "metadata.workerId": "$killedWorkerId",
}).sort({ createdAt: -1 }).limit(1).toArray();
const jobRecoveredInc = dbRef.incidents.find({
  type: "job_recovered",
  "metadata.jobId": "$jobId",
}).sort({ createdAt: -1 }).limit(1).toArray();
print("MONGO_RESULT:" + JSON.stringify({
  killedWorkerStatus: workerDoc ? workerDoc.status : null,
  workerFailureIncident: workerFailureInc.length > 0 ? workerFailureInc[0].incidentId : null,
  jobRecoveredIncident: jobRecoveredInc.length > 0 ? jobRecoveredInc[0].incidentId : null,
}));
"@

$mongoOut = $mongoScript | docker exec -i resqmesh-mongodb mongosh --quiet
$mongoLine = ($mongoOut | Where-Object { $_ -like "*MONGO_RESULT:*" } | Select-Object -Last 1)
$mongoJson = $mongoLine.Substring($mongoLine.IndexOf("MONGO_RESULT:") + "MONGO_RESULT:".Length)
$mongoData = $mongoJson | ConvertFrom-Json

# Wait up to 16s if needed for PEL sweep to reach 0
$pelCount = -1
$pelDeadline = (Get-Date).AddSeconds(16)
while ((Get-Date) -lt $pelDeadline) {
  $rawPending = docker exec resqmesh-redis redis-cli --raw XPENDING resqmesh:jobs:stream resqmesh-workers
  $firstLine = ($rawPending | Select-Object -First 1).Trim()
  $pelCount = [int]$firstLine
  if ($pelCount -eq 0) { break }
  Start-Sleep -Milliseconds 1000
}

Write-Host "`n=== Verification Checks ==="
$allOk = $true

$c1 = ($finalJob.status -eq "completed" -and $finalJob.attempts -eq 2)
$allOk = (Report-Check "Job Completed on Retry" $c1 "status=$($finalJob.status), attempts=$($finalJob.attempts)") -and $allOk

$c2 = ($null -ne $finalJob.workerId -and $finalJob.workerId -ne $killedWorkerId)
$allOk = (Report-Check "Failover Worker Different" $c2 "killed=$killedWorkerId, final=$($finalJob.workerId)") -and $allOk

$att1 = $attempts | Where-Object { $_.attemptNumber -eq 1 }
$att2 = $attempts | Where-Object { $_.attemptNumber -eq 2 }
$c3 = ($attempts.Count -eq 2 -and $att1.status -eq "failed" -and $att1.workerId -eq $killedWorkerId -and $att2.status -eq "completed" -and $att2.workerId -ne $killedWorkerId)
$allOk = (Report-Check "Attempt History" $c3 "count=$($attempts.Count), attempt1=$($att1.status)/$($att1.workerId), attempt2=$($att2.status)/$($att2.workerId)") -and $allOk

$c4 = ($mongoData.killedWorkerStatus -eq "stale")
$allOk = (Report-Check "Killed Worker Marked Stale" $c4 "workers[$killedWorkerId].status=$($mongoData.killedWorkerStatus)") -and $allOk

$c5 = ($null -ne $mongoData.workerFailureIncident -and $null -ne $mongoData.jobRecoveredIncident)
$allOk = (Report-Check "Incidents Logged" $c5 "worker_failure=$($mongoData.workerFailureIncident), job_recovered=$($mongoData.jobRecoveredIncident)") -and $allOk

$c6 = ($pelCount -eq 0)
$allOk = (Report-Check "Redis Stream PEL Cleared" $c6 "XPENDING count=$pelCount") -and $allOk

# 6. Restore 3 healthy workers
Write-Host "`nRestoring 3 healthy worker replicas..."
docker compose up -d --scale worker=3 | Out-Null

if ($allOk) {
  Write-Host "`nALL DAY 6 CRASH RECOVERY CHECKS PASSED."
  exit 0
} else {
  Write-Host "`nDAY 6 CRASH RECOVERY CHECKS FAILED."
  exit 1
}
