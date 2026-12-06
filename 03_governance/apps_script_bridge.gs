/**
 * ============================================================================
 * LUN (룬) v1.1 클라우드 원격 명령·상태 브릿지 (Google Apps Script Web App)
 * ============================================================================
 * 소속 부서: 03_governance | 헌법 근거: CONST-LUN-OS-01 제9조, 제11조
 * 비용: 0원 (Google Sheets + Google Apps Script 무료 쿼터)
 *
 * [문대표님 5분 배포 가이드]
 * 1. Google Drive에서 새 구글 스프레드시트 생성 (예: "LUN_Command_Hub_v1.1").
 * 2. 상단 메뉴 [확장 프로그램] -> [Apps Script] 클릭 후, 기본 코드를 모두 지우고
 *    이 파일 전체를 붙여넣고 저장(Ctrl+S)합니다.
 * 3. 좌측 톱니바퀴 [프로젝트 설정] -> [스크립트 속성] -> [스크립트 속성 추가]:
 *    - 속성: LUN_SECRET_TOKEN
 *    - 값: 본인만 아는 16자 이상 랜덤 문자열 (절대 GitHub에 커밋하지 마세요!)
 * 4. 상단 함수 선택 드롭다운에서 `initializeLunSheets` 선택 후 [실행] 1회 클릭
 *    (권한 승인 진행 -> Command_Queue, System_State, Asset_Index 시트 자동 생성).
 * 5. 우측 상단 [배포] -> [새 배포] -> 유형: [웹 앱]:
 *    - 설명: LUN Bridge v1.1
 *    - 다음 사용자 권한으로 실행: 나(본인 계정)
 *    - 액세스 권한이 있는 사용자: 모든 사용자 (※ 단, 모든 요청은 LUN_SECRET_TOKEN 검증 필수!)
 *    -> [배포] 후 생성된 "웹 앱 URL"을 대시보드 설정 및 로컬 환경변수(LUN_BRIDGE_URL)에 입력합니다.
 * ============================================================================
 */

const SHEET_NAMES = {
  QUEUE: 'Command_Queue',
  STATE: 'System_State',
  ASSETS: 'Asset_Index',
};

// 로컬 PC 집중 배치(1번 엔진 우선 / 오프라인 시 2번 클라우드 보조)로 자동 분류할 키워드
const LOCAL_TASK_KEYWORDS = [
  '3d', '블렌더', 'blender', '렌더', 'render', '영상 편집', '숏폼 렌더',
  '로컬', 'local', '코드', '빌드', 'build', '스크립트 실행', 'sync', '동기화',
  '이미지 생성', '고해상도', '목업', '아트워크', '브라우저', '랜딩', 'html', '파일 생성', '깃허브', 'github', '배포'
];

/**
 * 3개 핵심 시트(Command_Queue, System_State, Asset_Index) 자동 초기화
 */
function initializeLunSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureSheet_(ss, SHEET_NAMES.QUEUE, [
    'Command_ID', 'Created_At', 'Source', 'Command_Text',
    'Execution_Mode', 'Status', 'Cloud_Response', 'Completed_At'
  ]);

  const stateSheet = ensureSheet_(ss, SHEET_NAMES.STATE, [
    'Key', 'JSON_Value', 'Updated_At'
  ]);
  if (stateSheet.getLastRow() === 1) {
    const initialState = {
      system: {
        name: 'LUN (룬) 커맨드 센터',
        version: 'v1.1 Cloud-Hybrid',
        constitution: 'CONST-LUN-OS-01 v2.3',
        commander: '문대표님',
        brand: 'XLUN',
        status: 'OPERATIONAL',
        last_updated: nowIso_(),
      }
    };
    stateSheet.appendRow(['lun_state', JSON.stringify(initialState), nowIso_()]);
  }

  ensureSheet_(ss, SHEET_NAMES.ASSETS, [
    'Asset_ID', 'Name', 'Category', 'Storage_Type', 'Link_Or_Path', 'Updated_At'
  ]);

  return 'LUN v1.1 3개 시트 초기화 완료';
}

