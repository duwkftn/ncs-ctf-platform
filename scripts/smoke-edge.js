// 헤드리스 Edge로 데모(index.html)와 서버 화면을 열어 렌더링을 확인하고 스크린샷을 남긴다.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
execFileSync(process.execPath, [path.join(__dirname, 'build-demo.js')], { stdio: 'inherit' });
const page = pathToFileURL(path.join(ROOT, 'index.html')).href;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-'));
const base = ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`, '--virtual-time-budget=6000'];

function dom(url) { return execFileSync(EDGE, [...base, '--dump-dom', url], { encoding: 'utf8', maxBuffer: 32 << 20 }); }
function shot(url, file, w, h) { execFileSync(EDGE, [...base, `--window-size=${w},${h}`, `--screenshot=${path.join(ROOT, 'docs', file)}`, url], { stdio: 'ignore' }); }

const P = '20250301'; // 가상 팀 '패킷길잡이' 팀원
const checks = [
  ['?fresh=1#/login', ['NCS CTF 참가', '데모 모드']],
  [`?as=${P}#/challenges`, ['시스템 보안 운영', '패킷 길찾기', '진행 중', 'class="chal']],
  [`?as=${P}#/c/NET-1`, ['fw_policy.csv', '플래그 제출', '힌트', '실습 도구 열기']],
  [`?as=${P}#/scoreboard`, ['순위표', '<svg', '패킷길잡이']],
  [`?as=${P}#/team`, ['능력단위별 해결', '참가 코드']],
  ['?as=admin#/admin/overview', ['문제별 현황', '같은 오답', '대회 설정']],
  ['?as=admin#/admin/subs', ['제출 기록', '오답']],
  ['?as=admin#/admin/ncs', ['NCS 능력단위 성취', 'class="ach"']]
];
let fail = 0;
for (const [q, want] of checks) {
  const html = dom(page + q);
  const miss = want.filter((w) => !html.includes(w));
  console.log(`${miss.length ? '✘' : '✔'} ${q}${miss.length ? '  누락: ' + miss.join(', ') : ''}`);
  if (miss.length) fail++;
}
// 서버 모드: 별도 프로세스로 띄우고 CSP 아래에서 화면이 뜨는지 확인
const { spawn } = require('child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ncs-smoke-'));
const port = 3900 + Math.floor(Math.random() * 90);
const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: tmp, ADMIN_PASSWORD: 'x' }) });
srv.stdout.on('data', (d) => {
  if (!String(d).includes('NCS CTF 서버')) return;
  try {
    const html = dom(`http://127.0.0.1:${port}/`);
    const ok = html.includes('NCS CTF 참가') && !html.includes('데모 모드');
    console.log(`${ok ? '✔' : '✘'} 서버 모드 로그인 화면 (CSP 적용)`);
    if (!ok) fail++;
  } finally { srv.kill(); }
  if (process.argv.includes('--shots')) {
    shot(page + `?fresh=1&as=${P}#/scoreboard`, 'screenshot.png', 1280, 1250);
    shot(page + `?as=${P}#/challenges`, 'challenges.png', 1280, 1100);
    shot(page + `?as=20250345#/c/SOC-2`, 'challenge.png', 1100, 1250);
    shot(page + '?as=admin#/admin/overview', 'admin.png', 1280, 1500);
    shot(page + '?as=admin#/admin/ncs', 'ncs.png', 1280, 1100);
    console.log('스크린샷: docs/screenshot.png, challenges.png, challenge.png, admin.png, ncs.png');
  }
  setTimeout(() => {
    try { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* 잠긴 파일 무시 */ }
    process.exit(fail ? 1 : 0);
  }, 500);
});
