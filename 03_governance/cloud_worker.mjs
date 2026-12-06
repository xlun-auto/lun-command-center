/**
 * ============================================================================
 * LUN (룬) 2번 엔진 — 클라우드 보조 워커 (GitHub Actions + 무료 Gemini API)
 * ============================================================================
 * - 역할: 집 PC(1번 Antigravity 엔진)가 꺼져 있을 때(PENDING_LOCAL 상태가 2분 이상
 *   유지될 때) 24시간 클라우드에서 자동으로 대체 응답·실행합니다.
 * - 제한 기능 안내: 고해상도 이미지 생성, 실브라우저 QA, 3D/영상 렌더링 등
 *   집 PC 전용 작업이 들어오면 WAITING_HOME_PC 상태로 안내 메시지를 남겨
 *   집 PC가 켜지면 1번 엔진이 자동 이어받도록 합니다.
 * - 실행 가능 작업: 문서·보고서·블로그·쇼츠 대본·HTML 페이지 생성 및 GitHub Pages
 *   자동 배포까지 0원(무료 Gemini API + GitHub Actions 무료 쿼터)으로 완수합니다.
 * ============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';

const BRIDGE_URL = process.env.LUN_BRIDGE_URL || '';
const SECRET_TOKEN = process.env.LUN_SECRET_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GRACE_SECONDS = Number(process.env.HOME_PC_GRACE_SECONDS || 120); // 1번 집 PC 우선 대기 2분

if (!BRIDGE_URL || !SECRET_TOKEN || !GEMINI_API_KEY) {
  console.error('Missing required env vars: LUN_BRIDGE_URL, LUN_SECRET_TOKEN, GEMINI_API_KEY');
  process.exit(1);
}

// 2번 클라우드 보조 엔진에서 제한되는 집 PC 전용 기능 키워드
const HOME_PC_ONLY_KEYWORDS = [
  '이미지 생성', '고해상도 이미지', '목업', '썸네일 그림', '썸네일 이미지', '아트워크', '그림 그려',
  '브라우저', '스크린샷', '시각 qa', '렌더링 확인',
  '3d', '블렌더', 'blender', '영상 편집', '쇼츠 렌더', '동영상 제작', '로컬 pc', '로컬 파일'
];

function parseKstOrIso(str) {
  if (!str) return 0;
  const s = String(str).trim();
  // "2026-12-06 15:20:00" 형태는 KST(+09:00)로 파싱
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) {
    return Date.parse(s.replace(' ', 'T') + '+09:00');
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? 0 : t;
}

function needsHomePcOnly(text) {
  const lower = String(text || '').toLowerCase();
  return HOME_PC_ONLY_KEYWORDS.filter((kw) => lower.includes(kw));
}

async function callGemini(commandText, isHtmlRequest) {
  const systemPrompt = isHtmlRequest
    ? '너는 문경동 대표님(공식 호칭: 문대표님, 브랜드: XLUN)의 AI 오케스트레이터 룬(LUN) 클라우드 보조 엔진이다. 요청에 맞는 완전한 단일 HTML5 문서(다크 모노-골드 테마: #090A0D, #12141B, #D4AF37, #F5B841, 네온 금지)를 작성하라. 반드시 순수 HTML 코드만 출력하고 마크다운 코드블록(```)은 쓰지 마라.'
    : '너는 문경동 대표님(공식 호칭: 문대표님, 브랜드: XLUN)의 AI 오케스트레이터 룬(LUN) 클라우드 보조 엔진이다. 운영 헌법(CONST-LUN-OS-01: 추가 비용 0원, 외부 게시/결제 금지, 여가 보호)을 준수하여 요청하신 리서치·보고서·원고·기획안을 완성도 높은 한국어 마크다운 문서로 작성하라.';

  const models = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: commandText }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 4096 }
      })
    });
    if (res.ok) {
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p) => p?.text && !p.thought).map((p) => p.text).join('\n').trim();
      if (text) return text;
    } else {
      console.warn(`Gemini ${model} HTTP ${res.status}`);
    }
  }
  throw new Error('All Gemini models failed');
}

async function updateCommand(commandId, status, cloudResponse) {
  const res = await fetch(BRIDGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      action: 'update_command',
      token: SECRET_TOKEN,
      command_id: commandId,
      status,
      cloud_response: cloudResponse
    })
  });
  const txt = await res.text();
  console.log(`update_command [${commandId} -> ${status}]: ${txt.slice(0, 200)}`);
}

async function main() {
  const stateUrl = `${BRIDGE_URL}?action=pending&token=${encodeURIComponent(SECRET_TOKEN)}`;
  const res = await fetch(stateUrl);
  const data = await res.json();

  if (!data.ok || !Array.isArray(data.tasks) || data.tasks.length === 0) {
    console.log('No PENDING_LOCAL tasks found. Exiting cleanly.');
    return;
  }

  const nowMs = Date.now();
  const outDir = path.resolve('02_projects/cloud_outputs');
  fs.mkdirSync(outDir, { recursive: true });

  let createdFiles = 0;

  for (const task of data.tasks) {
    const cmdId = String(task.command_id || '');
    const cmdText = String(task.command || task.command_text || '').trim();
    if (!cmdText) continue;
    const createdMs = parseKstOrIso(task.created_at);
    const ageSec = createdMs ? Math.floor((nowMs - createdMs) / 1000) : 999;

    // 1번 집 PC 무인 감시기가 30초 안에 가져갈 수 있도록 2분 유예
    if (ageSec < GRACE_SECONDS) {
      console.log(`Skip [${cmdId}] (age ${ageSec}s < ${GRACE_SECONDS}s grace window for Home PC)`);
      continue;
    }

    const restrictedHits = needsHomePcOnly(cmdText);
    if (restrictedHits.length > 0) {
      const notice = [
        '### 🏠 [클라우드 보조 엔진(2번) 안내 — 집 PC 오프라인]',
        '',
        '현재 **집 PC(Antigravity 풀기능 1번 엔진)**가 꺼져 있어 **클라우드 보조 엔진(2번)**이 먼저 응답드립니다.',
        '',
        `- **감지된 집 PC 전용 요청:** \`${restrictedHits.join(', ')}\``,
        '- **안내:** 고해상도 이미지 생성, 실브라우저 시각 QA, 3D·영상 렌더링 등 고부하 로컬 작업은 클라우드 보조 엔진에서 제한됩니다.',
        '- **자동 이어받기 대기 중:** 본 명령은 **`WAITING_HOME_PC`** 상태로 안전하게 보관되었습니다. **집에 돌아가셔서 PC(Antigravity)를 켜시면 1번 무인 감시 엔진이 30초 안에 자동으로 이어받아 끝까지 완성**해 드립니다!',
        '',
        '> 💡 텍스트 기획안·블로그 원고·쇼츠 대본·정적 HTML 문서 작업은 지금 외출 중에도 클라우드 보조 엔진(2번)이 즉시 제작 및 GitHub 배포까지 처리할 수 있습니다.'
      ].join('\n');

      await updateCommand(cmdId, 'WAITING_HOME_PC', notice);
      continue;
    }

    // 클라우드 보조 엔진(2번)으로 문서/HTML 실물 파일 생성 + GitHub Pages 배포
    console.log(`Cloud Worker executing [${cmdId}]: ${cmdText.slice(0, 80)}`);
    await updateCommand(
      cmdId,
      'IN_PROGRESS',
      '☁️ [클라우드 보조 엔진(2번) 가동] 현재 집 PC가 오프라인이므로 GitHub Actions 클라우드 + 무료 Gemini API로 문서/웹 결과물을 생성 중입니다...'
    );

    const isHtml = /html|랜딩|웹페이지|페이지 제작/i.test(cmdText);
    const ext = isHtml ? 'html' : 'md';
    const fileName = `${cmdId}.${ext}`;
    const filePath = path.join(outDir, fileName);

    let generated = '';
    try {
      generated = await callGemini(cmdText, isHtml);
    } catch (err) {
      console.error(`Cloud Worker Gemini failed [${cmdId}]:`, err.message);
      await updateCommand(
        cmdId,
        'PENDING_LOCAL',
        '⏳ [클라우드 보조 엔진(2번)] 무료 Gemini API 일시 혼잡으로 집 PC(1번 엔진) 대기열로 안전 복구했습니다.'
      );
      continue;
    }
    fs.writeFileSync(filePath, generated, 'utf8');
    createdFiles++;

    const liveUrl = `https://xlun-auto.github.io/lun-command-center/02_projects/cloud_outputs/${fileName}`;
    const repoUrl = `https://github.com/xlun-auto/lun-command-center/blob/main/02_projects/cloud_outputs/${fileName}`;

    const summary = [
      '### ☁️ [클라우드 보조 엔진(2번) 완료 보고]',
      '',
      '> ℹ️ 현재 **집 PC(Antigravity 1번 엔진)가 오프라인** 상태여서 **24시간 클라우드 보조 엔진(2번 · 0원)**으로 처리했습니다. *(고해상도 이미지 생성·실브라우저 QA가 필요한 고도화 작업은 집에 가셔서 PC 가동 시 요청해 주세요.)*',
      '',
      `- **명령 ID:** \`${cmdId}\``,
      `- **저장 파일:** \`02_projects/cloud_outputs/${fileName}\``,
      isHtml ? `- **라이브 프리뷰:** ${liveUrl}` : `- **GitHub 문서 보기:** ${repoUrl}`,
      '',
      '---',
      '',
      generated.slice(0, 1200) + (generated.length > 1200 ? '\n\n...(전체 내용은 위 링크에서 확인하세요)' : '')
    ].join('\n');

    await updateCommand(cmdId, 'DONE', summary);
  }

  console.log(`Cloud Worker finished. Created files: ${createdFiles}`);
}

main().catch((err) => {
  console.error('Cloud Worker fatal error:', err);
  process.exit(1);
});
