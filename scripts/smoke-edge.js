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

const P = '20250103'; // 가상 팀 '패킷길잡이'
const checks = [
  ['?fresh=1#/login', ['학번 로그인', '데모 모드']],
  ['?as=20250103#/units', ['능력단위 선택', 'CTF']],
  [`?as=${P}#/ctf`, ['종합 점검 서버 v1', '우리 팀 인스턴스', 'ncs-assessment-server']],
  [`?as=${P}#/ctf/c/ncs-assessment`, ['플래그', '취약 버전 저장소', '제보서 쓰기']],
  [`?as=${P}#/ctf/reports`, ['우리 팀 제보함', 'R000']],
  [`?as=${P}#/ctf/reports/R0001`, ['재현 절차', '증거 화면', '제보서 품질', 'class="steps"']],
  [`?as=${P}#/ctf/board`, ['CTF 점수판', '공격(플래그)', '방어(수정)']],
  ['?as=prof#/ctf/admin', ['CTF 운영', '문제 등록', '다른 팀 플래그 제출']],
  ['?as=prof#/ctf/admin/deploy', ['CTF_FLAG=NCS{ncs-assessment_', 'PORT=4001']],
  ['?as=prof#/ctf/admin/reports', ['제보 판정', '검토 중']],
  ['?as=prof#/ctf/admin/c/ncs-assessment', ['비공개 정답 설명서', '취약 버전 저장소 주소']],
  ['?as=prof#/prof', ['서술형 채점 대기']]
];
let fail = 0;
for (const [q, want] of checks) {
  const html = dom(page + q);
  const miss = want.filter((w) => w && !html.includes(w));
  console.log(`${miss.length ? '✘' : '✔'} ${q}${miss.length ? '  누락: ' + miss.join(', ') : ''}`);
  if (miss.length) fail++;
}
// 참가자 CTF 화면에 비공개 설명서·플래그가 보이면 안 된다
const pv = (dom(page + `?as=${P}#/ctf/c/ncs-assessment`).split('<main')[1] || '').split('</main>')[0];
if (/비공개 정답 설명서|CTF_FLAG=/.test(pv)) { console.log('✘ 참가자 화면에 비공개 정보'); fail++; } else console.log('✔ 참가자 화면에 비공개 정보 없음');

// 서버 모드: 별도 프로세스로 띄우고 CSP 아래에서 화면이 뜨는지 확인
const { spawn } = require('child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ncs-smoke-'));
const port = 3900 + Math.floor(Math.random() * 90);
const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: tmp, PROF_PASSWORD: 'x' }) });
srv.stdout.on('data', (d) => {
  if (!String(d).includes('종합 점검 서버')) return;
  try {
    const html = dom(`http://127.0.0.1:${port}/`);
    const ok = html.includes('학번 로그인') && !html.includes('데모 모드');
    console.log(`${ok ? '✔' : '✘'} 서버 모드 로그인 화면 (CSP 적용)`);
    if (!ok) fail++;
  } finally { srv.kill(); }
  if (process.argv.includes('--shots')) {
    shot(page + `?fresh=1&as=${P}#/ctf/board`, 'screenshot.png', 1280, 900);
    shot(page + `?as=${P}#/ctf/c/ncs-assessment`, 'challenge.png', 1100, 1150);
    shot(page + `?as=${P}#/ctf/reports/R0001`, 'report.png', 1100, 1500);
    shot(page + '?as=prof#/ctf/admin', 'admin.png', 1280, 1100);
    shot(page + '?as=prof#/ctf/admin/deploy', 'deploy.png', 1280, 900);
    console.log('스크린샷: docs/screenshot.png, challenge.png, report.png, admin.png, deploy.png');
  }
  setTimeout(() => {
    try { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* 잠긴 파일 무시 */ }
    process.exit(fail ? 1 : 0);
  }, 500);
});
