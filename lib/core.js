// CTF 대회 로직: 참가자·팀, 문제 목록, 힌트, 플래그 제출(시도 제한), 동적 점수, 순위표(동결), 관리자 통계, NCS 성취 보고서
// 저장 방식과 HTTP를 모르는 순수 로직. 서버(server.js)와 데모(demo/shim.js)가 같이 쓴다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./flag'));
  else root.Core = factory(root.Flag);
})(typeof self !== 'undefined' ? self : this, function (Flag) {
  'use strict';

  const RATE = { window: 60000, max: 5 }; // 문제별·팀별 1분에 오답 5회 [임의]
  function httpErr(status, message, extra) { const e = new Error(message); e.status = status; if (extra) e.extra = extra; return e; }
  function emptyDb(config) {
    return { version: 1, seq: 0, config: Object.assign({ title: 'NCS CTF', start: null, end: null, freeze: null, teamMax: 4 }, config || {}), users: {}, teams: {}, solves: [], subs: [], unlocks: [], hidden: {} };
  }

  // 동적 점수 (CTFd dynamic value와 같은 2차 감소식): 첫 해결 팀까지는 초기 점수, decay번째 이후로는 최소 점수
  function value(ch, solveCount) {
    const { initial, minimum, decay } = ch.points;
    let n = solveCount > 0 ? solveCount - 1 : 0;
    const v = Math.ceil(((minimum - initial) / (decay * decay)) * n * n + initial);
    return Math.max(minimum, Math.min(initial, v));
  }

  function createCore(bank, opts) {
    opts = opts || {};
    const now = opts.now || (() => Date.now());
    const random = opts.random || Math.random;
    const book = bank.book || { title: '', chapters: {} };
    const units = bank.units.slice().sort((a, b) => a.order - b.order);
    const chById = {}, unitOf = {};
    for (const u of units) for (const c of u.challenges) { chById[c.id] = c; unitOf[c.id] = u; }

    const ms = (iso) => (iso ? Date.parse(iso) : null);
    function phase(db) {
      const t = now(), s = ms(db.config.start), e = ms(db.config.end);
      if (s && t < s) return 'before';
      if (e && t >= e) return 'ended';
      return 'running';
    }
    const visible = (db) => Object.keys(chById).filter((id) => !db.hidden[id]);
    function chOf(db, cid, admin) {
      const c = chById[cid];
      if (!c || (!admin && db.hidden[cid])) throw httpErr(404, '문제를 찾을 수 없습니다');
      return c;
    }
    function userOf(db, sid) { const u = db.users[sid]; if (!u) throw httpErr(401, '로그인이 필요합니다'); return u; }
    function teamOfUser(db, sid) {
      const u = userOf(db, sid);
      const t = u.teamId && db.teams[u.teamId];
      if (!t) throw httpErr(409, '먼저 팀을 만들거나 참가하세요', { needTeam: true });
      return t;
    }
    function needOpen(db, admin) { if (!admin && phase(db) === 'before') throw httpErr(403, `대회 시작 전입니다 (${db.config.start} 시작)`); }
    const chapterRef = (c) => {
      const ch = book.chapters && book.chapters[String(c.chapter)];
      return { title: book.title, chapter: c.chapter, chapterTitle: ch ? ch.title : '', page: ch ? ch.page : null, url: ch ? ch.url : null };
    };
    const code = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 6; i++) s += A[Math.floor(random() * A.length)]; return s; };

    // ── 참가자·팀 ──────────────────────────────────────
    function login(db, sid, nickname) {
      let u = db.users[sid];
      if (!u) {
        const n = String(nickname || '').trim();
        if (!n) throw httpErr(400, '처음 접속이면 닉네임을 정하세요', { needNickname: true });
        if (n.length < 2 || n.length > 16) throw httpErr(400, '닉네임은 2~16자입니다');
        if (Object.values(db.users).some((x) => x.nickname === n)) throw httpErr(409, '이미 쓰는 닉네임입니다');
        u = db.users[sid] = { sid, nickname: n, teamId: null, createdAt: now() };
      }
      return me(db, sid);
    }
    function me(db, sid) {
      const u = userOf(db, sid);
      const t = u.teamId ? db.teams[u.teamId] : null;
      return {
        role: 'player', sid, nickname: u.nickname, phase: phase(db), config: publicConfig(db),
        team: t ? { id: t.id, name: t.name, code: t.code, members: t.members.map((m) => ({ sid: m, nickname: db.users[m].nickname })) } : null
      };
    }
    const publicConfig = (db) => ({ title: db.config.title, start: db.config.start, end: db.config.end, freeze: db.config.freeze, teamMax: db.config.teamMax });
    function createTeam(db, sid, name) {
      const u = userOf(db, sid);
      if (u.teamId) throw httpErr(409, '이미 팀에 속해 있습니다');
      const n = String(name || '').trim();
      if (n.length < 2 || n.length > 20) throw httpErr(400, '팀 이름은 2~20자입니다');
      if (Object.values(db.teams).some((t) => t.name === n)) throw httpErr(409, '이미 있는 팀 이름입니다');
      let c; do { c = code(); } while (Object.values(db.teams).some((t) => t.code === c));
      const t = { id: 'T' + String(++db.seq).padStart(3, '0'), name: n, code: c, members: [sid], createdAt: now() };
      db.teams[t.id] = t; u.teamId = t.id;
      return me(db, sid);
    }
    function joinTeam(db, sid, joinCode) {
      const u = userOf(db, sid);
      if (u.teamId) throw httpErr(409, '이미 팀에 속해 있습니다');
      const t = Object.values(db.teams).find((x) => x.code === String(joinCode || '').trim().toUpperCase());
      if (!t) throw httpErr(404, '참가 코드가 맞지 않습니다');
      if (t.members.length >= db.config.teamMax) throw httpErr(409, `팀 정원(${db.config.teamMax}명)이 찼습니다`);
      t.members.push(sid); u.teamId = t.id;
      return me(db, sid);
    }
    function leaveTeam(db, sid) {
      const t = teamOfUser(db, sid);
      if (db.solves.some((s) => s.teamId === t.id) || db.unlocks.some((x) => x.teamId === t.id)) throw httpErr(409, '점수 기록이 있는 팀은 나갈 수 없습니다');
      t.members = t.members.filter((m) => m !== sid);
      db.users[sid].teamId = null;
      if (!t.members.length) delete db.teams[t.id];
      return me(db, sid);
    }

    // ── 점수 계산 ──────────────────────────────────────
    function snapshot(db, cutoff) {
      const solves = db.solves.filter((s) => s.at < cutoff && !db.hidden[s.cid]);
      const unlocks = db.unlocks.filter((s) => s.at < cutoff);
      const count = {};
      for (const s of solves) count[s.cid] = (count[s.cid] || 0) + 1;
      const val = {};
      for (const id of Object.keys(chById)) val[id] = value(chById[id], count[id] || 0);
      return { solves, unlocks, count, val };
    }
    function teamScores(db, snap) {
      const out = {};
      for (const t of Object.values(db.teams)) out[t.id] = { id: t.id, name: t.name, members: t.members.length, score: 0, solved: 0, lastAt: null, createdAt: t.createdAt };
      for (const s of snap.solves) { const o = out[s.teamId]; if (!o) continue; o.score += snap.val[s.cid]; o.solved++; if (!o.lastAt || s.at > o.lastAt) o.lastAt = s.at; }
      for (const x of snap.unlocks) { const o = out[x.teamId]; if (o) o.score -= x.cost; }
      return Object.values(out);
    }
    const rankSort = (a, b) => b.score - a.score || (a.lastAt || Infinity) - (b.lastAt || Infinity) || a.createdAt - b.createdAt;

    // ── 문제 ──────────────────────────────────────────
    function firstBlood(db, cid) {
      const s = db.solves.filter((x) => x.cid === cid).sort((a, b) => a.at - b.at)[0];
      return s ? { team: db.teams[s.teamId] ? db.teams[s.teamId].name : '?', at: s.at } : null;
    }
    function listChallenges(db, sid, admin) {
      needOpen(db, admin);
      const t = admin ? null : teamOfUser(db, sid);
      const snap = snapshot(db, Infinity);
      const mine = new Set(t ? db.solves.filter((s) => s.teamId === t.id).map((s) => s.cid) : []);
      return {
        phase: phase(db),
        units: units.map((u) => ({
          id: u.id, name: u.name,
          challenges: u.challenges.filter((c) => admin || !db.hidden[c.id]).map((c) => ({
            id: c.id, title: c.title, difficulty: c.difficulty, value: snap.val[c.id], solves: snap.count[c.id] || 0,
            solved: mine.has(c.id), firstBlood: firstBlood(db, c.id), chapter: c.chapter
          }))
        })).filter((u) => u.challenges.length)
      };
    }
    function getChallenge(db, sid, cid) {
      needOpen(db);
      const t = teamOfUser(db, sid);
      const c = chOf(db, cid);
      const snap = snapshot(db, Infinity);
      const solve = db.solves.find((s) => s.teamId === t.id && s.cid === cid);
      const opened = new Set(db.unlocks.filter((x) => x.teamId === t.id && x.cid === cid).map((x) => x.hid));
      return {
        id: c.id, title: c.title, unit: unitOf[cid].name, difficulty: c.difficulty, criteria: c.criteria,
        description: c.description, files: c.files, value: snap.val[cid], initial: c.points.initial, solves: snap.count[cid] || 0,
        solved: solve ? { at: solve.at, by: db.users[solve.sid] ? db.users[solve.sid].nickname : '?' } : null,
        hints: c.hints.map((h) => ({ id: h.id, cost: h.cost, unlocked: opened.has(h.id), text: opened.has(h.id) ? h.text : null })),
        cooldown: cooldown(db, t.id, cid), firstBlood: firstBlood(db, cid), book: chapterRef(c), phase: phase(db)
      };
    }
    function cooldown(db, teamId, cid) {
      const t = now();
      const recent = db.subs.filter((s) => s.teamId === teamId && s.cid === cid && !s.correct && s.at > t - RATE.window);
      if (recent.length < RATE.max) return { left: RATE.max - recent.length, waitMs: 0 };
      return { left: 0, waitMs: recent[recent.length - RATE.max].at + RATE.window - t };
    }
    function unlockHint(db, sid, cid, hid) {
      needOpen(db);
      if (phase(db) !== 'running') throw httpErr(403, '대회가 끝났습니다');
      const t = teamOfUser(db, sid);
      const c = chOf(db, cid);
      const h = c.hints.find((x) => x.id === hid);
      if (!h) throw httpErr(404, '힌트를 찾을 수 없습니다');
      if (!db.unlocks.some((x) => x.teamId === t.id && x.cid === cid && x.hid === hid)) db.unlocks.push({ teamId: t.id, sid, cid, hid, cost: h.cost, at: now() });
      return getChallenge(db, sid, cid);
    }
    function submit(db, sid, cid, flag) {
      needOpen(db);
      if (phase(db) === 'ended') throw httpErr(403, '대회가 끝났습니다');
      const t = teamOfUser(db, sid);
      const c = chOf(db, cid);
      if (db.solves.some((s) => s.teamId === t.id && s.cid === cid)) return { correct: true, already: true, message: '이미 팀이 푼 문제입니다' };
      const text = String(flag == null ? '' : flag).slice(0, 200);
      if (!text.trim()) throw httpErr(400, '플래그를 입력하세요');
      const cd = cooldown(db, t.id, cid);
      if (cd.waitMs > 0) throw httpErr(429, `오답이 많습니다. ${Math.ceil(cd.waitMs / 1000)}초 뒤에 다시 제출하세요`, { waitMs: cd.waitMs });
      const ok = Flag.check(c, text);
      const at = now();
      db.subs.push({ teamId: t.id, sid, cid, at, correct: ok, text: ok ? null : text.slice(0, 100) });
      if (!ok) return { correct: false, message: '틀렸습니다', cooldown: cooldown(db, t.id, cid) };
      const first = !db.solves.some((s) => s.cid === cid);
      db.solves.push({ teamId: t.id, sid, cid, at });
      return { correct: true, first, value: snapshot(db, Infinity).val[cid], message: first ? '정답! 첫 해결(퍼스트 블러드)' : '정답!' };
    }

    // ── 순위표 ────────────────────────────────────────
    function scoreboard(db, admin) {
      const fz = ms(db.config.freeze);
      const frozen = !admin && fz != null && now() >= fz;
      const cutoff = frozen ? fz : Infinity;
      const snap = snapshot(db, cutoff);
      const teams = teamScores(db, snap).sort(rankSort).map((t, i) => Object.assign(t, { rank: i + 1 }));
      // 상위 10팀 점수 추이 (현재 문제 점수로 다시 계산)
      const top = teams.slice(0, 10);
      const events = snap.solves.map((s) => ({ teamId: s.teamId, at: s.at, d: snap.val[s.cid] }))
        .concat(snap.unlocks.map((x) => ({ teamId: x.teamId, at: x.at, d: -x.cost }))).sort((a, b) => a.at - b.at);
      const series = top.map((t) => {
        let sc = 0;
        const pts = [[ms(db.config.start) || (events[0] ? events[0].at : now()), 0]];
        for (const e of events) if (e.teamId === t.id) { sc += e.d; pts.push([e.at, sc]); }
        return { id: t.id, name: t.name, points: pts };
      });
      return { frozen, freeze: db.config.freeze, start: db.config.start, end: db.config.end, now: now(), phase: phase(db), teams, series };
    }

    function myTeam(db, sid) {
      const t = teamOfUser(db, sid);
      const snap = snapshot(db, Infinity);
      const solves = db.solves.filter((s) => s.teamId === t.id).sort((a, b) => a.at - b.at)
        .map((s) => ({ cid: s.cid, title: chById[s.cid].title, unit: unitOf[s.cid].name, by: db.users[s.sid].nickname, at: s.at, value: snap.val[s.cid] }));
      const unlocks = db.unlocks.filter((x) => x.teamId === t.id).map((x) => ({ cid: x.cid, hid: x.hid, cost: x.cost, by: db.users[x.sid].nickname, at: x.at }));
      const solved = new Set(solves.map((s) => s.cid));
      const byUnit = units.map((u) => {
        const vis = u.challenges.filter((c) => !db.hidden[c.id]);
        return { id: u.id, name: u.name, solved: vis.filter((c) => solved.has(c.id)).length, total: vis.length };
      });
      const score = solves.reduce((a, s) => a + s.value, 0) - unlocks.reduce((a, x) => a + x.cost, 0);
      return { team: me(db, sid).team, score, solves, unlocks, byUnit };
    }

    // ── 관리자 ────────────────────────────────────────
    function overview(db) {
      const snap = snapshot(db, Infinity);
      return {
        config: db.config, phase: phase(db), now: now(),
        counts: { users: Object.keys(db.users).length, teams: Object.keys(db.teams).length, solves: db.solves.length, subs: db.subs.length },
        challenges: units.flatMap((u) => u.challenges.map((c) => {
          const subs = db.subs.filter((s) => s.cid === c.id);
          return {
            id: c.id, title: c.title, unit: u.name, difficulty: c.difficulty, visible: !db.hidden[c.id], value: snap.val[c.id],
            solves: snap.count[c.id] || 0, attempts: subs.length, wrong: subs.filter((s) => !s.correct).length,
            unlocks: db.unlocks.filter((x) => x.cid === c.id).length, firstBlood: firstBlood(db, c.id)
          };
        })),
        teams: teamScores(db, snap).sort(rankSort).map((t) => Object.assign(t, { members: db.teams[t.id].members.map((m) => ({ sid: m, nickname: db.users[m].nickname })) })),
        sharedWrong: sharedWrong(db)
      };
    }
    // 서로 다른 팀이 같은 오답을 낸 경우: 답 공유·추측 경로를 살펴볼 단서 [임의]
    function sharedWrong(db) {
      const m = {};
      for (const s of db.subs) if (!s.correct && s.text) { const k = s.cid + '\u0000' + s.text.trim(); (m[k] = m[k] || new Set()).add(s.teamId); }
      return Object.entries(m).filter(([, set]) => set.size >= 2).map(([k, set]) => {
        const [cid, text] = k.split('\u0000');
        return { cid, text, teams: [...set].map((id) => (db.teams[id] ? db.teams[id].name : id)) };
      }).sort((a, b) => b.teams.length - a.teams.length).slice(0, 20);
    }
    function setConfig(db, input) {
      const c = Object.assign({}, db.config);
      for (const k of ['start', 'end', 'freeze']) if (k in input) {
        if (input[k] === null || input[k] === '') c[k] = null;
        else { const t = Date.parse(input[k]); if (!Number.isFinite(t)) throw httpErr(400, `${k} 시각 형식 오류`); c[k] = new Date(t).toISOString(); }
      }
      if (typeof input.title === 'string' && input.title.trim()) c.title = input.title.trim().slice(0, 60);
      if (input.teamMax != null) { const n = Math.floor(Number(input.teamMax)); if (!(n >= 1 && n <= 10)) throw httpErr(400, '팀 정원은 1~10명'); c.teamMax = n; }
      if (c.start && c.end && ms(c.start) >= ms(c.end)) throw httpErr(400, '종료는 시작보다 뒤여야 합니다');
      if (c.freeze && ((c.start && ms(c.freeze) < ms(c.start)) || (c.end && ms(c.freeze) > ms(c.end)))) throw httpErr(400, '동결 시각은 시작과 종료 사이여야 합니다');
      db.config = c;
      return overview(db);
    }
    function setVisible(db, cid, vis) { chOf(db, cid, true); if (vis) delete db.hidden[cid]; else db.hidden[cid] = true; return overview(db); }
    function submissions(db, limit) {
      return db.subs.slice(-Math.min(500, limit || 200)).reverse().map((s) => ({
        at: s.at, team: db.teams[s.teamId] ? db.teams[s.teamId].name : s.teamId, nickname: db.users[s.sid] ? db.users[s.sid].nickname : '?', sid: s.sid,
        cid: s.cid, correct: s.correct, text: s.text
      }));
    }

    // NCS 성취: 학생이 직접 푼 문제로 능력단위별 성취 여부를 본다. 능력단위 문제의 절반 이상이면 '성취' [임의]
    function ncsReport(db) {
      const vis = (u) => u.challenges.filter((c) => !db.hidden[c.id]);
      const rows = Object.values(db.users).map((u) => {
        const mine = new Set(db.solves.filter((s) => s.sid === u.sid).map((s) => s.cid));
        const team = u.teamId && db.teams[u.teamId];
        const teamSolved = new Set(team ? db.solves.filter((s) => s.teamId === team.id).map((s) => s.cid) : []);
        const cells = units.map((un) => {
          const cs = vis(un);
          const n = cs.filter((c) => mine.has(c.id)).length;
          return { unit: un.id, solved: n, teamSolved: cs.filter((c) => teamSolved.has(c.id)).length, total: cs.length, achieved: cs.length > 0 && n * 2 >= cs.length };
        });
        return { sid: u.sid, nickname: u.nickname, team: team ? team.name : '', cells, achievedUnits: cells.filter((c) => c.achieved).length };
      }).sort((a, b) => a.sid.localeCompare(b.sid));
      return { units: units.map((u) => ({ id: u.id, name: u.name, total: vis(u).length })), rows };
    }
    function ncsCsv(db) {
      const r = ncsReport(db);
      const head = ['학번', '닉네임', '팀', ...r.units.map((u) => `${u.name}(직접/팀/전체)`), '성취 능력단위 수'];
      const lines = [head, ...r.rows.map((x) => [x.sid, x.nickname, x.team, ...x.cells.map((c) => `${c.solved}/${c.teamSolved}/${c.total}${c.achieved ? ' 성취' : ''}`), x.achievedUnits])];
      return '﻿' + lines.map((l) => l.map((v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\r\n');
    }

    return {
      bank, phase, value, login, me, createTeam, joinTeam, leaveTeam, listChallenges, getChallenge, unlockHint, submit,
      scoreboard, myTeam, overview, setConfig, setVisible, submissions, ncsReport, ncsCsv, chById
    };
  }

  return { createCore, emptyDb, httpErr, value, RATE };
});