/**
 * Gemini 외부 호출 권한(UrlFetchApp) 1회 승인 및 동작 확인용 테스트 함수
 */
function testGeminiBridge() {
  const reply = callGeminiFlash_('문대표님께 룬(LUN) 24시간 자동응답 개통 완료 1줄 보고해줘');
  Logger.log('GEMINI_TEST_REPLY: ' + reply);
  return reply;
}

/**
 * 캐시된 구형 OAuth 권한 초기화 (신규 권한 재승인 트리거용)
 */
function resetAuth() {
  ScriptApp.invalidateAuth();
}

/**
 * 문대표님 본인 메일(sgstarceo@gmail.com) 1건 테스트 발송 및 메일 권한 확인용
 */
function testSelfMail() {
  const me = Session.getEffectiveUser().getEmail();
  const subject = '[XLUN 시스템 테스트] 룬(LUN) 다이렉트 메일 정상 발신 확인';
  const body =
    '문대표님, 안녕하십니까. AI 오케스트레이터 룬(LUN)입니다.\n\n' +
    '방금 승인하신 다이렉트 메일 발송 엔진 테스트 메일입니다.\n' +
    '• 발송 시각: ' + nowIso_() + '\n' +
    '• 수신 계정: ' + me + ' (본인 전용 안전 발송)\n' +
    '• 추가 비용: 0원 (Google Apps Script 무료 쿼터)\n\n' +
    '이 메일이 받은편지함에 정상 도착했다면 룬(LUN) 메일 발송 엔진 개통이 완료된 것입니다.';
  MailApp.sendEmail(me, subject, body);
  Logger.log('SELF_MAIL_SENT_TO: ' + me);
  return me;
}

function ensureInitialized_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(SHEET_NAMES.QUEUE) ||
      !ss.getSheetByName(SHEET_NAMES.STATE) ||
      !ss.getSheetByName(SHEET_NAMES.ASSETS)) {
    initializeLunSheets();
  }
}

/**
 * GET 요청 처리:
 * - ?action=ping&token=...       : 브릿지 연결 확인
 * - ?action=state&token=...      : System_State JSON + 최근 Command_Queue 반환
 * - ?action=pending&token=...    : sync_local_pc.py --in 용 PENDING_LOCAL 작업 목록 반환
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    if (!verifyToken_(params.token)) {
      return jsonResponse_({ ok: false, error: 'UNAUTHORIZED: 유효하지 않은 LUN_SECRET_TOKEN 입니다.' });
    }

    ensureInitialized_();
    const action = (params.action || 'state').toLowerCase();

    if (action === 'ping') {
      return jsonResponse_({ ok: true, service: 'LUN Bridge v1.1', timestamp: nowIso_() });
    }

    if (action === 'pending') {
      const pending = getQueueItems_('PENDING_LOCAL', 50);
      return jsonResponse_({ ok: true, count: pending.length, tasks: pending, timestamp: nowIso_() });
    }

    // 기본값: action === 'state'
    const stateObj = readSystemState_();
    const recentQueue = getQueueItems_(null, 20);
    return jsonResponse_({
      ok: true,
      state: stateObj,
      command_queue: recentQueue,
      timestamp: nowIso_(),
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

/**
 * POST 요청 처리:
 * - action: 'command'  -> 외부 대시보드(음성/텍스트) 원격 명령 적재 및 CLOUD/LOCAL 분류
 * - action: 'sync_out' -> 집 PC 종료 전 lun_state.json, asset_index, 완료 태스크 일괄 반영
 */
