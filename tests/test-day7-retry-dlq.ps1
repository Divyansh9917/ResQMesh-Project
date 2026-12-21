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

function Wait-ForJobTerminal {
  param([string]$JobId, [string[]]$TargetStatuses, [int]$TimeoutSeconds)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $job = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$JobId").data
    if ($TargetStatuses -contains $job.status) {
      return $job
    }
    Start-Sleep -Milliseconds 500
  }
  return (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$JobId").data
}

Write-Host "=== Day 7 Retries, Exponential Backoff, DLQ & Idempotent Effects ==="
$allOk = $true

# TEST 1: Transient Failure Recovers via Exponential Backoff
Write-Host "`n--- Test 1: Transient Failure Recovers via Exponential Backoff ---"
$b1 = @{
  type        = "simulated_failure"
  priority    = 4
  maxAttempts = 3
  payload     = @{ failUntilAttempt = 2 }
} | ConvertTo-Json -Depth 4
$j1 = (Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $b1).data
$j1Final = Wait-ForJobTerminal -JobId $j1._id -TargetStatuses @("completed", "failed") -TimeoutSeconds 25
$j1Attempts = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$($j1._id)/attempts").data
foreach ($a in $j1Attempts) {
  Write-Host "  - attempt=$($a.attemptNumber) | status=$($a.status) | backoffMs=$($a.backoffMs) | worker=$($a.workerId) | error=$($a.error)"
}
$a1 = $j1Attempts | Where-Object { $_.attemptNumber -eq 1 }
$a2 = $j1Attempts | Where-Object { $_.attemptNumber -eq 2 }
$a3 = $j1Attempts | Where-Object { $_.attemptNumber -eq 3 }
$t1Ok = (
  $j1Final.status -eq "completed" -and
  $j1Final.attempts -eq 3 -and
  $j1Attempts.Count -eq 3 -and
  $a1.status -eq "failed" -and
  $a2.status -eq "failed" -and
  $a3.status -eq "completed" -and
  $a2.backoffMs -gt $a1.backoffMs
)
$allOk = (Report-Check "Test 1 (Exponential Backoff Recovery)" $t1Ok "status=$($j1Final.status), attempts=$($j1Final.attempts), backoff1=$($a1.backoffMs)ms, backoff2=$($a2.backoffMs)ms") -and $allOk

# TEST 2: Retry Exhaustion Hits DLQ
Write-Host "`n--- Test 2: Retry Exhaustion Hits Dead Letter Queue ---"
$b2 = @{
  type        = "simulated_failure"
  priority    = 4
  maxAttempts = 3
  payload     = @{ errorMessage = "Day 7 permanent failure" }
} | ConvertTo-Json -Depth 4
$j2 = (Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $b2).data
$j2Final = Wait-ForJobTerminal -JobId $j2._id -TargetStatuses @("failed", "completed") -TimeoutSeconds 25
$dlqData2 = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/dlq").data
$dlqEntry2 = $dlqData2.entries | Where-Object { $_.jobId -eq $j2._id } | Select-Object -First 1

$mongoIncScript = @"
const dbRef = db.getSiblingDB("resqmesh");
const inc = dbRef.incidents.findOne({ type: "job_failed_dlq", "metadata.jobId": "$($j2._id)" });
print("DLQ_INC:" + (inc ? inc.incidentId : ""));
"@
$incOut = $mongoIncScript | docker exec -i resqmesh-mongodb mongosh --quiet
$incLine = ($incOut | Where-Object { $_ -like "*DLQ_INC:*" } | Select-Object -Last 1)
$incId = $incLine.Substring($incLine.IndexOf("DLQ_INC:") + "DLQ_INC:".Length).Trim()

$t2Ok = (
  $j2Final.status -eq "failed" -and
  $j2Final.attempts -eq 3 -and
  $j2Final.dlqReason -eq "max_attempts_exhausted" -and
  $null -ne $dlqEntry2 -and
  $incId.Length -gt 0
)
$allOk = (Report-Check "Test 2 (Retry Exhaustion -> DLQ)" $t2Ok "status=$($j2Final.status), attempts=$($j2Final.attempts), dlqReason=$($j2Final.dlqReason), dlqStreamId=$($dlqEntry2.streamId), incident=$incId") -and $allOk

