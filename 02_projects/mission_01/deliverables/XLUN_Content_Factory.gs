/**
 * ============================================================================
 * XLUN AI 숏폼·블로그 & 구글 시트 올인원 자동화 공장 (구매자 배포용 v1.0)
 * ============================================================================
 * 브랜드: XLUN × 친절한문PD | 추가 구독 비용: 0원 (Google Sheets + 무료 Gemini API)
 *
 * [기능 요약]
 * 1. 상단 메뉴 [⚡ XLUN 자동화 공장] 자동 생성
 * 2. 시트 1클릭 초기화 (Content_Studio, Prompt_Presets)
 * 3. 주제 1줄만 적고 [대기] 상태인 행을 일괄 처리하여
 *    ① 3초 훅 3종  ② 30초 숏폼 대본  ③ SEO 블로그 초안  ④ 썸네일 문구/비주얼 콘셉트
 *    4가지를 한 번에 자동 생성해 시트에 채워줍니다.
 * ============================================================================
 */

const XLUN_SHEETS = {
  STUDIO: 'Content_Studio',
  PRESETS: 'Prompt_Presets',
};

/**
 * 스프레드시트 열릴 때 상단 전용 메뉴 자동 등록
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚡ XLUN 자동화 공장')
    .addItem('1. 시트 초기 세팅 (최초 1회)', 'xlunSetupSheets')
    .addItem('2. 무료 Gemini API 키 등록', 'xlunSetApiKey')
    .addSeparator()
    .addItem('3. [대기] 항목 콘텐츠 일괄 생성 실행', 'xlunRunBatchFactory')
    .addItem('4. 선택된 행 1건만 테스트 생성', 'xlunRunSelectedRow')
    .addToUi();
}

/**
 * 1. 구매자용 작업 시트 자동 초기화
 */
function xlunSetupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let studio = ss.getSheetByName(XLUN_SHEETS.STUDIO);
  if (!studio) studio = ss.insertSheet(XLUN_SHEETS.STUDIO);
  if (studio.getLastRow() === 0) {
    const headers = [
      '상태', '주제 (1줄 입력)', '타겟 독자', '톤앤매너',
      '3초 훅 3종', '30초 숏폼 대본', 'SEO 블로그 초안', '썸네일·비주얼 콘셉트', '생성 시각'
    ];
    studio.appendRow(headers);
    studio.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1A1D24')
      .setFontColor('#F5B841');
    studio.setFrozenRows(1);

    // 구매자가 바로 테스트해 볼 수 있는 예시 1행 자동 삽입
    studio.appendRow([
      '대기',
      '직장인이 퇴근 후 30분 만에 AI로 숏폼 1개 완성하는 3단계 루틴',
      '시간 없는 3040 직장인 부업러',
      '친절하고 실용적인 전문가 톤',
      '', '', '', '', ''
    ]);
  }

  let presets = ss.getSheetByName(XLUN_SHEETS.PRESETS);
  if (!presets) presets = ss.insertSheet(XLUN_SHEETS.PRESETS);
  if (presets.getLastRow() === 0) {
    presets.appendRow(['프리셋명', '추가 지침 (시스템 프롬프트 보강용)']);
    presets.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#1A1D24').setFontColor('#F5B841');
    presets.appendRow(['친절한문PD 기본', '불필요한 미사여구 없이 첫 3초 공감 훅 → 3단계 실행법 → 오늘 바로 써먹을 행동 촉구(CTA) 순서로 작성한다.']);
    presets.appendRow(['수익화·전환 강조', '독자의 페인포인트를 수치로 짚어주고, 무료 팁 제공 후 자연스럽게 프로필 링크·템플릿 확인으로 연결한다.']);
  }

  SpreadsheetApp.getUi().alert('✅ XLUN 자동화 공장 시트 세팅이 완료되었습니다!\n이제 [2. 무료 Gemini API 키 등록]을 진행해 주세요.');
}

