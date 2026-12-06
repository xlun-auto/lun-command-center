/**
 * ============================================================================
 * XLUN (@MasterXLUN) 매일 자동 유튜브 조회수 추적 · 저성과 진단 · SEO 개선 엔진
 * ============================================================================
 * - 채널: XLUN 엑스룬 (@MasterXLUN / UCmoPGCW5rizE-RWRJpnMLNQ)
 * - 비용: 0원 (YouTube Public RSS + GitHub Actions 무료 크론 + 무료 Gemini API)
 * - 동작:
 *   1) 매일 08:30 KST 실행 -> 최신 15개 영상 조회수 수집 및 history.json 누적
 *   2) 전일 대비 조회수 증감(Δviews) 계산 + 저성과/SEO 취약 영상 자동 선별
 *   3) 1순위 개선 타깃 영상에 대해 SEO 제목 3안·설명·태그·썸네일 수정안 생성
 *   4) daily_report.md 저장 + LUN 웹 대시보드(Command_Queue)에 일일 보고서 자동 기록
 * ============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';

const CHANNEL_ID = process.env.YT_CHANNEL_ID || 'UCmoPGCW5rizE-RWRJpnMLNQ';
const CHANNEL_HANDLE = '@MasterXLUN';
const BRIDGE_URL = process.env.LUN_BRIDGE_URL || '';
const SECRET_TOKEN = process.env.LUN_SECRET_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

const OUT_DIR = path.resolve('02_projects/youtube_growth');
const HISTORY_FILE = path.join(OUT_DIR, 'history.json');
const REPORT_FILE = path.join(OUT_DIR, 'daily_report.md');

function todayKst() {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function nowKstStr() {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return now.toISOString().replace('T', ' ').slice(0, 19) + ' KST';
}

function decodeXml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseRssEntries(xml) {
  const entries = [];
  const blocks = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  for (const block of blocks) {
    const id = (block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1] || '';
    const title = decodeXml((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
    const published = (block.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
    const views = Number((block.match(/<media:statistics[^>]*views="(\d+)"/) || [])[1] || 0);
    const desc = decodeXml((block.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1] || '');
    if (id) {
      entries.push({ id, title, published, views, descLen: desc.trim().length });
    }
  }
  return entries;
}

async function generateUpgradeSuggestion(target) {
  if (!GEMINI_API_KEY) {
    return '- *(GEMINI_API_KEY 미설정으로 자동 SEO 제안 생략)*';
  }
  const prompt = [
    `유튜브 채널 XLUN 엑스룬(${CHANNEL_HANDLE})의 저성과 영상 1건을 분석하고 즉시 교체할 SEO 업그레이드안을 한국어 마크다운으로 작성해줘.`,
    `- 영상 ID: ${target.id} (https://youtu.be/${target.id})`,
    `- 현재 제목: ${target.title}`,
    `- 현재 조회수: ${target.views}회 (전일 대비 +${target.delta}회)`,
    `- 설명란 글자 수: ${target.descLen}자`,
    '',
    '필수 출력 항목:',
    '1. 조회수 정체 원인 진단 (2줄)',
    '2. 클릭률(CTR)과 검색 유입을 동시에 잡는 새 제목 3안',
    '3. 썸네일 교체 카피 A/B 2안 (모바일 7글자 이내 핵심 문구)',
    '4. 핵심 검색 태그 10개'
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 1200 }
      })
    });
    if (!res.ok) return `- *(Gemini API HTTP ${res.status})*`;
    const json = await res.json();
    const parts = json?.candidates?.[0]?.content?.parts || [];
    return parts.filter((p) => p?.text && !p.thought).map((p) => p.text).join('\n').trim() || '- *(응답 없음)*';
  } catch (e) {
    return `- *(Gemini 호출 오류: ${e.message})*`;
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
  const res = await fetch(rssUrl);
  if (!res.ok) throw new Error(`YouTube RSS HTTP ${res.status}`);
  const xml = await res.text();
  const videos = parseRssEntries(xml);

  const dateKey = todayKst();
  let history = { channel_id: CHANNEL_ID, handle: CHANNEL_HANDLE, snapshots: {} };
  if (fs.existsSync(HISTORY_FILE)) {
    try { history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')); } catch {}
  }

  const prevDates = Object.keys(history.snapshots || {}).filter((d) => d < dateKey).sort();
  const prevSnap = prevDates.length > 0 ? history.snapshots[prevDates[prevDates.length - 1]] : {};

  const enriched = videos.map((v) => {
    const prevViews = typeof prevSnap[v.id] === 'number' ? prevSnap[v.id] : v.views;
    const delta = v.views - prevViews;
    const seoWeak = v.descLen < 80 || v.views < 100;
    return { ...v, prevViews, delta, seoWeak };
  });

  // 오늘 스냅샷 저장
  const todayMap = {};
  for (const v of enriched) todayMap[v.id] = v.views;
  history.snapshots[dateKey] = todayMap;
  history.last_updated = nowKstStr();
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');

  // 1순위 개선 타깃 선정 (최신 영상 중 조회수 가장 낮은 영상 우선)
  const sortedByPriority = [...enriched].sort((a, b) => a.views - b.views);
  const topTarget = sortedByPriority[0];
  const aiUpgrade = topTarget ? await generateUpgradeSuggestion(topTarget) : '';

  const totalViews = enriched.reduce((sum, v) => sum + v.views, 0);
  const totalDelta = enriched.reduce((sum, v) => sum + v.delta, 0);

  const rows = enriched.map((v, idx) => {
    const flag = v.views < 50 ? '🔴 긴급개선' : v.seoWeak ? '🟡 SEO보강' : '🟢 정상';
    const deltaStr = v.delta > 0 ? `+${v.delta}` : `${v.delta}`;
    return `| ${idx + 1} | [${v.title.replace(/\|/g, ' ')}](https://youtu.be/${v.id}) | ${v.published.slice(0, 10)} | **${v.views}** | ${deltaStr} | ${v.descLen}자 | ${flag} |`;
  });

  const report = [
    `# 📊 XLUN 유튜브(${CHANNEL_HANDLE}) 일일 조회수 추적 & 성장 관리 리포트`,
    '',
    `- **측정 시각:** ${nowKstStr()}`,
    `- **추적 영상 수:** 최신 ${enriched.length}개 | **합산 조회수:** ${totalViews.toLocaleString()}회 (전일 대비 **+${totalDelta}회**)`,
    `- **비교 기준일:** ${prevDates.length > 0 ? prevDates[prevDates.length - 1] : 'Day 0 베이스라인 최초 기록'}`,
    '',
    '## 1. 영상별 조회수 & SEO 건강도 현황',
    '| # | 영상 제목 | 업로드일 | 조회수 | 일일 증감 | 설명란 | 상태 |',
    '| :---: | :--- | :---: | :---: | :---: | :---: | :---: |',
    ...rows,
    '',
    '## 2. 오늘의 1순위 업그레이드 타깃 & 자동 개선안',
    topTarget ? `- **타깃 영상:** [${topTarget.title}](https://youtu.be/${topTarget.id}) (현재 **${topTarget.views}회**, 설명란 ${topTarget.descLen}자)` : '- 타깃 없음',
    '',
    aiUpgrade,
    ''
  ].join('\n');

  fs.writeFileSync(REPORT_FILE, report, 'utf8');
  console.log(`Saved ${REPORT_FILE} (${enriched.length} videos, total ${totalViews} views, delta +${totalDelta})`);

  // LUN 대시보드 자동 알림 (브릿지 설정 시)
  if (BRIDGE_URL && SECRET_TOKEN && process.env.POST_TO_DASHBOARD === 'true') {
    const brief = `[유튜브 일일 성장 리포트 · ${dateKey}] ${CHANNEL_HANDLE} 최신 ${enriched.length}개 영상 총 ${totalViews}회(전일 +${totalDelta}회). 1순위 개선 타깃: "${topTarget?.title}" (${topTarget?.views}회) -> GitHub daily_report.md 확인`;
    await fetch(BRIDGE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        action: 'command',
        token: SECRET_TOKEN,
        source: 'YT_DAILY_TRACKER',
        mode: 'CLOUD',
        command: brief
      })
    }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('YouTube Growth Tracker error:', err);
  process.exit(1);
});
