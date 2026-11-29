// GitHub Pages용 데모(index.html): 13장 종합 점검 + 14장 CTF 화면과 로직을 한 파일로 묶는다.
// 실제 운영(server.js)에서 문항 정답·비공개 정답 설명서·플래그 비밀값은 서버만 읽는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { loadBank } = require('../lib/assessment/bank');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const bank = loadBank(ROOT);
if (bank.errors.length) { console.error(bank.errors.join('\n')); process.exit(1); }
const challenges = fs.readdirSync(path.join(ROOT, 'challenges')).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(read('challenges/' + f)));
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1');

let html = read('public/index.html');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<meta name="description" content="13장 종합 점검 서버를 이어 쓴 CTF: 팀별 동적 플래그, 결함 제보함, 수정·재확인, 공격·보고·방어 점수">\n<style>\n${read('public/style.css')}</style>`);
const data = { units: bank.units, book: bank.book, challenges, evidenceSample: fs.readFileSync(path.join(ROOT, 'demo', 'evidence-sample.png')).toString('base64') };
const scripts = [
  `window.DEMO = true;\nwindow.DEMO_BANK = ${JSON.stringify(data)};`,
  read('lib/sha256.js'), read('lib/assessment/grader.js'), read('lib/assessment/core.js'), read('lib/assessment/api.js'), read('lib/assessment/seed.js'),
  read('lib/ctf/core.js'), read('lib/ctf/api.js'), read('lib/ctf/seed.js'), read('demo/shim.js'), read('public/ctf.js'), read('public/app.js')
];
html = html.replace('<script src="ctf.js"></script>\n<script src="app.js"></script>', () => scripts.map((s) => `<script>\n${safe(s)}\n</script>`).join('\n'));
html = html.replace(/<title>([^<]*)<\/title>/, '<title>$1 (데모)</title>');
fs.writeFileSync(path.join(ROOT, 'index.html'), html);
console.log(`index.html 생성: ${(html.length / 1024).toFixed(0)} KB`);
