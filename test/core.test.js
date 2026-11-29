'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { createCore, emptyDb, value } = require('../lib/core');
const { loadBank } = require('../lib/bank');
const { DEFS } = require('../scripts/gen-challenges');

const bank = loadBank(path.join(__dirname, '..'));
const FLAG = Object.fromEntries(DEFS.map((d) => [d.id, d.flag]));
FLAG['APP-1'] = 'NCS{CWE-89_L17}';
const H = 3600000;
const T0 = Date.parse('2026-12-03T10:00:00+09:00');

function setup(extra) {
  const clock = { t: T0 + H };
  const core = createCore(bank, { now: () => clock.t });
  const db = emptyDb(Object.assign({ start: new Date(T0).toISOString(), end: new Date(T0 + 4 * H).toISOString() }, extra || {}));
  return { core, db, clock };
}
const player = (core, db, sid, nick, team) => { core.login(db, sid, nick); return team ? core.createTeam(db, sid, team) : core.me(db, sid); };

test('동적 점수: 첫 해결까지 초기 점수, decay+1번째부터 최소 점수, 단조 감소', () => {
  const c = { points: { initial: 500, minimum: 100, decay: 10 } };
  assert.strictEqual(value(c, 0), 500);
  assert.strictEqual(value(c, 1), 500);
  assert.strictEqual(value(c, 2), 496);
  assert.strictEqual(value(c, 6), 400);
  assert.strictEqual(value(c, 11), 100);
  assert.strictEqual(value(c, 50), 100);
  for (let n = 1; n < 30; n++) assert.ok(value(c, n + 1) <= value(c, n));
});

test('로그인·팀: 닉네임 필요, 중복 금지, 참가 코드, 정원', () => {
  const { core, db } = setup({ teamMax: 2 });
  assert.throws(() => core.login(db, '20260001'), (e) => e.status === 400 && e.extra.needNickname);
  player(core, db, '20260001', '다람쥐');
  assert.throws(() => core.login(db, '20260002', '다람쥐'), /이미 쓰는 닉네임/);
  const t = core.createTeam(db, '20260001', '패킷길잡이').team;
  assert.match(t.code, /^[A-Z2-9]{6}$/);
  player(core, db, '20260002', '수달');
  assert.throws(() => core.joinTeam(db, '20260002', 'ZZZZZZ'), /참가 코드/);
  core.joinTeam(db, '20260002', t.code.toLowerCase());
  player(core, db, '20260003', '여우');
  assert.throws(() => core.joinTeam(db, '20260003', t.code), /정원/);
  assert.throws(() => core.createTeam(db, '20260003', '패킷길잡이'), /이미 있는 팀/);
});

test('시작 전에는 문제를 볼 수 없고, 종료 후에는 제출할 수 없다', () => {
  const { core, db, clock } = setup();
  player(core, db, '20260001', '다람쥐', 'A팀');
  clock.t = T0 - 1000;
  assert.throws(() => core.listChallenges(db, '20260001'), /시작 전/);
  assert.ok(core.listChallenges(db, null, true).units.length, '관리자는 시작 전에도 본다');
  clock.t = T0 + 5 * H;
  assert.ok(core.listChallenges(db, '20260001').units.length);
  assert.throws(() => core.submit(db, '20260001', 'SYS-1', FLAG['SYS-1']), /끝났습니다/);
});

test('제출: 정답·오답·중복, 팀 공유, 퍼스트 블러드, 점수 하락', () => {
  const { core, db } = setup();
  player(core, db, '20260001', '다람쥐', 'A팀');
  player(core, db, '20260002', '수달', 'B팀');
  assert.strictEqual(core.submit(db, '20260001', 'NET-1', 'NCS{R04_R09}').correct, false);
  const r = core.submit(db, '20260001', 'NET-1', FLAG['NET-1']);
  assert.deepStrictEqual([r.correct, r.first, r.value], [true, true, 300]);
  assert.strictEqual(core.submit(db, '20260001', 'NET-1', 'anything').already, true);
  const r2 = core.submit(db, '20260002', 'NET-1', FLAG['NET-1']);
  assert.strictEqual(r2.first, false);
  assert.strictEqual(r2.value, 299, '두 번째 해결 후 점수 하락');
  const sb = core.scoreboard(db, false);
  assert.deepStrictEqual(sb.teams.map((t) => [t.name, t.score]), [['A팀', 299], ['B팀', 299]], '먼저 푼 팀이 동점에서 위');
  assert.strictEqual(core.getChallenge(db, '20260001', 'NET-1').firstBlood.team, 'A팀');
  // 문제 응답에 플래그 해시가 없다
  assert.ok(!JSON.stringify(core.getChallenge(db, '20260002', 'SYS-1')).includes(bank.units.find((u) => u.id === 'sys').challenges[0].flag.hash));
});

