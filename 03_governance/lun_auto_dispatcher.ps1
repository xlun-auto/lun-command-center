<#
================================================================================
LUN (룬) 1번 엔진 — 집 PC 무인 자동 감시기 (Auto-Dispatcher Daemon)
================================================================================
- 역할: 30초마다 Google Apps Script Bridge(Command_Queue)를 폴링(크레딧 0%).
  새로운 PENDING_LOCAL 또는 WAITING_HOME_PC 명령이 감지되면:
  1) Command_Queue 상태를 IN_PROGRESS로 즉시 전환 (2번 클라우드 워커와 중복 방지)
  2) Antigravity 로컬 HTTP API(ConversationService/CreateConversation)로
     깨끗한 새 작업 세션을 자동 기동하여 무인 실물 제작 → Git 푸시 → DONE 보고 수행.
- 실행: 백그라운드 데몬으로 1회 켜두면 문대표님은 Antigravity를 열 필요 없이
  LUN 웹 대시보드 지시창 하나만으로 모든 실물 작업을 지시·확인할 수 있습니다.
================================================================================
#>

param(
  [int]$PollSeconds = 30,
  [switch]$RunOnce
)

$ErrorActionPreference = 'Continue'
$RootDir = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $RootDir '.env.local'
$LogFile = Join-Path $PSScriptRoot 'dispatcher.log'
$StateFile = Join-Path $PSScriptRoot 'dispatcher_seen.json'