function doPost(e) {
  try {
    const body = parsePostBody_(e);
    const token = body.token || (e && e.parameter ? e.parameter.token : '');
    if (!verifyToken_(token)) {
      return jsonResponse_({ ok: false, error: 'UNAUTHORIZED: 유효하지 않은 LUN_SECRET_TOKEN 입니다.' });
    }

    ensureInitialized_();
    const action = String(body.action || 'command').toLowerCase();

    if (action === 'command') {
      return handleCommandEnqueue_(body);
    }

    if (action === 'approve') {
      return handleApprove_(body);
    }

    if (action === 'sync_out') {
      return handleSyncOut_(body);
    }

    if (action === 'update_command') {
      return handleUpdateCommand_(body);
    }

    if (action === 'youtube_update') {
      return handleYouTubeUpdate_(body);
    }

    return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

/**
 * 원격 명령 적재 및 [CLOUD 즉시 실행] vs [LOCAL PC 대기열] 자동 분류
 */
function handleCommandEnqueue_(body) {
  const text = String(body.command || '').trim();
  if (!text) {
    return jsonResponse_({ ok: false, error: 'EMPTY_COMMAND: 명령 내용이 비어 있습니다.' });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.QUEUE);
  const rand = Math.floor(100 + Math.random() * 900);
  const cmdId = 'CMD-' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss') + '-' + rand;
  const source = String(body.source || 'REMOTE_WEB');
  const requestedMode = String(body.mode || 'AUTO').toUpperCase();

  let execMode = 'CLOUD_IMMEDIATE';
  if (requestedMode === 'LOCAL' || requestedMode === 'PENDING_LOCAL') {
    execMode = 'LOCAL_PC';
  } else if (requestedMode === 'CLOUD' || requestedMode === 'CLOUD_IMMEDIATE') {
    execMode = 'CLOUD_IMMEDIATE';
  } else {
    const lower = text.toLowerCase();
    const isLocal = LOCAL_TASK_KEYWORDS.some(function(kw) { return lower.indexOf(kw) !== -1; });
    execMode = isLocal ? 'LOCAL_PC' : 'CLOUD_IMMEDIATE';
  }

  let status = '';
  let cloudResponse = '';
  let completedAt = '';

  if (execMode === 'CLOUD_IMMEDIATE') {
    const geminiReply = callGeminiFlash_(text);
    if (geminiReply) {
      status = 'DONE';
      cloudResponse = geminiReply;
      completedAt = nowIso_();
    } else {
      status = 'CLOUD_QUEUED';
      cloudResponse =
        '[CLOUD 즉시 접수] 문대표님 명령을 수신했습니다. ' +
        '경량 리서치·요약·기획 브리프 초안 큐에 등록되었으며, ' +
        '외부 게시·결제 등 비가역 액션은 최종 승인 전까지 실행되지 않습니다.';
    }
  } else {
    status = 'PENDING_LOCAL';
    cloudResponse =
      '[LOCAL PC 대기열] 고부하/로컬 작업으로 분류되어 Command_Queue에 적재되었습니다. ' +
      '집 PC 가동 시 `sync_local_pc.py --in` 실행으로 자동 수신됩니다.';
  }

  sheet.appendRow([
    cmdId, nowIso_(), source, text, execMode, status, cloudResponse, completedAt
  ]);

  return jsonResponse_({
    ok: true,
    command_id: cmdId,
    execution_mode: execMode,
    status: status,
    cloud_response: cloudResponse,
    timestamp: nowIso_(),
  });
}

/**
 * 무료 Gemini Flash REST API 호출 (스크립트 속성 GEMINI_API_KEY 사용 — 하드코딩 금지)
 */
function callGeminiFlash_(commandText) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) return '';

  const systemPrompt =
    '너는 문경동 대표님(공식 호칭: 문대표님, 브랜드: XLUN)을 보좌하는 자비스형 AI 총괄 오케스트레이터 룬(LUN)이다. ' +
    '운영 헌법(CONST-LUN-OS-01): 여가시간 확보(평일 19:30~21:00 운동, 22:00~07:00 수면, 주말 자유), 크레딧 상한 엄수(추가 비용 0원), ' +
    '개인(XLUN)과 직장 공사 구분, 비가역 외부 액션(이메일·게시·결제)은 문대표님 최종 승인 필수. ' +
    '문대표님의 지시에 대해 핵심만 명료하고 실용적으로 한국어 보고서 형태로 바로 작성해 답변하라.';

  const payload = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: commandText }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 2048 }
  };

  const models = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  for (var i = 0; i < models.length; i++) {
    try {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
        models[i] + ':generateContent?key=' + encodeURIComponent(apiKey);
      const res = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      const code = res.getResponseCode();
      const rawText = res.getContentText();
      if (code === 200) {
        const json = JSON.parse(rawText);
        const cand = json && json.candidates && json.candidates[0];
        const parts = cand && cand.content && cand.content.parts;
        if (Array.isArray(parts) && parts.length > 0) {
          const textOut = parts
            .filter(function(p) { return p && p.text && !p.thought; })
            .map(function(p) { return p.text; })
            .join('\n')
            .trim();
          if (textOut) return textOut;
        }
        Logger.log('EMPTY_PARTS [' + models[i] + ']: ' + rawText.slice(0, 300));
      } else {
        Logger.log('HTTP_' + code + ' [' + models[i] + ']: ' + rawText.slice(0, 300));
      }
    } catch (e) {
      Logger.log('FETCH_ERR [' + models[i] + ']: ' + String(e));
    }
  }
  return '';
}