test('오답 제한: 1분에 5번, 이후 대기', () => {
  const { core, db, clock } = setup();
  player(core, db, '20260001', '다람쥐', 'A팀');
  for (let i = 0; i < 5; i++) { core.submit(db, '20260001', 'SYS-1', 'NCS{x' + i + '}'); clock.t += 1000; }
  assert.throws(() => core.submit(db, '20260001', 'SYS-1', FLAG['SYS-1']), (e) => e.status === 429 && e.extra.waitMs > 0);
  assert.ok(core.submit(db, '20260001', 'SYS-2', 'NCS{no}').cooldown.left === 4, '다른 문제는 따로 센다');
  clock.t += 60000;
  assert.strictEqual(core.submit(db, '20260001', 'SYS-1', FLAG['SYS-1']).correct, true);
});

test('힌트: 열면 텍스트 공개, 비용 차감, 두 번 열어도 한 번만', () => {
  const { core, db } = setup();
  player(core, db, '20260001', '다람쥐', 'A팀');
  const before = core.getChallenge(db, '20260001', 'SOC-2');
  assert.strictEqual(before.hints[0].text, null);
  core.unlockHint(db, '20260001', 'SOC-2', 'h1');
  const after = core.unlockHint(db, '20260001', 'SOC-2', 'h1');
  assert.ok(after.hints[0].text.length > 5);
  assert.strictEqual(core.scoreboard(db).teams[0].score, -50);
  core.submit(db, '20260001', 'SOC-2', FLAG['SOC-2']);
  assert.strictEqual(core.myTeam(db, '20260001').score, 450);
  assert.throws(() => core.leaveTeam(db, '20260001'), /나갈 수 없습니다/);
});

test('순위 동결: 참가자는 동결 시각까지만, 관리자는 실시간', () => {
  const { core, db, clock } = setup({ freeze: new Date(T0 + 2 * H).toISOString() });
  player(core, db, '20260001', '다람쥐', 'A팀');
  player(core, db, '20260002', '수달', 'B팀');
  core.submit(db, '20260001', 'SYS-1', FLAG['SYS-1']);
  clock.t = T0 + 2.5 * H;
  core.submit(db, '20260002', 'SOC-2', FLAG['SOC-2']);
  const pub = core.scoreboard(db, false), adm = core.scoreboard(db, true);
  assert.strictEqual(pub.frozen, true);
  assert.deepStrictEqual(pub.teams.map((t) => t.name), ['A팀', 'B팀']);
  assert.deepStrictEqual(adm.teams.map((t) => t.name), ['B팀', 'A팀']);
  assert.strictEqual(pub.teams.find((t) => t.name === 'B팀').score, 0);
});

test('숨긴 문제는 목록·점수에서 빠진다', () => {
  const { core, db } = setup();
  player(core, db, '20260001', '다람쥐', 'A팀');
  core.submit(db, '20260001', 'APP-2', FLAG['APP-2']);
  core.setVisible(db, 'APP-2', false);
  assert.ok(!core.listChallenges(db, '20260001').units.flatMap((u) => u.challenges).some((c) => c.id === 'APP-2'));
  assert.throws(() => core.getChallenge(db, '20260001', 'APP-2'), /찾을 수 없습니다/);
  assert.strictEqual(core.scoreboard(db).teams[0].score, 0);
});

test('관리자 설정 검증', () => {
  const { core, db } = setup();
  assert.throws(() => core.setConfig(db, { start: '2026-12-03T12:00:00Z', end: '2026-12-03T11:00:00Z' }), /종료는 시작보다/);
  assert.throws(() => core.setConfig(db, { freeze: '2027-01-01T00:00:00Z' }), /동결 시각/);
  assert.throws(() => core.setConfig(db, { start: 'x' }), /형식/);
  core.setConfig(db, { title: '중간 대회', teamMax: 3 });
  assert.deepStrictEqual([db.config.title, db.config.teamMax], ['중간 대회', 3]);
});

test('NCS 성취: 직접 푼 문제가 능력단위의 절반 이상이면 성취', () => {
  const { core, db } = setup();
  player(core, db, '20260001', '다람쥐', 'A팀');
  const t = core.me(db, '20260001').team;
  player(core, db, '20260002', '수달'); core.joinTeam(db, '20260002', t.code);
  core.submit(db, '20260001', 'SYS-1', FLAG['SYS-1']);
  core.submit(db, '20260002', 'SYS-2', FLAG['SYS-2']);
  core.submit(db, '20260002', 'NET-1', FLAG['NET-1']);
  const rep = core.ncsReport(db);
  const a = rep.rows.find((r) => r.sid === '20260001'), b = rep.rows.find((r) => r.sid === '20260002');
  assert.deepStrictEqual(a.cells.find((c) => c.unit === 'sys'), { unit: 'sys', solved: 1, teamSolved: 2, total: 2, achieved: true });
  assert.strictEqual(a.achievedUnits, 1);
  assert.strictEqual(b.achievedUnits, 2);
  assert.match(core.ncsCsv(db), /20260002,수달,A팀/);
  // 같은 오답을 낸 팀
  player(core, db, '20260003', '여우', 'B팀');
  core.submit(db, '20260001', 'GRC-1', 'NCS{AS-07_27_6}');
  core.submit(db, '20260003', 'GRC-1', 'NCS{AS-07_27_6}');
  assert.deepStrictEqual(core.overview(db).sharedWrong[0], { cid: 'GRC-1', text: 'NCS{AS-07_27_6}', teams: ['A팀', 'B팀'] });
});