function Write-Log($msg) {
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  $line = "[$ts] $msg"
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

# .env.local 로드 (절대 Git 커밋 금지 파일)
$envMap = @{}
if (Test-Path $EnvFile) {
  Get-Content $EnvFile | ForEach-Object {
    if ($_ -match '^\s*([^#=]+?)\s*=\s*(.+?)\s*$') {
      $envMap[$matches[1]] = $matches[2].Trim('"').Trim("'")
    }
  }
}

$BridgeUrl   = if ($env:LUN_BRIDGE_URL)   { $env:LUN_BRIDGE_URL }   else { $envMap['LUN_BRIDGE_URL'] }
$SecretToken = if ($env:LUN_SECRET_TOKEN) { $env:LUN_SECRET_TOKEN } else { $envMap['LUN_SECRET_TOKEN'] }
$LsAddress   = $env:ANTIGRAVITY_LS_ADDRESS
$CsrfToken   = $env:ANTIGRAVITY_CSRF_TOKEN
$ProjectId   = $env:ANTIGRAVITY_PROJECT_ID

if (-not $BridgeUrl -or -not $SecretToken) {
  Write-Log "ERROR: LUN_BRIDGE_URL 또는 LUN_SECRET_TOKEN이 설정되지 않았습니다."
  exit 1
}

if (-not $LsAddress -or -not $CsrfToken) {
  Write-Log "ERROR: ANTIGRAVITY_LS_ADDRESS / ANTIGRAVITY_CSRF_TOKEN 환경변수가 없습니다. Antigravity 세션 내에서 기동하세요."
  exit 1
}

# 중복 기동 방지용 처리 ID 집합 로드
$seenIds = @{}
if (Test-Path $StateFile) {
  try {
    $loaded = Get-Content $StateFile -Raw | ConvertFrom-Json
    foreach ($id in $loaded) { $seenIds[[string]$id] = $true }
  } catch {}
}

function Save-SeenIds {
  $arr = @($seenIds.Keys)
  $json = ConvertTo-Json -InputObject $arr -Compress
  [System.IO.File]::WriteAllText($StateFile, $json, [System.Text.UTF8Encoding]::new($false))
}

function Update-CommandStatus($cmdId, $status, $responseText) {
  try {
    $payload = @{
      action         = 'update_command'
      token          = $SecretToken
      command_id     = $cmdId
      status         = $status
      cloud_response = $responseText
    } | ConvertTo-Json -Depth 4 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
    Invoke-RestMethod -Uri $BridgeUrl -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 20 | Out-Null
  } catch {
    Write-Log "WARN: update_command 실패 ($cmdId -> $status): $($_.Exception.Message)"
  }
}

function Start-AntigravityTask($task) {
  $cmdId   = [string]$task.command_id
  $cmdText = if ($task.command) { [string]$task.command } else { [string]$task.command_text }
  $created = [string]$task.created_at
  if (-not $cmdText.Trim()) {
    Write-Log "SKIP: 빈 명령 무시 [$cmdId]"
    $seenIds[$cmdId] = $true
    Save-SeenIds
    return
  }

  Write-Log "DISPATCH: 새 실물 작업 감지 [$cmdId] -> $cmdText"

  # 1) 즉시 IN_PROGRESS 마킹 (2번 클라우드 워커와 중복 실행 방지 + 대시보드 즉시 표시)
  Update-CommandStatus $cmdId 'IN_PROGRESS' "⚡ [집 PC Antigravity 엔진 자동 착수] 명령($cmdId)을 수신하여 백그라운드 멀티에이전트 작업을 시작했습니다. 완료 시 보고서와 결과 링크가 이곳에 자동 표시됩니다."

  # 2) 새 Antigravity 대화 자동 생성 (깔끔한 컨텍스트, 크레딧 절약)
  $promptText = @"
[LUN Auto-Dispatcher 자동 발령 명령]
- Command_ID: $cmdId
- 접수 시각: $created
- 워크스페이스: $RootDir
- Google Sheets Hub ID: 1tZKlRvHv_Eo5Y___t-A2VAWjExsdpfJ6vs7g0frMyH0

문대표님께서 LUN 웹 대시보드 지시창으로 아래 명령을 발령하셨습니다:
"$cmdText"

[필수 실행 규칙]
1. 운영 헌법(CONST-LUN-OS-01 v2.3) 준수: 문대표님 호칭, 추가 유료 API 0원, 외부 게시·결제·이메일 등 비가역 액션 금지, dashboard/ 무단 수정 금지.
2. 요청된 실물 작업(리서치·이미지 생성·문서·코드·랜딩페이지·브라우저 QA 등)을 $RootDir 하위에 완수하고 GitHub(origin main)에 커밋·푸시하세요.
3. 완료 후 반드시 Google Sheets Command_Queue의 Command_ID "$cmdId" 행을 Status="DONE" 및 한국어 마크다운 요약 보고서(라이브 URL 포함)로 갱신하세요 (Apps Script Bridge action="update_command" 또는 gsheets mutate batch 사용).
"@

  $reqBody = @{
    title  = "LUN Auto: $cmdId"
    model  = "flash"
    tags   = @("lun-auto-dispatcher")
    prompt = @(@{ text = $promptText })
  }
  if ($ProjectId -and $ProjectId -ne 'outside-of-project') {
    $reqBody['projectId'] = $ProjectId
  }

  $jsonBody = $reqBody | ConvertTo-Json -Depth 6
  $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($jsonBody)
  $headers = @{
    'Content-Type'             = 'application/json'
    'Connect-Protocol-Version' = '1'
    'x-antigravity-csrf-token' = $CsrfToken
  }

  $apiUrl = "http://$LsAddress/product.v1.ConversationService/CreateConversation"
  try {
    $resp = Invoke-RestMethod -Uri $apiUrl -Method Post -Headers $headers -Body $bodyBytes -TimeoutSec 20
    $convId = $resp.conversation.conversationId
    Write-Log "STARTED: Antigravity 새 세션 기동 완료 (Command=$cmdId, Conv=$convId)"
    $seenIds[$cmdId] = $true
    Save-SeenIds
  } catch {
    Write-Log "ERROR: CreateConversation 호출 실패 ($cmdId): $($_.Exception.Message)"
    Update-CommandStatus $cmdId 'PENDING_LOCAL' "⏳ [집 PC 1번 엔진] 일시 오류로 대기열(PENDING_LOCAL)로 안전 복구했습니다. 다음 주기에 자동 재시도합니다."
  }
}

Write-Log "=== LUN 1번 엔진(Auto-Dispatcher) 가동 시작 (폴링 주기: ${PollSeconds}초, 크레딧 0% 대기) ==="

while ($true) {
  try {
    $stateUrl = "${BridgeUrl}?action=state&token=$([uri]::EscapeDataString($SecretToken))"
    $res = Invoke-RestMethod -Uri $stateUrl -Method Get -TimeoutSec 20
    if ($res.ok -and $res.command_queue) {
      # PENDING_LOCAL, WAITING_HOME_PC, 또는 Gemini API 지연 폴백(CLOUD_QUEUED) 항목 중 미처리 건 탐색
      $targets = @($res.command_queue | Where-Object {
        ($_.status -eq 'PENDING_LOCAL' -or $_.status -eq 'WAITING_HOME_PC' -or $_.status -eq 'CLOUD_QUEUED') -and
        (-not $seenIds.ContainsKey([string]$_.command_id))
      })
      foreach ($t in $targets) {
        Start-AntigravityTask $t
      }
    }
  } catch {
    Write-Log "WARN: 폴링 오류 (다음 주기 재시도): $($_.Exception.Message)"
  }

  if ($RunOnce) { break }
  Start-Sleep -Seconds $PollSeconds
}