/**
 * 문대표님 보고서 [✅ 승인] 시트 실시간 기록 + 메일 발송 요청 시 본인 메일 안전 발송
 */
function handleApprove_(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const qSheet = ss.getSheetByName(SHEET_NAMES.QUEUE);
  const now = nowIso_();
  const cmdId = String(body.command_id || '');
  const title = String(body.title || '승인된 안건');
  const reportBody = String(body.body || '');

  // 기존 행이 있으면 Status를 APPROVED로 갱신, 없으면 새 승인 로그 행 추가
  let updated = false;
  if (cmdId && qSheet.getLastRow() >= 2) {
    const vals = qSheet.getRange(2, 1, qSheet.getLastRow() - 1, 8).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === cmdId) {
        qSheet.getRange(i + 2, 6).setValue('APPROVED');
        qSheet.getRange(i + 2, 8).setValue(now);
        updated = true;
        break;
      }
    }
  }
  if (!updated) {
    const rand = Math.floor(100 + Math.random() * 900);
    const appId = 'APP-' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss') + '-' + rand;
    qSheet.appendRow([appId, now, 'HUD_APPROVE', title, 'CLOUD_IMMEDIATE', 'APPROVED', reportBody.slice(0, 1000), now]);
  }

  // 제9조 안전장치: 메일 발송 관련 승인 시 오직 문대표님 본인 메일 계정으로만 발송
  let mailSent = false;
  let mailTarget = '';
  const combined = title + ' ' + reportBody;
  if (combined.indexOf('메일') !== -1 || combined.indexOf('발송') !== -1) {
    try {
      const me = Session.getEffectiveUser().getEmail();
      if (me) {
        MailApp.sendEmail(
          me,
          '[XLUN · 룬(LUN) 승인 발송] ' + title.slice(0, 60),
          '문대표님께서 승인하신 보고서 내용입니다.\n\n' +
          '• 승인 시각: ' + now + '\n' +
          '• 수신 계정: ' + me + ' (본인 전용 안전 발송)\n\n' +
          '----------------------------------------\n' +
          reportBody
        );
        mailSent = true;
        mailTarget = me;
      }
    } catch (e) {
      Logger.log('MAIL_ERR: ' + String(e));
    }
  }

  return jsonResponse_({
    ok: true,
    status: 'APPROVED',
    mail_sent: mailSent,
    mail_target: mailTarget,
    approved_at: now,
  });
}

/**
 * 로컬 PC Sync-Out 반영 (System_State 갱신 + Asset_Index 갱신 + 완료 명령 상태 업데이트)
 */
