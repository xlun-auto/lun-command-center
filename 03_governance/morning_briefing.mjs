/**
 * ============================================================================
 * LUN (룬) 야간 자가 점검 & 매일 07:00 KST 모닝 브리핑 워커 (0원 · 0크레딧)
 * ============================================================================
 * - 집 PC가 꺼져 있어도 GitHub Actions 클라우드에서 매일 07:00 KST 자동 실행:
 *   1) 대시보드 · 스타터킷 랜딩 · 소개카드 HTTP 200 헬스체크
 *   2) Apps Script 브릿지 ping 응답속도 체크
 *   3) @MasterXLUN 유튜브 최신 조회수 요약 로드
 *   4) 02_projects/morning_briefing.json 저장 (대시보드 모닝 카드 자동 연동)
 * ============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';

const BRIDGE_URL = process.env.LUN_BRIDGE_URL || '';
const SECRET_TOKEN = process.env.LUN_SECRET_TOKEN || '';

const TARGETS = [
  { name: 'LUN 대시보드', url: 'https://xlun-auto.github.io/lun-command-center/dashboard/' },
  { name: '스타터킷 랜딩', url: 'https://xlun-auto.github.io/lun-command-center/02_projects/mission_01/pro_pack/xlun_product_01.html' },
  { name: 'XLUN 소개카드', url: 'https://xlun-auto.github.io/lun-command-center/02_projects/xlun_intro_card/' }
];

function nowKst() {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return {
    date: d.toISOString().slice(0, 10),
    time: d.toISOString().replace('T', ' ').slice(0, 19) + ' KST'
  };
}

async function checkUrl(url) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return { ok: res.ok, status: res.status, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, error: e.message };
  }
}

async function main() {
  const kst = nowKst();
  const checks = [];
  for (const t of TARGETS) {
    const r = await checkUrl(t.url);
    checks.push({ name: t.name, ...r });
  }

  let bridge = { ok: false, ms: 0, note: '미설정' };
  if (BRIDGE_URL && SECRET_TOKEN) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${BRIDGE_URL}?action=ping&token=${encodeURIComponent(SECRET_TOKEN)}`);
      const json = await res.json();
      bridge = { ok: Boolean(json && json.ok), ms: Date.now() - t0, note: json?.service || 'OK' };
    } catch (e) {
      bridge = { ok: false, ms: Date.now() - t0, note: e.message };
    }
  }

  let yt = { totalViews: 0, showreelViews: 0, date: '' };
  const histPath = path.resolve('02_projects/youtube_growth/history.json');
  if (fs.existsSync(histPath)) {
    try {
      const h = JSON.parse(fs.readFileSync(histPath, 'utf8'));
      const dates = Object.keys(h.snapshots || {}).sort();
      if (dates.length > 0) {
        const lastDate = dates[dates.length - 1];
        const snap = h.snapshots[lastDate] || {};
        yt = {
          totalViews: Object.values(snap).reduce((s, v) => s + Number(v || 0), 0),
          showreelViews: Number(snap['SsjwJhR5JTc'] || 0),
          date: lastDate
        };
      }
    } catch {}
  }

  const allOk = checks.every((c) => c.ok) && bridge.ok;
  const briefing = {
    updated_at: kst.time,
    date: kst.date,
    overall_health: allOk ? 'ALL_GREEN' : 'CHECK_NEEDED',
    checks,
    bridge,
    youtube: yt,
    today_focus: '1호 쇼릴(SsjwJhR5JTc) 조회수 반등 확인 및 Mission #01 크몽 출시 검토'
  };

  const outPath = path.resolve('02_projects/morning_briefing.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(briefing, null, 2), 'utf8');
  console.log('Saved morning_briefing.json:', JSON.stringify({ overall: briefing.overall_health, bridgeMs: bridge.ms, yt }));
}

main().catch((err) => {
  console.error('Morning briefing error:', err);
  process.exit(1);
});