# TEST 3: Non-Retryable Error Skips Retries & Goes Straight to DLQ
Write-Host "`n--- Test 3: Non-Retryable Error Goes Straight to DLQ ---"
$b3 = @{
  type        = "simulated_failure"
  priority    = 5
  maxAttempts = 5
  payload     = @{ nonRetryable = $true; errorMessage = "Bad downstream schema" }
} | ConvertTo-Json -Depth 4
$j3 = (Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $b3).data
$j3Final = Wait-ForJobTerminal -JobId $j3._id -TargetStatuses @("failed", "completed") -TimeoutSeconds 15
$dlqData3 = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/dlq").data
$dlqEntry3 = $dlqData3.entries | Where-Object { $_.jobId -eq $j3._id } | Select-Object -First 1

$t3Ok = (
  $j3Final.status -eq "failed" -and
  $j3Final.attempts -eq 1 -and
  $j3Final.dlqReason -eq "non_retryable_error" -and
  $null -ne $dlqEntry3
)
$allOk = (Report-Check "Test 3 (Non-Retryable -> Immediate DLQ)" $t3Ok "status=$($j3Final.status), attempts=$($j3Final.attempts), dlqReason=$($j3Final.dlqReason), dlqStreamId=$($dlqEntry3.streamId)") -and $allOk

# TEST 4: Idempotent Side-Effect Guard
Write-Host "`n--- Test 4: Idempotent Side-Effect Guard ---"
$rand = [guid]::NewGuid().ToString("N").Substring(0, 8)
$idemKey = "day7-idem-$rand"
$effectRedisKey = "resqmesh:effect:key:$idemKey"
$b4 = @{
  type           = "email_send"
  priority       = 5
  idempotencyKey = $idemKey
  payload        = @{ to = "idem@resqmesh.local"; subject = "Day 7 Effect Guard" }
} | ConvertTo-Json -Depth 4
$j4 = (Invoke-JsonApi -Method POST -Uri "$ApiUrl/api/jobs" -Body $b4).data
$j4First = Wait-ForJobTerminal -JobId $j4._id -TargetStatuses @("completed", "failed") -TimeoutSeconds 15
$firstMsgId = $j4First.result.messageId
$cachedValue = (docker exec resqmesh-redis redis-cli GET $effectRedisKey) | Out-String
$cachedExists = ($cachedValue.Trim().Length -gt 0)
Write-Host "  First completion: status=$($j4First.status), messageId=$firstMsgId, effectCached=$cachedExists"

# Reset job back to pending in MongoDB (simulate crash after side effect before DB commit)
$resetScript = @"
const dbRef = db.getSiblingDB("resqmesh");
dbRef.jobs.updateOne(
  { _id: ObjectId("$($j4._id)") },
  { `$set: { status: "pending", scheduledAt: new Date(), updatedAt: new Date() }, `$unset: { result: "" } }
);
print("RESET_DONE:true");
"@
$resetScript | docker exec -i resqmesh-mongodb mongosh --quiet | Out-Null

# Wait until Scheduler dispatches & Worker re-completes (attempts increases from 1 -> 2)
$j4Second = $null
$deadline4 = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline4) {
  $curr = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$($j4._id)").data
  if ($curr.attempts -ge 2 -and $curr.status -eq "completed") {
    $j4Second = $curr
    break
  }
  Start-Sleep -Milliseconds 500
}
if (-not $j4Second) {
  $j4Second = (Invoke-JsonApi -Method GET -Uri "$ApiUrl/api/jobs/$($j4._id)").data
}
$secondMsgId = $j4Second.result.messageId
$workerLogs = (docker compose logs worker --since 2m) | Out-String
$logHit = $workerLogs -match "Idempotent effect hit for key:$idemKey; skipping duplicate side effect"

$t4Ok = (
  $cachedExists -and
  $j4Second.status -eq "completed" -and
  $j4Second.attempts -eq 2 -and
  $secondMsgId -eq $firstMsgId -and
  $logHit
)
$allOk = (Report-Check "Test 4 (Idempotent Side-Effect Guard)" $t4Ok "cached=$cachedExists, attempts=$($j4Second.attempts), sameMessageId=$($secondMsgId -eq $firstMsgId) ($secondMsgId), logHit=$logHit") -and $allOk

# Check PEL is 0
Start-Sleep -Milliseconds 500
$rawPending = docker exec resqmesh-redis redis-cli --raw XPENDING resqmesh:jobs:stream resqmesh-workers
$pelCount = [int](($rawPending | Select-Object -First 1).Trim())
$pelOk = ($pelCount -eq 0)
$allOk = (Report-Check "Redis Stream PEL Empty" $pelOk "XPENDING count=$pelCount") -and $allOk

if ($allOk) {
  Write-Host "`nALL DAY 7 RETRY, DLQ & IDEMPOTENCY CHECKS PASSED."
  exit 0
} else {
  Write-Host "`nDAY 7 CHECKS FAILED."
  exit 1
}