function handleSyncOut_(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = nowIso_();

  // 1. System_State 갱신
  if (body.lun_state) {
    const stateSheet = ss.getSheetByName(SHEET_NAMES.STATE);
    const jsonStr = typeof body.lun_state === 'string'
      ? body.lun_state
      : JSON.stringify(body.lun_state);
    if (stateSheet.getLastRow() >= 2) {
      stateSheet.getRange(2, 1, 1, 3).setValues([['lun_state', jsonStr, now]]);
    } else {
      stateSheet.appendRow(['lun_state', jsonStr, now]);
    }
  }

  // 2. Asset_Index 갱신 (옵션)
  if (Array.isArray(body.assets) && body.assets.length > 0) {
    const assetSheet = ss.getSheetByName(SHEET_NAMES.ASSETS);
    if (assetSheet.getLastRow() > 1) {
      assetSheet.getRange(2, 1, assetSheet.getLastRow() - 1, 6).clearContent();
    }
    const rows = body.assets.map(function(a) {
      return [
        String(a.id || ''),
        String(a.name || ''),
        String(a.category || ''),
        String(a.storage || a.cost_model || 'local'),
        String(a.path || a.link || ''),
        now
      ];
    });
    assetSheet.getRange(2, 1, rows.length, 6).setValues(rows);
  }

  // 3. 완료된 Command_ID 상태 DONE 마킹 (옵션)
  let updatedCount = 0;
  if (Array.isArray(body.completed_command_ids) && body.completed_command_ids.length > 0) {
    const idSet = {};
    body.completed_command_ids.forEach(function(id) { idSet[String(id)] = true; });
    const qSheet = ss.getSheetByName(SHEET_NAMES.QUEUE);
    const lastRow = qSheet.getLastRow();
    if (lastRow >= 2) {
      const vals = qSheet.getRange(2, 1, lastRow - 1, 8).getValues();
      for (var i = 0; i < vals.length; i++) {
        if (idSet[String(vals[i][0])]) {
          qSheet.getRange(i + 2, 6).setValue('DONE');
          qSheet.getRange(i + 2, 8).setValue(now);
          updatedCount++;
        }
      }
    }
  }

  return jsonResponse_({
    ok: true,
    synced_at: now,
    completed_marked: updatedCount,
    message: 'Sync-Out 완료: System_State 및 시트 데이터가 최신화되었습니다.',
  });
}

/**
 * 1번(집 PC Auto-Dispatcher) · 2번(GitHub Actions 클라우드 워커) 공용 명령 상태·응답 갱신
 */
function handleUpdateCommand_(body) {
  const cmdId = String(body.command_id || '').trim();
  if (!cmdId) {
    return jsonResponse_({ ok: false, error: 'MISSING_COMMAND_ID' });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const qSheet = ss.getSheetByName(SHEET_NAMES.QUEUE);
  const lastRow = qSheet.getLastRow();
  const now = nowIso_();

  if (lastRow >= 2) {
    const vals = qSheet.getRange(2, 1, lastRow - 1, 8).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === cmdId) {
        if (body.status) {
          qSheet.getRange(i + 2, 6).setValue(String(body.status));
        }
        if (body.cloud_response !== undefined && body.cloud_response !== null) {
          qSheet.getRange(i + 2, 7).setValue(String(body.cloud_response));
        }
        if (String(body.status) === 'DONE' || String(body.status) === 'WAITING_HOME_PC') {
          qSheet.getRange(i + 2, 8).setValue(now);
        }
        return jsonResponse_({
          ok: true,
          command_id: cmdId,
          status: String(body.status || vals[i][5]),
          updated_at: now,
        });
      }
    }
  }
  return jsonResponse_({ ok: false, error: 'COMMAND_NOT_FOUND: ' + cmdId });
}

/**
 * YouTube Data API v3 권한 1회 승인 및 연결 테스트용 함수 (Apps Script 에디터에서 1회 실행)
 */
