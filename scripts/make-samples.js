// samples/: 가상 대회(8팀) 결과로 순위표·NCS 성취 CSV 예시를 만든다.
'use strict';
const fs = require('fs');
const path = require('path');
const { createCore, emptyDb } = require('../lib/core');
const { loadBank } = require('../lib/bank');
const { seed } = require('../lib/seed');

const ROOT = path.join(__dirname, '..');
const now = Date.parse('2026-12-03T13:00:00+09:00'), start = now - 3 * 3600000;
const core = createCore(loadBank(ROOT), { now: () => now });
const db = emptyDb({ title: 'NCS CTF 2026', start: new Date(start).toISOString(), end: new Date(now).toISOString() });
seed(core, db, { start, now });
const sb = core.scoreboard(db, true);
const o = core.overview(db);
const kst = (t) => new Date(t + 9 * 3600000).toISOString().slice(11, 19);
const L = ['# 순위표 예시 (가상 8팀, 3시간 대회)', '', '| 순위 | 팀 | 인원 | 해결 | 점수 | 마지막 해결(KST) |', '|---|---|---|---|---|---|'];
for (const t of sb.teams) L.push(`| ${t.rank} | ${t.name} | ${t.members} | ${t.solved} | ${t.score} | ${t.lastAt ? kst(t.lastAt) : '-'} |`);
L.push('', '## 문제별', '', '| 문제 | 능력단위 | 해결 팀 | 현재 점수 | 제출/오답 | 힌트 | 퍼스트 블러드 |', '|---|---|---|---|---|---|---|');
for (const c of o.challenges) L.push(`| ${c.id} ${c.title} | ${c.unit} | ${c.solves} | ${c.value} | ${c.attempts}/${c.wrong} | ${c.unlocks} | ${c.firstBlood ? c.firstBlood.team : '-'} |`);
L.push('', '## 여러 팀이 낸 같은 오답 (상위 5)', '', '| 문제 | 오답 | 팀 수 |', '|---|---|---|');
for (const w of o.sharedWrong.slice(0, 5)) L.push(`| ${w.cid} | \`${w.text}\` | ${w.teams.length} |`);
fs.writeFileSync(path.join(ROOT, 'samples', '순위표_예시.md'), L.join('\n') + '\n');
fs.writeFileSync(path.join(ROOT, 'samples', 'NCS_성취_예시.csv'), core.ncsCsv(db));
console.log('samples/ 2개 생성');