/**
 * 2. 구매자 본인의 무료 Gemini API 키를 안전하게 스크립트 속성에 저장
 */
function xlunSetApiKey() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt(
    '무료 Gemini API 키 등록',
    'Google AI Studio(aistudio.google.com/apikey)에서 발급받은 무료 API 키를 붙여넣어 주세요.\n(키는 이 시트 내부 속성에만 안전하게 저장됩니다.)',
    ui.ButtonSet.OK_CANCEL
  );
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const key = res.getResponseText().trim();
  if (!key || key.length < 20) {
    ui.alert('⚠️ 유효한 API 키가 아닙니다. 다시 확인해 주세요.');
    return;
  }
  PropertiesService.getScriptProperties().setProperty('XLUN_GEMINI_KEY', key);
  ui.alert('✅ API 키가 안전하게 저장되었습니다!\n이제 [3. 대기 항목 콘텐츠 일괄 생성 실행]을 눌러 바로 사용해 보세요.');
}

/**
 * 3. 상태가 [대기]인 행을 최대 5건씩 안전하게 일괄 생성 (무료 티어 쿼터 보호)
 */
function xlunRunBatchFactory() {
  const ui = SpreadsheetApp.getUi();
  const apiKey = PropertiesService.getScriptProperties().getProperty('XLUN_GEMINI_KEY');
  if (!apiKey) {
    ui.alert('⚠️ 먼저 상단 메뉴 [⚡ XLUN 자동화 공장 → 2. 무료 Gemini API 키 등록]을 완료해 주세요.');
    return;
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(XLUN_SHEETS.STUDIO);
  if (!sheet || sheet.getLastRow() < 2) {
    ui.alert('⚠️ 먼저 [1. 시트 초기 세팅]을 실행해 주세요.');
    return;
  }

  const maxPerRun = 5;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
  let processed = 0;
  let errors = 0;

  for (let i = 0; i < rows.length && processed < maxPerRun; i++) {
    const status = String(rows[i][0] || '').trim();
    const topic = String(rows[i][1] || '').trim();
    if (status !== '대기' || !topic) continue;

    const rowNum = i + 2;
    const target = String(rows[i][2] || '일반 독자').trim();
    const tone = String(rows[i][3] || '친절하고 명쾌한 전문가 톤').trim();

    sheet.getRange(rowNum, 1).setValue('생성 중...');
    SpreadsheetApp.flush();

    const result = xlunGenerateBundle_(apiKey, topic, target, tone);
    if (result.ok) {
      sheet.getRange(rowNum, 1).setValue('완료');
      sheet.getRange(rowNum, 5, 1, 5).setValues([[
        result.hooks,
        result.shortsScript,
        result.blogDraft,
        result.thumbnailConcept,
        Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm')
      ]]);
      processed++;
    } else {
      sheet.getRange(rowNum, 1).setValue('오류');
      sheet.getRange(rowNum, 5).setValue('오류 상세: ' + result.error);
      errors++;
    }
    Utilities.sleep(1200); // 무료 티어 속도 제한(RPM) 보호
  }

  ui.alert(`🎬 작업 완료!\n• 성공: ${processed}건\n• 오류: ${errors}건\n(무료 쿼터 보호를 위해 1회 최대 ${maxPerRun}건씩 처리됩니다.)`);
}

/**
 * 4. 현재 커서가 놓인 행 1건만 즉시 생성
 */
function xlunRunSelectedRow() {
  const ui = SpreadsheetApp.getUi();
  const apiKey = PropertiesService.getScriptProperties().getProperty('XLUN_GEMINI_KEY');
  if (!apiKey) {
    ui.alert('⚠️ 먼저 무료 Gemini API 키를 등록해 주세요.');
    return;
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(XLUN_SHEETS.STUDIO);
  const activeSheet = ss.getActiveSheet();
  if (!sheet || !activeSheet || activeSheet.getName() !== XLUN_SHEETS.STUDIO) {
    ui.alert('⚠️ [Content_Studio] 탭에서 생성할 행을 선택한 뒤 실행해 주세요.');
    return;
  }
  const range = activeSheet.getActiveRange();
  if (!range || range.getRow() < 2) {
    ui.alert('⚠️ 2행 이하의 데이터 행을 클릭한 뒤 실행해 주세요.');
    return;
  }
  const rowNum = range.getRow();
  const vals = sheet.getRange(rowNum, 1, 1, 4).getValues()[0];
  const topic = String(vals[1] || '').trim();
  if (!topic) {
    ui.alert('⚠️ B열(주제)이 비어 있습니다.');
    return;
  }
  sheet.getRange(rowNum, 1).setValue('생성 중...');
  SpreadsheetApp.flush();

  const result = xlunGenerateBundle_(apiKey, topic, String(vals[2] || '일반 독자'), String(vals[3] || '친절한 전문가 톤'));
  if (result.ok) {
    sheet.getRange(rowNum, 1).setValue('완료');
    sheet.getRange(rowNum, 5, 1, 5).setValues([[
      result.hooks, result.shortsScript, result.blogDraft, result.thumbnailConcept,
      Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm')
    ]]);
    ui.alert(`✅ ${rowNum}행 콘텐츠 4종 생성이 완료되었습니다!`);
  } else {
    sheet.getRange(rowNum, 1).setValue('오류');
    ui.alert('❌ 생성 실패: ' + result.error);
  }
}

/**
 * 내부 함수: Gemini API 호출 및 JSON 구조화 파싱
 */
function xlunGenerateBundle_(apiKey, topic, target, tone) {
  const prompt =
    '너는 1인 크리에이터와 마케터를 돕는 콘텐츠 자동화 전문가다.\n' +
    '아래 입력 조건에 맞춰 4가지 결과물을 반드시 순수 JSON 객체로만 출력하라 (코드블록 ``` 없이).\n\n' +
    `[주제] ${topic}\n` +
    `[타겟 독자] ${target}\n` +
    `[톤앤매너] ${tone}\n\n` +
    'JSON 키 스키마:\n' +
    '{\n' +
    '  "hooks": "3초 시선 고정 훅 문구 3가지 (번호 매김)",\n' +
    '  "shortsScript": "30초 숏폼 대본 (0~3초 훅 / 3~22초 핵심 3단계 / 22~30초 행동촉구)",\n' +
    '  "blogDraft": "네이버·티스토리 SEO 블로그 초안 (제목 1개 + 소제목 3개 + 본문 + 해시태그 5개)",\n' +
    '  "thumbnailConcept": "썸네일 메인 카피 2줄 + AI 이미지 생성 프롬프트 1개"\n' +
    '}';

  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.5,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json'
    }
  };

  const models = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  let lastErr = '응답 없음';

  for (let i = 0; i < models.length; i++) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${models[i]}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      if (res.getResponseCode() === 200) {
        const body = JSON.parse(res.getContentText());
        const parts = body?.candidates?.[0]?.content?.parts || [];
        const rawText = parts.filter(p => p && p.text && !p.thought).map(p => p.text).join('').trim();
        const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const parsed = JSON.parse(cleaned);
        const toText = function(v) {
          if (Array.isArray(v)) return v.map(function(x) { return typeof x === 'object' ? JSON.stringify(x) : String(x); }).join('\n');
          if (v && typeof v === 'object') return JSON.stringify(v, null, 2);
          return String(v || '');
        };
        return {
          ok: true,
          hooks: toText(parsed.hooks),
          shortsScript: toText(parsed.shortsScript),
          blogDraft: toText(parsed.blogDraft),
          thumbnailConcept: toText(parsed.thumbnailConcept),
        };
      }
      lastErr = `HTTP ${res.getResponseCode()}`;
    } catch (e) {
      lastErr = String(e);
    }
  }
  return { ok: false, error: lastErr };
}