function testYouTubeAuth() {
  const res = YouTube.Channels.list('snippet,statistics', { mine: true });
  const ch = res && res.items && res.items[0];
  const info = ch
    ? (ch.snippet.title + ' | views=' + ch.statistics.viewCount + ' | videos=' + ch.statistics.videoCount)
    : 'NO_CHANNEL_FOUND';
  Logger.log('YOUTUBE_AUTH_OK: ' + info);
  return info;
}

/**
 * XLUN 유튜브 영상 제목·설명·태그·썸네일 자동 교체 (헌법 제9조: 승인된 요청 전용)
 * body: { token, action: 'youtube_update', video_id, title?, description?, tags?, category_id?, thumbnail_url? }
 */
function handleYouTubeUpdate_(body) {
  const videoId = String(body.video_id || '').trim();
  if (!videoId) {
    return jsonResponse_({ ok: false, error: 'MISSING_VIDEO_ID' });
  }

  const listRes = YouTube.Videos.list('snippet', { id: videoId });
  if (!listRes || !listRes.items || listRes.items.length === 0) {
    return jsonResponse_({ ok: false, error: 'VIDEO_NOT_FOUND: ' + videoId });
  }

  const snippet = listRes.items[0].snippet;
  let metaUpdated = false;

  if (body.title || body.description || Array.isArray(body.tags)) {
    const newSnippet = {
      title: body.title ? String(body.title) : snippet.title,
      description: (body.description !== undefined && body.description !== null)
        ? String(body.description)
        : snippet.description,
      categoryId: body.category_id ? String(body.category_id) : (snippet.categoryId || '22'),
      tags: Array.isArray(body.tags) ? body.tags.map(String) : (snippet.tags || [])
    };
    YouTube.Videos.update({ id: videoId, snippet: newSnippet }, 'snippet');
    metaUpdated = true;
  }

  let thumbUpdated = false;
  let thumbError = '';
  if (body.thumbnail_url) {
    try {
      const resp = UrlFetchApp.fetch(String(body.thumbnail_url), { muteHttpExceptions: true });
      if (resp.getResponseCode() === 200) {
        const blob = resp.getBlob().setContentType('image/jpeg');
        YouTube.Thumbnails.set(videoId, blob);
        thumbUpdated = true;
      } else {
        thumbError = 'THUMB_HTTP_' + resp.getResponseCode();
      }
    } catch (e) {
      thumbError = String(e);
    }
  }

  return jsonResponse_({
    ok: true,
    video_id: videoId,
    meta_updated: metaUpdated,
    thumbnail_updated: thumbUpdated,
    thumbnail_error: thumbError,
    updated_at: nowIso_(),
  });
}

// ============================================================================
// 내부 헬퍼 함수
// ============================================================================

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function verifyToken_(incomingToken) {
  const expected = PropertiesService.getScriptProperties().getProperty('LUN_SECRET_TOKEN');
  if (!expected) {
    // 보안 원칙(제9조·제11조): 스크립트 속성에 토큰이 미설정된 상태면 모든 외부 요청 차단
    return false;
  }
  return Boolean(incomingToken) && String(incomingToken) === String(expected);
}

function readSystemState_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.STATE);
  if (!sheet || sheet.getLastRow() < 2) return {};
  const raw = sheet.getRange(2, 2).getValue();
  try {
    return JSON.parse(String(raw));
  } catch (e) {
    return { parse_error: String(e) };
  }
}

function getQueueItems_(filterStatus, limit) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.QUEUE);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  const list = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    if (!r[0]) continue;
    if (filterStatus && String(r[5]) !== filterStatus) continue;
    list.push({
      command_id: String(r[0]),
      created_at: String(r[1]),
      source: String(r[2]),
      command: String(r[3]),
      execution_mode: String(r[4]),
      status: String(r[5]),
      cloud_response: String(r[6]),
      completed_at: String(r[7]),
    });
    if (list.length >= limit) break;
  }
  return list;
}

function parsePostBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  try {
    return JSON.parse(e.postData.contents);
  } catch (err) {
    return {};
  }
}

function nowIso_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss'+09:00'");
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
