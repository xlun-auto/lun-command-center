#!/usr/bin/env python3
"""
LUN (룬) v1.1 로컬 PC 동기화 스크립트 (Sync-In / Sync-Out)
========================================================================
소속 부서: 03_governance | 헌법 근거: CONST-LUN-OS-01 제9조, 제11조
외부 패키지 의존성: 없음 (Python 3 표준 라이브러리 전용 · 추가 비용 0원)

[사용 방법]
1. 환경변수 설정 (절대 GitHub에 커밋하지 말 것 — 로컬 `.env.local` 사용 가능):
   - LUN_BRIDGE_URL   : Google Apps Script 배포 웹앱 URL
   - LUN_SECRET_TOKEN : Apps Script 스크립트 속성에 등록한 비밀 토큰

2. 집 PC를 켰을 때 (Sync-In — 원격 PENDING_LOCAL 작업 수신):
   python 03_governance/sync_local_pc.py --in

3. 집 PC를 끄기 전 (Sync-Out — 최신 상태 시트 반영 + 선택적 GitHub Push):
   python 03_governance/sync_local_pc.py --out
   python 03_governance/sync_local_pc.py --out --push

4. 연결 전 안전 테스트 (Dry Run):
   python 03_governance/sync_local_pc.py --in --dry-run
   python 03_governance/sync_local_pc.py --out --dry-run
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
STATE_FILE = ROOT_DIR / "dashboard" / "lun_state.json"
ASSET_FILE = ROOT_DIR / "01_resources" / "asset_index.json"
REMOTE_QUEUE_DIR = ROOT_DIR / "02_projects" / "remote_queue"
ENV_LOCAL_FILE = ROOT_DIR / ".env.local"

# 제11조: GitHub 대용량 바이너리 커밋 금지 안전장치 (5MB 초과 파일 차단)
MAX_GIT_FILE_BYTES = 5 * 1024 * 1024
FORBIDDEN_BINARY_EXTS = {
    ".blend", ".blend1", ".fbx", ".obj", ".glb", ".gltf", ".mp4", ".mov", ".avi",
    ".mkv", ".psd", ".ai", ".zip", ".rar", ".7z", ".wav"
}


def now_kst_iso() -> str:
    kst = datetime.timezone(datetime.timedelta(hours=9))
    return datetime.datetime.now(kst).isoformat(timespec="seconds")


def load_local_env() -> dict[str, str]:
    """환경변수 우선, 없으면 gitignored `.env.local`에서 키=값 로드."""
    env = {
        "LUN_BRIDGE_URL": os.environ.get("LUN_BRIDGE_URL", "").strip(),
        "LUN_SECRET_TOKEN": os.environ.get("LUN_SECRET_TOKEN", "").strip(),
    }
    if ENV_LOCAL_FILE.exists():
        for line in ENV_LOCAL_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k in env and not env[k]:
                env[k] = v
    return env


def http_get_json(url: str, timeout: int = 20) -> dict:
    req = urllib.request.Request(url, method="GET", headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def http_post_json(url: str, payload: dict, timeout: int = 25) -> dict:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={"Content-Type": "application/json; charset=utf-8", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def safe_filename(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", text)[:64] or "task"


def sync_in(dry_run: bool = False) -> int:
    """구글 시트 Command_Queue에서 PENDING_LOCAL 작업을 조회해 02_projects/remote_queue/에 생성."""
    print(f"[LUN Sync-In] 시작 ({now_kst_iso()})")
    env = load_local_env()

    if dry_run:
        sample_tasks = [
            {
                "command_id": "CMD-DRYRUN-001",
                "created_at": now_kst_iso(),
                "source": "DRY_RUN",
                "command": "[테스트] XLUN 숏폼 썸네일 3D 렌더링 및 드라이브 업로드",
                "execution_mode": "LOCAL_PC",
                "status": "PENDING_LOCAL",
            }
        ]
        print("[LUN Sync-In] --dry-run 모드: 실제 네트워크 호출 없이 샘플 대기 작업 1건 시뮬레이션")
        print(json.dumps(sample_tasks, ensure_ascii=False, indent=2))
        return 0

    if not env["LUN_BRIDGE_URL"] or not env["LUN_SECRET_TOKEN"]:
        print(
            "[ERROR] LUN_BRIDGE_URL 또는 LUN_SECRET_TOKEN 이 설정되지 않았습니다.\n"
            "환경변수 또는 프로젝트 루트의 `.env.local` 파일에 설정 후 다시 실행해 주십시오.",
            file=sys.stderr,
        )
        return 1

    query = urllib.parse.urlencode({"action": "pending", "token": env["LUN_SECRET_TOKEN"]})
    sep = "&" if "?" in env["LUN_BRIDGE_URL"] else "?"
    url = f"{env['LUN_BRIDGE_URL']}{sep}{query}"

    try:
        res = http_get_json(url)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"[ERROR] Apps Script 브릿지 통신 실패: {exc}", file=sys.stderr)
        return 1

    if not res.get("ok"):
        print(f"[ERROR] 브릿지 거부: {res.get('error', '알 수 없는 오류')}", file=sys.stderr)
        return 1

    tasks = res.get("tasks", [])
    REMOTE_QUEUE_DIR.mkdir(parents=True, exist_ok=True)

    created = 0
    for task in tasks:
        cid = str(task.get("command_id", "CMD-UNKNOWN"))
        target = REMOTE_QUEUE_DIR / f"{safe_filename(cid)}.md"
        if target.exists():
            continue
        content = (
            f"# 원격 로컬 대기 작업 — {cid}\n\n"
            f"- **수신 시각:** {now_kst_iso()}\n"
            f"- **생성 시각:** {task.get('created_at', '-')}\n"
            f"- **출처:** {task.get('source', 'REMOTE_WEB')}\n"
            f"- **실행 분류:** `{task.get('execution_mode', 'LOCAL_PC')}`\n"
            f"- **상태:** `{task.get('status', 'PENDING_LOCAL')}`\n\n"
            f"## 문대표님 원격 지시 내용\n"
            f"{task.get('command', '')}\n\n"
            f"## 완료 후 체크 (제11조)\n"
            f"- [ ] 대용량 파일(3D/영상)은 구글 드라이브에 업로드하고 링크만 기록했는가?\n"
            f"- [ ] 완료 후 `python 03_governance/sync_local_pc.py --out --completed {cid}` 실행\n"
        )
        target.write_text(content, encoding="utf-8")
        created += 1

    print(f"[LUN Sync-In] 완료: 원격 대기 작업 {len(tasks)}건 조회, 신규 파일 {created}건 생성 ({REMOTE_QUEUE_DIR})")
    return 0


def check_git_binary_guard() -> list[str]:
    """제11조 준수: GitHub에 커밋될 대상 중 대용량·바이너리 파일이 있는지 사전 검사 (.gitignore 제외)."""
    violations: list[str] = []
    candidate_paths: list[Path] = []

    if (ROOT_DIR / ".git").exists():
        proc = subprocess.run(
            ["git", "-C", str(ROOT_DIR), "ls-files", "--cached", "--others", "--exclude-standard"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            for rel in proc.stdout.splitlines():
                p = ROOT_DIR / rel.strip()
                if p.is_file():
                    candidate_paths.append(p)
    else:
        for p in ROOT_DIR.rglob("*"):
            if p.is_file() and ".git" not in p.parts:
                candidate_paths.append(p)

    for path in candidate_paths:
        rel = path.relative_to(ROOT_DIR).as_posix()
        if path.suffix.lower() in FORBIDDEN_BINARY_EXTS or path.stat().st_size > MAX_GIT_FILE_BYTES:
            violations.append(f"{rel} ({path.stat().st_size / (1024 * 1024):.2f} MB)")
    return violations


def sync_out(completed_ids: list[str], push_git: bool = False, dry_run: bool = False) -> int:
    """최신 lun_state.json 및 자산 목록을 구글 시트에 반영하고, 선택 시 GitHub Push 수행."""
    print(f"[LUN Sync-Out] 시작 ({now_kst_iso()})")

    if not STATE_FILE.exists():
        print(f"[ERROR] 상태 파일을 찾을 수 없습니다: {STATE_FILE}", file=sys.stderr)
        return 1

    state_data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
    if "system" in state_data:
        state_data["system"]["last_updated"] = now_kst_iso()

    assets_payload = []
    if ASSET_FILE.exists():
        asset_doc = json.loads(ASSET_FILE.read_text(encoding="utf-8"))
        for group in ("reuse_first_assets", "xlun_monetization_assets"):
            for item in asset_doc.get(group, []):
                assets_payload.append(item)

    violations = check_git_binary_guard()
    if violations:
        print(
            "[BLOCKED - 제11조 위반 차단] GitHub 커밋 금지 대상(대용량/바이너리) 감지:\n  - "
            + "\n  - ".join(violations)
            + "\n해당 파일은 구글 드라이브로 이동 후 링크만 기록해 주십시오.",
            file=sys.stderr,
        )
        return 2

    if dry_run:
        print(f"[LUN Sync-Out] --dry-run OK: lun_state.json 로드 성공, 자산 {len(assets_payload)}건, 완료 마킹 {completed_ids}, 바이너리 위반 0건")
        return 0

    env = load_local_env()
    if not env["LUN_BRIDGE_URL"] or not env["LUN_SECRET_TOKEN"]:
        print(
            "[ERROR] LUN_BRIDGE_URL 또는 LUN_SECRET_TOKEN 이 설정되지 않았습니다.\n"
            "환경변수 또는 `.env.local`에 설정해 주십시오.",
            file=sys.stderr,
        )
        return 1

    # 로컬 상태 파일 타임스탬프 갱신 저장
    STATE_FILE.write_text(json.dumps(state_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    payload = {
        "action": "sync_out",
        "token": env["LUN_SECRET_TOKEN"],
        "lun_state": state_data,
        "assets": assets_payload,
        "completed_command_ids": completed_ids,
    }

    try:
        res = http_post_json(env["LUN_BRIDGE_URL"], payload)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"[ERROR] Apps Script Sync-Out 통신 실패: {exc}", file=sys.stderr)
        return 1

    if not res.get("ok"):
        print(f"[ERROR] 브릿지 Sync-Out 거부: {res.get('error', '알 수 없는 오류')}", file=sys.stderr)
        return 1

    print(f"[LUN Sync-Out] 구글 시트 반영 완료: {res.get('message', 'OK')}")

    if push_git:
        if not (ROOT_DIR / ".git").exists():
            print("[WARN] 아직 Git 저장소가 초기화되지 않아 GitHub Push를 건너뛰었습니다.")
            return 0
        try:
            subprocess.run(["git", "-C", str(ROOT_DIR), "add", "-A"], check=True)
            diff_check = subprocess.run(["git", "-C", str(ROOT_DIR), "diff", "--cached", "--quiet"])
            if diff_check.returncode == 0:
                print("[LUN Sync-Out] Git 변경사항 없음 (Push 생략)")
            else:
                msg = f"chore(lun): sync-out state {now_kst_iso()}"
                subprocess.run(["git", "-C", str(ROOT_DIR), "commit", "-m", msg], check=True)
                subprocess.run(["git", "-C", str(ROOT_DIR), "push"], check=True)
                print("[LUN Sync-Out] GitHub Push 완료 (GitHub Pages 자동 반영)")
        except subprocess.CalledProcessError as exc:
            print(f"[ERROR] Git Push 실패: {exc}", file=sys.stderr)
            return 1

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="LUN v1.1 로컬 PC Sync-In / Sync-Out 동기화 도구")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--in", dest="do_in", action="store_true", help="집 PC 가동 시 원격 PENDING_LOCAL 작업 수신")
    group.add_argument("--out", dest="do_out", action="store_true", help="집 PC 종료 전 상태·자산 시트 반영")
    parser.add_argument("--completed", nargs="*", default=[], help="Sync-Out 시 DONE 처리할 Command_ID 목록")
    parser.add_argument("--push", action="store_true", help="Sync-Out 후 GitHub Push 실행 (문대표님 승인 하에 사용)")
    parser.add_argument("--dry-run", action="store_true", help="네트워크·Git 변경 없이 안전 사전 점검")

    args = parser.parse_args()
    if args.do_in:
        return sync_in(dry_run=args.dry_run)
    return sync_out(completed_ids=args.completed, push_git=args.push, dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
