'use strict';
// HTTP 전 과정: 정적 파일 허용 목록, 파일 내려받기 경로 조작 차단, 세션·CSRF, 참가 → 팀 → 제출 → 순위 → 관리자
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer } = require('../server');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ctf-'));
const { server, db } = createServer({ dataDir: tmp, password: 'adm-test', log: () => {} });
db.config.start = new Date(Date.now() - 60000).toISOString();
db.config.end = new Date(Date.now() + 3600000).toISOString();
let base;
test.before(() => new Promise((r) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (method, p, body, headers) => {
    const r = await fetch(base + p, { method, headers: Object.assign({ cookie }, body !== undefined ? { 'content-type': 'application/json' } : {}, headers || {}), body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : await r.text() };
  };
}

test('정적 파일은 허용 목록만, 문제·데이터·소스 파일은 404', async () => {
  const c = client();
  assert.strictEqual((await c('GET', '/')).status, 200);
  const js = await c('GET', '/app.js');
  assert.match(js.headers.get('content-security-policy'), /script-src 'self'/);
  for (const p of ['/challenges/net.json', '/challenges/files/NET-1/fw_policy.csv', '/writeups/풀이.md', '/scripts/gen-challenges.js', '/data/db.json', '/server.js', '/%2e%2e/challenges/net.json']) {
    assert.strictEqual((await c('GET', p)).status, 404, p);
  }
});

test('참가 흐름과 관리자', async () => {
  const p = client();
  assert.strictEqual((await p('GET', '/api/challenges')).status, 401);
  const first = await p('POST', '/api/login', { studentId: '20260001' });
  assert.strictEqual(first.status, 400); assert.strictEqual(first.body.needNickname, true);
  assert.strictEqual((await p('POST', '/api/login', { studentId: '20260001', nickname: '다람쥐' })).status, 200);
  const noTeam = await p('GET', '/api/challenges');
  assert.strictEqual(noTeam.status, 409); assert.strictEqual(noTeam.body.needTeam, true);
  const team = await p('POST', '/api/team/create', { name: '패킷길잡이' });
  assert.strictEqual(team.status, 200);

  // 문제 목록·상세에 플래그 해시와 잠긴 힌트 내용이 없다
  const list = await p('GET', '/api/challenges');
  assert.strictEqual(list.body.units.length, 6);
  const detail = await p('GET', '/api/challenges/NET-1');
  const txt = JSON.stringify(list.body) + JSON.stringify(detail.body);
  assert.ok(!/"hash"|"flag"/.test(txt));
  assert.strictEqual(detail.body.hints[0].text, null);

  // 파일: 목록에 있는 것만, 경로 조작 불가
  const f = await p('GET', '/api/files/NET-1/fw_policy.csv');
  assert.strictEqual(f.status, 200);
  assert.match(f.headers.get('content-disposition'), /attachment/);
  assert.match(f.body, /R04,any,10\.10\.1\.0\/24/);
  for (const bad of ['/api/files/NET-1/..%2F..%2Fnet.json', '/api/files/NET-1/..%5C..%5Cnet.json', '/api/files/NET-1/secret.txt', '/api/files/NET-9/fw_policy.csv']) {
    assert.notStrictEqual((await p('GET', bad)).status, 200, bad);
  }

  // 제출
  const wrong = await p('POST', '/api/challenges/NET-1/submit', { flag: 'NCS{R04_R09}' });
  assert.deepStrictEqual([wrong.status, wrong.body.correct], [200, false]);
  const right = await p('POST', '/api/challenges/NET-1/submit', { flag: 'NCS{R04_R11}' });
  assert.deepStrictEqual([right.body.correct, right.body.first, right.body.value], [true, true, 300]);
  const hint = await p('POST', '/api/challenges/SOC-2/hints/h1', {});
  assert.ok(hint.body.hints[0].text);
  const sb = await p('GET', '/api/scoreboard');
  assert.strictEqual(sb.body.teams[0].score, 250);
  assert.strictEqual(sb.body.series[0].points.length, 3);

  // 참가자는 관리자 API 불가, CSRF 방어
  assert.strictEqual((await p('GET', '/api/admin/overview')).status, 403);
  assert.strictEqual((await p('POST', '/api/challenges/SYS-1/submit', { flag: 'x' }, { origin: 'http://evil.example' })).status, 403);
  const plain = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.strictEqual(plain.status, 415);

  // 관리자
  const a = client();
  assert.strictEqual((await a('POST', '/api/admin/login', { password: 'nope' })).status, 401);
  assert.strictEqual((await a('POST', '/api/admin/login', { password: 'adm-test' })).status, 200);
  const o = await a('GET', '/api/admin/overview');
  const net1 = o.body.challenges.find((x) => x.id === 'NET-1');
  assert.deepStrictEqual([net1.solves, net1.attempts, net1.wrong, net1.firstBlood.team], [1, 2, 1, '패킷길잡이']);
  const subs = await a('GET', '/api/admin/submissions');
  assert.strictEqual(subs.body[0].text, null, '정답 플래그는 저장하지 않는다');
  assert.strictEqual(subs.body[1].text, 'NCS{R04_R09}');
  assert.strictEqual((await a('PUT', '/api/admin/challenges/APP-2', { visible: false })).status, 200);
  assert.ok(!(await p('GET', '/api/challenges')).body.units.find((u) => u.id === 'app').challenges.some((c) => c.id === 'APP-2'));
  assert.strictEqual((await p('GET', '/api/files/APP-2/intercepted.txt')).status, 404, '숨긴 문제 파일도 막힌다');
  assert.ok((await a('GET', '/api/files/APP-2/intercepted.txt')).status === 200, '관리자는 내려받을 수 있다');
  const ncs = await a('GET', '/api/admin/ncs.csv');
  assert.match(ncs.body, /20260001,다람쥐,패킷길잡이/);
  const future = new Date(Date.now() + 3600000).toISOString();
  await a('PUT', '/api/admin/config', { start: future, end: new Date(Date.now() + 7200000).toISOString() });
  assert.strictEqual((await p('GET', '/api/challenges')).status, 403, '시작 전으로 바꾸면 문제가 닫힌다');
  assert.ok(fs.existsSync(path.join(tmp, 'db.json')));
});

test('로그인 시도 제한 (IP당 5분에 10회)', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 12; i++) last = await c('POST', '/api/admin/login', { password: 'x' + i });
  assert.strictEqual(last.status, 429);
});
