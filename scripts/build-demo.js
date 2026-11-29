// GitHub Pages용 데모(index.html): 화면 + 대회 로직 + 문제(플래그는 해시) + 증거 파일을 한 파일로 묶는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { loadBank } = require('../lib/bank');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const bank = loadBank(ROOT);
if (bank.errors.length) { console.error(bank.errors.join('\n')); process.exit(1); }
const files = {};
for (const u of bank.units) for (const c of u.challenges) { files[c.id] = {}; for (const f of c.files) files[c.id][f] = bank.readFile(c.id, f); }
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1');

let html = read('public/index.html');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<meta name="description" content="NCS 능력단위별 CTF 대회 플랫폼 데모: 팀 참가, 동적 점수, 힌트, 순위 동결, NCS 성취 보고서">\n<style>\n${read('public/style.css')}</style>`);
const scripts = [
  `window.DEMO = true;\nwindow.DEMO_BANK = ${JSON.stringify({ units: bank.units, book: bank.book, files })};`,
  read('lib/sha256.js'), read('lib/flag.js'), read('lib/core.js'), read('lib/api.js'), read('lib/seed.js'), read('demo/shim.js'), read('public/app.js')
];
html = html.replace('<script src="app.js"></script>', () => scripts.map((s) => `<script>\n${safe(s)}\n</script>`).join('\n'));
html = html.replace('<title>NCS CTF</title>', '<title>NCS CTF (데모)</title>');
fs.writeFileSync(path.join(ROOT, 'index.html'), html);
console.log(`index.html 생성: ${(html.length / 1024).toFixed(0)} KB, 문제 ${Object.keys(files).length}개`);
